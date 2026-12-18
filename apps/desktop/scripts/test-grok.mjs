// Opt-in live test. Uses the signed-in Grok account. --media also spends generation credits.
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import electron from 'electron';
if (process.argv.includes('--only-media') && !process.argv.includes('--media') && !process.env.OMS_GROK_FIXTURE) throw Error('Provide OMS_GROK_FIXTURE or --media.');
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temp = await mkdtemp(join(tmpdir(), 'oms-grok-test-'));
await mkdir(join(temp, 'user-data'));
await writeFile(join(temp, 'user-data/settings.json'), JSON.stringify({ providers: [], active: null, workspace: join(temp, 'projects'), preferences: { language: 'en', theme: 'light' } }));
await writeFile(join(temp, 'runner.cjs'), `
const { app, BrowserWindow, webContents } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const temp = ${JSON.stringify(temp)};
app.setPath('userData', path.join(temp, 'user-data'));
app.setAppPath(${JSON.stringify(desktop)});
// Keep the real application's native windows out of the user's way.
app.on('browser-window-created', (_, win) => { win.show = () => {}; win.focus = () => {}; win.webContents.setBackgroundThrottling(false); });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) { for (let i=0;i<1800;i++) { const value = await fn(); if(value) return value; await sleep(100); } throw Error('Timed out: '+label); }
const js = (wc, source) => wc.executeJavaScript(source, true);
const has = (wc, selector) => js(wc, '!!document.querySelector('+JSON.stringify(selector)+')');
const click = async (wc, selector) => { await js(wc, 'document.querySelector('+JSON.stringify(selector)+')?.click()'); await sleep(120); };
const text = wc => js(wc, 'document.body.innerText');

async function shot(wc,name) {
  // Hidden Chromium windows can otherwise return the preceding compositor frame.
  const win = BrowserWindow.fromWebContents(wc);
  const [w,h] = win.getSize(); win.setSize(w+1,h); await sleep(150); win.setSize(w,h); await sleep(150);
  await fs.writeFile(path.join(temp,name+'.png'),(await wc.capturePage({},{stayHidden:true})).toPNG());
}
function pass(label) { console.log('PASS '+label); }
require(${JSON.stringify(join(desktop, 'out/main/index.js'))});
(async()=>{
  await app.whenReady();
  const win = await until(()=>BrowserWindow.getAllWindows()[0], 'main window');
  const home = win.webContents;
  await until(async()=>!home.isLoading() && await js(home,'!!document.querySelector(".onboarding, .home-hero, .home-title")'),'home loaded');

  console.log(temp);
  await js(home,'window.studio.installPlugin("agent","grok")');
  await js(home,'window.studio.createProject(undefined,"grok")');
  const ed = await until(()=>webContents.getAllWebContents().find(w=>w.id!==home.id&&w.getURL()===home.getURL()),'editor');
  await until(()=>has(ed,'.composer textarea'),'composer');
  const folder = await js(ed,'window.studio.currentProject().then(p=>p.path)');
  console.log(folder);
  await js(ed,'window.studio.useAgent("grok").then(a=>a.current)').then(console.log);
  ed.on('console-message',d=>{ if(d.message?.startsWith('GTEST')) console.log(d.message) });
  await js(ed,'void window.studio.onAgentEvent(e=>{if(["tool","approval","end"].includes(e.type))console.log("GTEST "+JSON.stringify(e).slice(0,350))})');
  const cache = path.join(require('node:os').homedir(),'.grok','agent-host','projects',folder.replace(':','').split(path.sep).join('-'),'assets');
  const send = async message=>{
    await js(ed,'(()=>{const t=document.querySelector(".composer textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(t,'+JSON.stringify(message)+');t.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await until(()=>has(ed,'.composer .send:not(.stop):enabled'),'send enabled');
    await click(ed,'.composer .send');
    await until(()=>has(ed,'.send.stop'),'started');
  };
  await js(ed,'void window.studio.onAgentEvent(e=>{if(e.type==="end")window.lastCheckpoint=e.checkpoint})');
  const permitted = new Set();
  const done = async()=>{
    await until(async()=>{
      if (await has(ed,'.approval-card.pending button:enabled')) {
        const card = await js(ed,'document.querySelector(".approval-card.pending").innerText');
        console.log('Approval:',card);
        const kind = card.match(/Generate (image|video)/i)?.[1]?.toLowerCase();
        const source = card.split('\\n')[1];
        if (card.startsWith('Import from Grok into media/?') && source && path.dirname(source)===cache && /^boat[.](jpg|jpeg|png|webp|mp4)$/i.test(path.basename(source)) && !permitted.has(source)) {
          permitted.add(source);
        } else {
        if (!process.argv.includes('--media') || !kind || permitted.has(kind) || !card.includes('asks to use a tool')) throw Error('Manual approval required');
        permitted.add(kind);
        }
        await js(ed,'[...document.querySelectorAll(".approval-card.pending button")].find(b=>b.textContent.trim()==="Allow once").click()');
        await sleep(400);
      }
      return !await has(ed,'.send.stop');
    },'finished');
    console.log((await text(ed)).slice(-480));
  };
  const sheet = async name=>{
    await until(async()=>await has(ed,'.question-sheet')||!await has(ed,'.send.stop'),'question');
    await sleep(400);
    console.log((await text(ed)).slice(-500));
    assert.equal(await js(ed,'document.querySelectorAll(".question-sheet").length'),1);
    const bounds = await js(ed,'document.querySelector(".question-sheet").getBoundingClientRect().toJSON()');
    assert(bounds.height > 0 && bounds.width > 0);
    await shot(ed,name).catch(err => console.warn('Screenshot unavailable:',err.message));
  };
  if (!process.argv.includes('--only-media')) {
    await send('Interaction test. Use ONLY your native AskQuestion (ask_user_question), not MCP. Ask "Which color?" with Blue then Red. Reply only with the selected color after I answer. No edits.');
    await sheet('native');
    await click(ed,'.interview .question-options button:nth-of-type(2)');
    await click(ed,'.interview button.button');
    await done();
    assert.match(await js(ed,'window.studio.conversation().then(c=>c.items.filter(i=>i.kind==="assistant").at(-1)?.text)'),/Red/i);
    pass('native question and same-turn response');
    await send('Now call the open_motion_studio MCP ask_person tool only once, question "Which season?" options Spring and Winter in that order. End the turn immediately. On my next message repeat my answer only.');
    await done();
    await sheet('studio');
    await click(ed,'.question-options button:nth-of-type(2)');
    await until(()=>has(ed,'.send.stop'),'reply');
    await done();
    assert.match(await js(ed,'window.studio.conversation().then(c=>c.items.filter(i=>i.kind==="assistant").at(-1)?.text)'),/Winter/i);
    pass('MCP question and next-turn response');
    await send('Use native AskQuestion once, no MCP. Ask two questions together. First "Which fruits?" with multiple selection enabled for Apple, Pear, Plum. Second "Which drink?" Tea or Water. After answering repeat all three selections only.');
    await sheet('multiple');
    assert.equal(await js(ed,'document.querySelectorAll(".interview .question-options").length'),2);
    await click(ed,'.interview .question-options button:nth-of-type(1)');
    await click(ed,'.interview .question-options button:nth-of-type(3)');
    await click(ed,'.interview .question-options + .question-options button:nth-of-type(2)');
    await click(ed,'.interview button.button');
    await done();
    const reply = await js(ed,'window.studio.conversation().then(c=>c.items.filter(i=>i.kind==="assistant").at(-1)?.text)');
    for (const word of ['apple','plum','water']) assert(reply.toLowerCase().includes(word),reply);
    pass('native multi-select and multiple questions');
    await send('Use native AskQuestion once only to ask "Which material?" with Steel or Stone. Repeat the submitted answer exactly. No MCP or edits.');
    await sheet('custom');
    if (!process.env.OMS_GROK_FIXTURE && !process.argv.includes('--media')) {
      await new Promise(resolve=>{ ed.once('did-finish-load',resolve); ed.reload(); });
      await until(()=>has(ed,'.interview input'),'open question after reload');
    }
    await js(ed,'(()=>{const el=document.querySelector(".interview input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"Linen");el.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await until(()=>has(ed,'.interview button.button:enabled'),'custom answer');
    await click(ed,'.interview button.button');
    await done();
    assert.match(await js(ed,'window.studio.conversation().then(c=>c.items.filter(i=>i.kind==="assistant").at(-1)?.text)'),/Linen/i);
    pass('custom answer');
    await send('Use native AskQuestion once only to ask "Which font?" Serif or Sans. If cancelled do not retry. No MCP or edits.');
    await sheet('cancel');
    await click(ed,'.interview button.quiet');
    await done();
    assert(!await has(ed,'.interview'));
    pass('cancel question');
    await send('Use native AskQuestion only, no MCP. Ask "Which shape?" Circle or Square and wait.');
    await sheet('stop');
    await click(ed,'.send.stop');
    await done();
    assert(!await has(ed,'.interview'));
    pass('stop while waiting');
  }
  const fixture = process.env.OMS_GROK_FIXTURE;
  if (fixture) {

    await fs.mkdir(cache,{recursive:true});
    for (const file of ['boat.jpg','boat.mp4']) await fs.copyFile(path.join(fixture,file),path.join(cache,file),fs.constants.COPYFILE_EXCL);
    await send('Two existing Grok assets boat.jpg and boat.mp4 are in this project cache. Use only the open_motion_studio import_grok_media MCP tool once per file to import them. Report returned dimensions and duration. No generation, shell, or edits.');
    await done();
    for (const file of ['boat.jpg','boat.mp4']) assert.deepEqual(await fs.readFile(path.join(folder,'media',file)), await fs.readFile(path.join(fixture,file)));
    pass('imports both Grok files unchanged');
  } else if(process.argv.includes('--media')) {
    await send('Explicit generation test. Use native GenerateImage once to generate a small image of a single orange paper boat on a blue lake as media/boat.png. Use native GenerateVideo once for a 1 second 480p MP4 of an orange paper boat floating on a blue lake as media/boat.mp4. Use open_motion_studio import_grok_media for each real output with its actual extension. No other generation or retries. Do not edit film code. Report actual files or errors.');
    await done();
    const generated = await fs.readdir(path.join(folder,'media'));
    assert(generated.some(f=>/\\.(jpg|png|jpeg|webp)$/i.test(f)) && generated.some(f=>/\\.mp4$/i.test(f)));
    pass('generated image and video in media/');
  }
  if (fixture || process.argv.includes('--media')) {
    const checkpoint = await js(ed,'window.lastCheckpoint');
    assert(checkpoint,'missing media checkpoint');
    const files = await fs.readdir(path.join(folder,'media'));
    const photo = files.find(f=>/^boat[.](jpg|jpeg|png|webp)$/i.test(f));
    assert(photo && files.includes('boat.mp4'));
    const film = path.join(folder,'film.tsx');
    const original = await fs.readFile(film);
    const version = await js(ed,'window.studio.lastBuild().then(b=>b.version)');
    const source = [
      "import {Film, Scene, Layer, Video} from '@motionhub/runtime';",
      "import photo from './media/"+photo+"';",
      "import clip from './media/boat.mp4';",
      "export const film={width:320,height:180,fps:24};",
      'export default function Main(){return <Film><Scene id="photo" duration={1}><Layer id="pic"><img src={photo} width={320} height={180}/></Layer></Scene>',
      '<Scene id="movie" duration={1}><Layer id="boat"><Video src={clip}/></Layer></Scene></Film>}'
    ].join('\\n');
    try {
      await fs.writeFile(film,source);
      const build=await until(async()=>{ const b=await js(ed,'window.studio.lastBuild()');return b?.version>version && b; },'preview build');
      assert(build.ok,JSON.stringify(build.errors));
      const stills=await js(ed,'window.studio.sceneStills('+build.version+')');
      for(const scene of ['photo','movie']){
        const image=require('electron').nativeImage.createFromDataURL(stills[scene][0]);
        const data=image.toBitmap();
        const pixels=new Set();
        for(let i=0;i<data.length;i+=4)pixels.add(data.readUInt32LE(i));
        assert(pixels.size>64,'empty preview '+scene);
        await fs.writeFile(path.join(temp,scene+'.png'),image.toPNG());
      }
      pass('preview renders both generated assets');
    } finally { await fs.writeFile(film,original); }
    await js(ed,'window.studio.undoTurn('+JSON.stringify(checkpoint)+')');
    assert.deepEqual(await fs.readFile(film),original);
    for(const f of [photo,'boat.mp4']){
      await assert.rejects(fs.stat(path.join(folder,'media',f)),{code:'ENOENT'});
      assert((await fs.stat(path.join(cache,f))).size>0);
    }
    pass('undo preserves original film and Grok cache');
  }
  app.exit(0);
})().catch(error=>{console.error(error);console.error('Artifacts: '+temp);app.exit(1);});
`);
// My playbooks live in the person's home folder: the run keeps its own, so it never reads or writes theirs.
const env = { ...process.env, OMS_PLAYBOOKS_DIR: join(temp, 'playbooks') };
delete env.ELECTRON_RUN_AS_NODE;
async function run(args = []) {
  return new Promise(resolve => {
    const child = spawn(electron, [join(temp, 'runner.cjs'), ...args], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 600000);
    child.on('error', error => { clearTimeout(timeout); console.error(error); resolve(1); });
    child.on('exit', code => { clearTimeout(timeout); resolve(code ?? 1); });
  });
}
process.exitCode = await run(process.argv.slice(2));

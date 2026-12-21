// Offline Electron regression test. Run after pnpm build.
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import electron from 'electron';
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temp = await mkdtemp(join(tmpdir(), 'oms-grok-test-'));
await mkdir(join(temp, 'user-data'));
await writeFile(join(temp, 'user-data/settings.json'), JSON.stringify({ providers: [], active: null, workspace: join(temp, 'projects'), agents: { grok: { model: 'gemini-4-neon', effort: '' } }, preferences: { language: 'zh-CN', theme: 'light' } }));
function fakeCLI() {
  const send = msg => console.log(JSON.stringify({ jsonrpc: '2.0', ...msg }));
  let prompts = 0;
  let model = 'gemini-4-neon';
  require('readline').createInterface({ input: process.stdin }).on('line', async line => {
    const { id, method, params } = JSON.parse(line);
    if (id == null) return;
    let result = {};
    if (method === 'initialize') result = { protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } } };
    if (method === 'session/new' || method === 'session/load') result = {
      sessionId: 'S1', models: { availableModels: [{ modelId: 'gemini-4-neon', name: 'Gemini 4 Neon' }, { modelId: 'grok-4.7', name: 'Grok 4.7' }], currentModelId: model }
    };
    if (method === 'session/set_model') model = params.modelId;
    if (method === 'session/prompt') {
      require('fs').appendFileSync(require('path').join(__dirname, 'attempts'), JSON.stringify([model, params.prompt.at(-1).text]) + '\n');
      await new Promise(resolve => setTimeout(resolve, 400));
      if (model === 'gemini-4-neon') return send({ id, error: { code: 429, message: 'Rate limited', data: { retryAfter: ++prompts === 1 ? 3 : 60 } } });
      send({ method: 'session/update', params: { sessionId: 'S1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Switched OK' } } } });
      result = { stopReason: 'end_turn' };
    }
    send({ id, result });
  });
}
await mkdir(join(temp, '.grok/bin'), { recursive: true });
await writeFile(join(temp, '.grok/bin', process.platform === 'win32' ? 'grok.exe' : 'grok'), '');
await writeFile(join(temp, 'fake.cjs'), '(' + fakeCLI.toString() + ')()');
await writeFile(join(temp, 'runner.cjs'), `
const { app, BrowserWindow, webContents } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const temp = ${JSON.stringify(temp)};
app.setPath('userData', path.join(temp, 'user-data'));
app.setAppPath(${JSON.stringify(desktop)});
require(${JSON.stringify(join(desktop, 'scripts', 'hidden-windows.cjs'))});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) { for (let i=0;i<120;i++) { const value = await fn(); if(value) return value; await sleep(100); } throw Error('Timed out: '+label); }
const js = (wc, source) => wc.executeJavaScript(source, true);
const has = (wc, selector) => js(wc, '!!document.querySelector('+JSON.stringify(selector)+')');
const click = async (wc, selector) => { await js(wc, 'document.querySelector('+JSON.stringify(selector)+')?.click()'); await sleep(120); };
const text = wc => js(wc, 'document.body.innerText');

function pass(label) { console.log('PASS '+label); }

let local;
{
  const cp = require('node:child_process');
  const { spawn, execFile } = cp;
  const grok = file => /^(grok|agent)(\\.exe)?$/i.test(path.basename(file));
  require('node:os').homedir = () => temp;
  cp.spawn = (file, args, options) => {
    if (!grok(file)) return spawn(file, args, options);
    local = spawn(process.execPath, [path.join(temp, 'fake.cjs')], { ...options, env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' } });
    return local;
  };
  cp.execFile = (file, args, ...rest) => {
    if (!grok(file)) return execFile(file, args, ...rest);
    setImmediate(() => rest.at(-1)(null, args[0] === 'usage' ? JSON.stringify({ status: 'ok', period: 'weekly', usedPercent: 11.8 }) : 'grok 2.0.21'));
  };
  require('node:module').syncBuiltinESMExports();
}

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
  const typeMessage = async message=>{
    await js(ed,'(()=>{const t=document.querySelector(".composer textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(t,'+JSON.stringify(message)+');t.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await until(()=>has(ed,'.composer .send:enabled'),'send enabled');
  };
  const send = async message=>{
    await typeMessage(message);
    await click(ed,'.composer .send');
    await until(()=>has(ed,'.composer .stop'),'started');
  };
  const message = 'Review the video quality';
  const attempts = async () => (await fs.readFile(path.join(temp,'attempts'),'utf8')).trim().split('\\n').map(line=>JSON.parse(line));
  await send(message);
  await until(()=>has(ed,'.rate-limit'),'rate limit card');
  assert.ok((await text(ed)).includes('Grok CLI · Gemini 4 Neon'));
  assert.ok((await text(ed)).includes('切换模型'));
  assert.equal(await js(ed,'document.querySelector(".composer textarea").value'),message);
  assert.ok(await has(ed,'.rate-limit .button:disabled'));
  // Simulate foreground visibility in the hidden test window for the scheduled retry.
  await js(ed,'Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"}) && true');
  await click(ed,'.rate-limit .ask-options .quiet');
  await until(()=>has(ed,'.composer .stop'),'scheduled send');
  await until(()=>js(ed,'document.querySelectorAll(".rate-limit").length === 2'),'second rate limit');
  await js(ed,'delete document.visibilityState');
  await click(ed,'.rate-limit div:not(.ask-options) > .quiet');
  await until(async()=>(await text(ed)).includes('11.8%'),'usage');
  await click(ed,'.rate-limit .ask-options .quiet');
  await until(async()=>(await text(ed)).includes('取消重试'),'armed');
  await click(ed,'.rate-limit .button.primary');
  await until(()=>has(ed,'.agent-menu.details'),'model picker');
  await js(ed,'[...document.querySelectorAll(".agent-menu button")].find(b=>b.innerText.includes("Grok 4.7")).click()');
  await until(()=>has(ed,'.rate-limit .button:not(.primary):enabled'),'retry');
  assert.equal((await attempts()).length,2);
  await click(ed,'.rate-limit .button:not(.primary)');
  await until(async()=>(await text(ed)).includes('Switched OK'),'new model reply');
  const sent = await attempts();
  assert.deepEqual(sent.map(([model])=>model),['gemini-4-neon','gemini-4-neon','grok-4.7']);
  assert.ok(sent.every(([,prompt])=>prompt.includes(message)));
  pass('Grok ACP 429, usage, countdown, explicit switch and retry');
  // Hold back the current CLI response so the next submission cannot race a fast local model.
  await until(async()=>!await has(ed,'.composer .stop'),'retry finished');
  const first = 'Adjust the scene timing.', second = 'Then add captions.';
  local.stdout.pause();
  await send(first);
  await until(async()=>(await attempts()).length===4,'first local prompt');
  assert(!await has(ed,'.send-picker'),'empty composer should not offer modes');
  await typeMessage(second);
  assert(await has(ed,'.send-picker .send + [data-action="send-mode"]'));
  await click(ed,'[data-action="send-mode"]');
  assert.deepEqual(await js(ed,'Array.from(document.querySelectorAll(".send-picker [data-mode]"), b => b.dataset.mode)'),['queue','interrupt']);
  await click(ed,'[data-mode="queue"]');
  await click(ed,'.composer .send');
  await until(()=>has(ed,'[data-queue-item]'),'queued follow-up for local agent');
  assert.equal(await js(ed,'document.querySelector("[data-action=send-queued]").textContent'),'停止并发送');
  const checkControls = async action => {
    const controls = await js(ed,'(() => {const stop=document.querySelector(".composer .stop"), button=document.querySelector("[data-action='+action+']");return [getComputedStyle(stop).borderTopStyle,getComputedStyle(button).borderTopWidth,button.textContent,!!button.querySelector("svg"),!!button.getAttribute("aria-label")]})()');
    assert.deepEqual(controls,['solid','0px','',true,true], 'Only the red Stop control gets a border; queue actions are accessible icons');
  };
  await checkControls('pause-queue');
  await click(ed,'[data-action="pause-queue"]');
  await until(()=>has(ed,'[data-action="resume-queue"]'),'queue paused');
  await checkControls('resume-queue');
  await click(ed,'[data-action="resume-queue"]');
  await until(()=>has(ed,'[data-action="pause-queue"]'),'queue resumed');
  assert.equal((await attempts()).length,4,'sent a second prompt before the local agent finished');
  local.stdout.resume();
  await until(async()=>(await attempts()).length===5 && !await has(ed,'.composer .stop') && !await has(ed,'[data-queue-item]'),'queued local turn finished');
  const turns = (await attempts()).slice(3);
  assert.equal(turns.length,2);
  assert(turns[0][1].includes(first) && !turns[0][1].includes(second) && turns[1][1].includes(second));
  pass('Grok offers only queue and interrupt, and delivers the follow-up as a separate local turn');
  app.exit(0);
})().catch(error=>{console.error(error);console.error('Artifacts: '+temp);app.exit(1);});
`);
// My playbooks live in the person's home folder: the run keeps its own, so it never reads or writes theirs.
const env = { ...process.env, OMS_PLAYBOOKS_DIR: join(temp, 'playbooks') };
delete env.ELECTRON_RUN_AS_NODE;
async function run(args = []) {
  return new Promise(resolve => {
    const child = spawn(electron, [join(temp, 'runner.cjs'), ...args], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 120000);
    child.on('error', error => { clearTimeout(timeout); console.error(error); resolve(1); });
    child.on('exit', code => { clearTimeout(timeout); resolve(code ?? 1); });
  });
}
process.exitCode = await run(process.argv.slice(2));

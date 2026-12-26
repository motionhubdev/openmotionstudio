// Exercise the built application, real IPC and project files with isolated user data.
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import electron from 'electron';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
// A film of one clip whose colour changes on frame 89, in three scenes: whole, shown late and further in, held past its end.
const clipFilm = `import {Film, Scene, Layer, Video} from '@motionhub/runtime';
import clip from './media/clip.mp4';
export const film = {width: 64, height: 64, fps: 30};
export default function Main() {
  return <Film><Layer id="ground"><div style={{width: '100%', height: '100%', background: '#000'}} /></Layer>
    <Scene id="whole" duration={3}><Layer id="clip"><Video src={clip} /></Layer></Scene>
    <Scene id="trimmed" duration={2}><Layer id="clip"><Video src={clip} startAt={1} trimBefore={2.5} /></Layer></Scene>
    <Scene id="held" duration={5}><Layer id="clip"><Video src={clip} /></Layer></Scene>
  </Film>;
}
`;
const temp = await mkdtemp(join(tmpdir(), 'oms-studio-test-'));
await mkdir(join(temp, 'user-data'));
await writeFile(join(temp, 'user-data/settings.json'), JSON.stringify({ providers: [], active: null, workspace: join(temp, 'projects'), preferences: { language: 'zh-CN', theme: 'light' } }));
await writeFile(join(temp, 'runner.cjs'), `
const { app, BaseWindow, BrowserWindow, dialog, Notification, Tray, webContents, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const temp = ${JSON.stringify(temp)};
app.setPath('userData', path.join(temp, 'user-data'));
// The draft test needs an unavailable assistant even if this computer has Claude Code installed and signed in.
const access = fs.access;
const claude = path.join(require('node:os').homedir(),'.local','bin',process.platform === 'win32' ? 'claude.exe' : 'claude');
fs.access = (file,...args) => access(file === claude ? path.join(temp,'missing-claude') : file,...args);
app.setAppPath(${JSON.stringify(desktop)});
const editorWindow = require(${JSON.stringify(join(desktop, 'scripts', 'hidden-windows.cjs'))});
let trayMenu;
Tray.prototype.setContextMenu = function(menu) { trayMenu = menu; };
const notifications = [];
Notification.isSupported = () => true;
Notification.prototype.show = function() { notifications.push(this); };
const prompts = [], answers = [];
dialog.showMessageBox = async (...args) => {
  const options = args.at(-1);
  prompts.push(options);
  const answer = answers.shift();
  if (!answer) throw Error('Unexpected system prompt: ' + options.message);
  return answer;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) { for (let i=0;i<160;i++) { const value = await fn(); if(value) return value; await sleep(100); } throw Error('Timed out: '+label); }
const js = (wc, source) => wc.executeJavaScript(source, true);
const has = (wc, selector) => js(wc, '!!document.querySelector('+JSON.stringify(selector)+')');
const click = async (wc, selector) => {
  await until(()=>has(wc,selector),'click target: '+selector);
  await js(wc,'document.querySelector('+JSON.stringify(selector)+').click()');
  await sleep(120);
};
const text = wc => js(wc, 'document.body.innerText');
// The first run's headline sets its second phrase on a line of its own, so it is read as one line of text.
const firstRun = wc => js(wc, '('+(()=>document.querySelector('.onboarding h1')?.textContent.replace(/\\s+/g,' ').trim() ?? null).toString()+')()');
async function button(wc, label, scope='') {
  const found = await js(wc, '('+((label,scope)=>{ const buttons=[...document.querySelectorAll(scope+'button')]; const el=buttons.find(b=>b.textContent.trim()===label||b.getAttribute('aria-label')===label); if(!el) return false; el.click();return true; }).toString()+')('+JSON.stringify(label)+','+JSON.stringify(scope)+')');
  if (!found) assert.fail('Missing button: '+label+'; visible buttons: '+await js(wc,'[...document.querySelectorAll("button")].filter(b=>b.offsetParent).map(b=>b.ariaLabel||b.textContent.trim()).join(", ")'));
  await sleep(150);
}
async function input(wc, selector, value) {
  await js(wc, '('+((selector,value)=>{ const el=document.querySelector(selector);Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true})); }).toString()+')('+JSON.stringify(selector)+','+JSON.stringify(value)+')'); await sleep(100);
}
async function choice(wc, label, option) { await click(wc,'[role="combobox"][aria-label="'+label+'"]'); await js(wc, '('+(option=>[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent===option)?.click()).toString()+')('+JSON.stringify(option)+')'); await sleep(150); }
async function shot(wc,name) {
  // Hidden Chromium windows can otherwise return the preceding compositor frame.
  const host = editorWindow(wc);
  const win = host ?? BrowserWindow.fromWebContents(wc);
  // A child view of a never-shown BaseWindow has no compositor surface on Windows.
  if (host && process.platform === 'win32') {
    host.setOpacity(0);
    host.setIgnoreMouseEvents(true);
    host.setSkipTaskbar(true);
    host.showInactive();
  }
  const [w,h] = win.getSize(); win.setSize(w+1,h); await sleep(150); win.setSize(w,h); await sleep(150);
  await fs.writeFile(path.join(temp,name+'.png'),(await wc.capturePage({},{stayHidden:true})).toPNG());
}
function pass(label) { console.log('PASS '+label); }
// Simulate only model decisions. The project, tool restrictions, verification and export are real.
const decisions = [], requests = [];
async function modelResponse(body, signal) {
  requests.push(JSON.parse(body));
  const step = await decisions.shift();
  assert(step, 'unexpected model call');
  if (step.waitForStop) {
    signal.throwIfAborted();
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  }
  const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: 'call_' + requests.length,
    type: 'function', function: { name: step.name, arguments: JSON.stringify(step.args ?? {}) } }] };
  const chunk = { choices: [{ index: 0, delta, finish_reason: delta.content ? 'stop' : 'tool_calls' }] };
  return new Response('data: ' + JSON.stringify(chunk) + '\\n\\ndata: [DONE]\\n\\n', { headers: { 'Content-Type': 'text/event-stream' } });
}
// An inherited staging address must not win.
app.whenReady().then(() => {
  const network = session.fromPartition('oms-network', { cache: false });
  const request = network.fetch.bind(network);
  let reads = 0;
  network.fetch = async (url, init) => {
    if (String(url) === 'https://icons.example/') return new Response('<link rel="icon" href="/icon.svg">');
    if (String(url) === 'https://icons.example/icon.svg') return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle fill="red" cx="10" cy="10" r="10"/></svg>');
    if (String(url).startsWith('https://openmotion.studio/api/models?')) return Response.json({ ways: {
      deepseek: { baseUrl:'https://api.deepseek.com', protocol:'openai', models:[{id:'deepseek-flash', name:'DeepSeek Flash'}] },
    } });
    if (String(url) === 'http://localhost:11434/v1/models') return Response.json({ data:[{id:'local-model'}] });
    if (String(url).startsWith('https://api.deepseek.com/')) return modelResponse(init.body, init.signal);
    if (String(url) !== 'https://openmotion.studio/playbooks/index.json') return request(url, init);
    if (++reads === 1) return new Response(null, { status: 503 });
    return Response.json({ playbooks: [{ id: 'recovered', name: 'Recovered playbook', version: 1,
      url: '/playbooks/recovered.omp', sha256: 'a'.repeat(64), bytes: 100 }] });
  };
});
require(${JSON.stringify(join(desktop, 'out/main/index.js'))});
(async()=>{
  await app.whenReady();
  const win = await until(()=>BrowserWindow.getAllWindows()[0], 'main window');
  const home = win.webContents;
  const editors = () => webContents.getAllWebContents().filter(w => w !== home && w.getURL() === home.getURL());
  const tasks = () => js(home,'window.studio.tasks()');
  const taskFor = async dir => (await tasks()).find(t => t.project.path === dir);
  const queueProject = 'Reading app launch teaser: calm, warm';
  const afterStop = 'Save this direction for later.';
  const queue = wc => js(wc,'window.studio.messageQueue()');
  const waitingTexts = async wc => (await queue(wc)).items.map(item => item.text);
  const lastInput = () => JSON.stringify(requests.at(-1)?.messages.at(-1));
  async function compose(wc, value, enter = false) {
    await input(wc,'.composer textarea',value);
    if (enter) await js(wc, 'document.querySelector(".composer textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))');
    else await click(wc,'.composer .send:enabled');
    await until(()=>js(wc,'document.querySelector(".composer textarea").value === ""'),'composer accepted: '+value);
  }
  const editorFor = async dir => until(async () => {
    for (const contents of editors()) {
      if (!editorWindow(contents) || contents.isLoading() || !await has(contents,'.composer textarea')) continue;
      if (!dir || (await js(contents,'window.studio.currentProject()'))?.path === dir) return contents;
    }
  }, 'dedicated editor for '+(dir || 'first project'));
  function checkWindows(count) {
    const all = editors();
    assert.equal(all.length, count, 'one live view per project');
    const hosts = all.map(editorWindow);
    assert(hosts.every(host => host instanceof BaseWindow && host !== win), 'Home must never host an editor');
    assert.equal(new Set(hosts).size, count, 'each project owns a different editor window');
    assert.equal(win.webContents, home, 'Home was replaced');
    assert.equal(BrowserWindow.getAllWindows().filter(w => w.webContents.getURL() === home.getURL()).length, 1, 'second Home');
  }
  async function release(contents) {
    const dir = (await js(contents,'window.studio.currentProject()')).path;
    const host = editorWindow(contents);
    host.close();
    await until(async () => host.isDestroyed() && contents.isDestroyed() && !await taskFor(dir),'idle project released: '+dir).catch(async error => {
      console.error('Release state', { closed: host.isDestroyed(), released: contents.isDestroyed(), status: (await taskFor(dir))?.status, prompt: prompts.at(-1)?.message });
      throw error;
    });
  }
  async function respond(action, response, checkboxChecked = false) {
    const index = prompts.length;
    answers.push({ response, checkboxChecked });
    action();
    return until(() => prompts[index], 'native confirmation');
  }
  await until(async()=>!home.isLoading() && await js(home,'!!document.querySelector(".onboarding, .home-hero, .home-title")'),'home loaded');
  if(process.argv.includes('--verify-relaunch')) {
    assert.equal(await firstRun(home),null,'onboarding repeated after restart');
    assert((await text(home)).includes('继续创作'),'library missing after restart');
    assert.equal(await js(home,'document.documentElement.dataset.theme'),'dark');
    // A window paints in the theme chosen from its first frame: the pages' colour scheme is it from launch.
    assert.equal(require('electron').nativeTheme.themeSource,'dark','the chosen theme is not the colour scheme at launch');
    assert.equal(await js(home,'matchMedia("(prefers-color-scheme: dark)").matches'),true);
    assert((await js(home,'window.studio.providers()')).providers.some(p=>p.offering==='deepseek'));
    pass('restart preserves completed onboarding, library, preferences and providers');
    assert((await js(home,'window.studio.agents()')).harnesses.some(h=>h.kind==='kimi'),'an installed agent was not kept');
    assert(!(await js(home,'window.studio.voicePlugins()')).some(p=>p.id==='azure'),'an uninstalled voice came back');
    pass('restart keeps the plugins installed and uninstalled');
    const project = (await js(home,'window.studio.projectLibrary()')).find(p => p.provisionalTitle === queueProject);
    assert(project, 'queued project missing on restart');
    await js(home,'window.studio.openRecent('+JSON.stringify(project.path)+')');
    const restored = await editorFor(project.path);
    await until(()=>has(restored,'[data-action="resume-queue"]:enabled'),'restored queue awaits confirmation');
    assert((await queue(restored)).paused);
    assert.deepEqual(await waitingTexts(restored),[afterStop]);
    assert.equal(requests.length,0,'a saved message ran on restart without consent');
    decisions.push('Resumed only when asked.');
    await click(restored,'[data-action="resume-queue"]:enabled');
    await until(async()=> (await taskFor(project.path))?.status==='done' && (await text(restored)).includes('Resumed only when asked.'),'resumed queue finished');
    assert.equal(requests.length,1);
    assert(lastInput().includes(afterStop));
    assert.deepEqual(await waitingTexts(restored),[]);
    await release(restored);
    pass('restart keeps unsent messages paused until explicit resume'); app.exit(0); return;
  }
  assert.equal((await until(()=>firstRun(home),'onboarding ready')).replace(/ /g,''),'准备好，开始第一个视频。');
  assert((await text(home)).includes('界面偏好')); pass('first-run onboarding');
  await choice(home,'语言','English'); assert.equal(await firstRun(home),'Make room for your first film.');
  await choice(home,'Language','简体中文');
  await choice(home,'主题','深色'); assert.equal(await js(home,'document.documentElement.dataset.theme'),'dark');
  assert.equal(require('electron').nativeTheme.themeSource,'dark','the theme chosen is not the colour scheme');
  await choice(home,'主题','浅色'); assert.equal(require('electron').nativeTheme.themeSource,'light');
  pass('live language and theme');
  win.setSize(960,600); await sleep(200); await shot(home,'onboarding-small');
  assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'), 'onboarding overflow');
  assert(await js(home,'document.querySelector(".setup-actions").getBoundingClientRect().bottom <= innerHeight'), 'onboarding primary action is below fold');
  await button(home,'继续'); assert((await text(home)).includes('作品保存在哪里'));
  await button(home,'继续'); assert((await text(home)).includes('选择创作方式'));
  await button(home,'添加 API Key','.setup-options ');
  await click(home,'.presets [data-maker="ollama"]');
  await button(home,'返回原页面');
  assert((await text(home)).includes('选择创作方式') && !await js(home,'!!document.querySelector("dialog:modal")'),'browsing a service must not require saving');
  // A service from the catalogue (ADR 0031): a key, its default model, nothing else asked; saving calls nothing.
  await button(home,'添加 API Key','.setup-options ');
  await click(home,'.presets [data-maker="deepseek"]');
  await input(home,'.provider-form input[type="password"]','sk-qa-not-a-key');
  await button(home,'返回原页面');
  await button(home,'保存并继续');
  await until(async()=>(await text(home)).includes('选择创作方式'),'save and return');
  const saved=JSON.parse(await fs.readFile(path.join(temp,'user-data/settings.json'),'utf8'));
  assert(saved.providers.some(p=>p.offering==='deepseek' && p.model==='deepseek-flash' && p.baseUrl==='https://api.deepseek.com' && !('images' in p))); pass('real provider save and return to onboarding step');
  await button(home,'先体验制作手册');
  assert.equal(await firstRun(home),null,'onboarding shown after it was finished');
  // With no playbook of the person's yet, the library opens on the built-in ones.
  await until(()=>has(home,'button.home-playbook'),'built-in playbooks listed');
  await until(()=>has(home,'.catalogue-notice button'),'catalogue retry available');
  assert((await text(home)).includes('503'));
  // The site listing must remain discoverable even after a copy has been installed and renamed.
  await click(home,'.segmented [role="tab"]:last-child');
  const installedDir = path.join(temp,'playbooks','local-copy');
  await fs.mkdir(installedDir,{recursive:true});
  await fs.writeFile(path.join(installedDir,'playbook.json'),JSON.stringify({id:'recovered',name:'Local edits',version:1,origin:{from:'catalog',id:'recovered',version:1}}));
  await fs.writeFile(path.join(installedDir,'PLAYBOOK.md'),'# Local edits');
  await button(home,'重试','.catalogue-notice ');
  await until(async()=>(await text(home)).includes('Recovered playbook') && !(await has(home,'.catalogue-notice')),'catalogue restored without leaving the page');
  await until(()=>js(home,'[...document.querySelectorAll("button.home-playbook")].some(b=>b.innerText.includes("Recovered playbook") && b.innerText.includes("已安装"))'),'installed listing remains in Discover');
  await js(home,'[...document.querySelectorAll("button.home-playbook")].find(b=>b.innerText.includes("Recovered playbook")).click()');
  await until(()=>js(home,'document.querySelector(".playbook-page")?.innerText.includes("Local edits")'),'open the installed copy from Discover');
  await click(home,'.playbook-back');
  pass('manual catalogue retry shows installed listings and opens local edits');
  assert(!(await has(home,'.home-playbook .lucide-play')), 'cards must not promise immediate playback');
  await click(home,'button.home-playbook');
  assert.equal((await fs.readdir(path.join(temp,'projects'))).length,0,'preview created project');
  // Its example builds into the player, above what the playbook is and its action.
  await until(()=>has(home,'.playbook-page .play:not(:disabled)'),'playbook example loads');
  await shot(home,'playbook-small');
  assert(await has(home,'.playbook-page-actions button:not(:disabled)'), 'playbook has no action to use it');
  pass('playbook preview does not create project');
  const playingExample = '.playbook-stage .play[aria-label="暂停"]';
  assert(await has(home,'.playbook-stage .play[aria-label="播放"]'), 'opening a playbook must not autoplay');
  assert.equal(await js(home,'Number(document.querySelector(".playbook-stage .stage-seek").value)'),0);
  await click(home,'.playbook-picture .example-toggle');
  await until(()=>has(home,playingExample),'example playing before opening a film');
  await button(home,'全屏','.playbook-stage ');
  await until(()=>has(home,'.playbook-stage:fullscreen [aria-label="退出全屏"]'),'full-screen playbook controls');
  await button(home,'退出全屏','.playbook-stage ');
  await until(()=>js(home,'!document.fullscreenElement'),'leave full screen');
  await js(home,'(()=>{const bar=document.querySelector(".playbook-stage .stage-seek"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(bar,Number(bar.max)-0.6);bar.dispatchEvent(new Event("input",{bubbles:true}))})()');
  await until(()=>has(home,'.playbook-stage [aria-label="播放"]'),'paused after seeking');
  await click(home,'.playbook-stage .play');
  await until(()=>js(home,'(()=>{const bar=document.querySelector(".playbook-stage .stage-seek");return Number(bar.value)>=Number(bar.max)-0.1 && document.querySelector(".playbook-stage .play").ariaLabel==="播放"})()'),'example stops at the end');
  await click(home,'.playbook-stage .play');
  await until(()=>has(home,playingExample),'manual replay');
  pass('full-screen example stops after one play and can replay');
  await button(home,'使用此制作手册');
  await until(()=>has(home,'.playbook-stage .play[aria-label="播放"]'),'example paused while opening the editor');
  const editor = await editorFor();
  checkWindows(1);
  assert(await has(editor,'[aria-label="键盘快捷键"]') && await has(home,'.playbook-page'), 'playbook page must remain in Home');
  assert.equal(await js(home,'window.studio.currentProject()'),null);
  assert(editorWindow(editor).isFocused() && !win.isFocused(), 'editor gets focus');
  const visible = selector => js(editor,'!!document.querySelector('+JSON.stringify(selector)+')?.checkVisibility()');
  async function workspace(id) {
    await until(()=>has(editor,'[data-workspace="'+id+'"] .wn-open[aria-current=page]'),'active workspace: '+id);
    await until(()=>js(editor,'('+(()=>{
      const marker = document.querySelector('.wn-slider').getBoundingClientRect();
      const active = document.querySelector('.wn-open[aria-current]').getBoundingClientRect();
      return Math.abs(marker.left-active.left)<1 && Math.abs(marker.right-active.right)<1;
    }).toString()+')()'),'mode indicator aligned with '+id);
    if (id !== 'edit') await until(()=>js(editor,'('+(()=>{
      const titles = [...document.querySelectorAll('.workspace-title')].filter(el=>el.checkVisibility());
      return titles.length === 1 && titles[0].textContent === document.querySelector('.wn-open[aria-current=page]').ariaLabel && titles[0].parentElement.firstElementChild === titles[0];
    }).toString()+')()'),'leading title matches the active workspace: '+id);
    if (id === 'code' || id === 'assets') assert(await js(editor,'('+(()=>{
      const head = [...document.querySelectorAll('.library-head')].find(el=>el.checkVisibility());
      const panel = head.parentElement;
      const panes = panel.matches('.code-workspace') ? ['.side','.code-view'] : ['.assets-panel'];
      const box = head.getBoundingClientRect();
      const title = head.querySelector('.workspace-title').getBoundingClientRect();
      return Math.abs(box.height - 52) < 1 && Math.abs(title.left - box.left - 14) < 1 && Math.abs(title.top + title.height / 2 - box.top - 26) <= 1 &&
        Math.abs(box.width - panel.clientWidth) < 1 && head.scrollWidth <= head.clientWidth &&
        Math.abs(box.right - head.lastElementChild.getBoundingClientRect().right - 14) < 1 &&
        panes.every(sel => Math.abs(panel.querySelector(sel).getBoundingClientRect().top - box.bottom) < 0.01);
    }).toString()+')()'),'Full-width tool header above content: '+id);
    const blocked = await js(editor,'('+(()=> [...document.querySelectorAll('.wn-open[aria-current], [data-workspace=edit] .wn-open, .wn-tools, .export > button')].filter(el=>{
      const r = el.getBoundingClientRect();
      return !r.width || r.left<0 || r.right>innerWidth || !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }).map(el=>el.outerHTML.slice(0,120))).toString()+')()');
    assert.deepEqual(blocked, [], 'workspace controls must be visible and clickable: '+blocked);
  }
  assert.equal(await js(editor,'document.documentElement.dataset.theme'),'light');
  await until(()=>has(editor,'.play:enabled'),'playable video');
  await shot(editor,'editor-light');
  // Exercise Chromium's actual pseudo-classes even in a hidden window without desktop focus.
  const devtools = editor.debugger;
  devtools.attach();
  try {
    await devtools.sendCommand('DOM.enable');
    await devtools.sendCommand('CSS.enable');
    const {root} = await devtools.sendCommand('DOM.getDocument');
    const force = async (selector, forcedPseudoClasses) => {
      const {nodeId} = await devtools.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector});
      await devtools.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses});
    };
    for (const [focused, hovered] of [['.film-check','.film-export'],['.film-export','.export-more'],['.export-more','.film-export']]) {
      await force(focused,['focus','focus-visible']);
      await force(hovered,['hover']);
      const ring = await js(editor,'getComputedStyle(document.querySelector('+JSON.stringify(focused)+')).outlineWidth');
      const offset = await js(editor,'getComputedStyle(document.querySelector('+JSON.stringify(focused)+')).outlineOffset');
      assert(parseFloat(ring) >= 2 && parseFloat(offset) <= -parseFloat(ring), focused+' must keep the entire keyboard ring inside its edge');
      await force(focused,[]);
      await force(hovered,[]);
    }
  } finally { devtools.detach(); }
  pass('keyboard focus survives hover on adjoining controls');
  await click(editor,'.project-switcher-button');
  await button(editor,'历史版本');
  await until(()=>visible('dialog[open] .version-timeline, dialog[open] .note'),'version history in a dialog');
  await click(editor,'dialog[open] .panel-head button');
  await click(editor,'.export .film-check:enabled');
  await until(()=>visible('dialog[open] .film-check-status .passed, dialog[open] .film-check-status .warning'),'automatic technical check');
  await shot(editor,'technical-checks');
  await click(editor,'dialog[open] .dialog-actions .accent');
  await until(()=>visible('dialog[open] .export-spec'),'check to export');
  assert(await has(editor,'dialog[open] .dialog-actions .accent:enabled'),'export reuses the completed check');
  assert(!await has(editor,'dialog[open] .checklist-item'),'export has no creative checklist');
  await shot(editor,'technical-export');
  await click(editor,'dialog[open] .panel-head button');
  await click(editor,'.export .film-export');
  await until(()=>visible('dialog[open] .export-spec'),'direct export');
  await click(editor,'dialog[open] .panel-head button');
  pass('project history, technical checks and export dialogs');
  await workspace('edit');
  const pinnedBook = '[data-workspace=edit] + [data-workspace=playbook] .wn-open';
  await until(()=>has(editor,pinnedBook),'linked playbook pinned beside video editing');
  const linked = await js(editor,'window.studio.playbookStatus().then(s=>s.playbook)');
  const bookTip = await js(editor,'document.querySelector("[data-workspace=playbook] .wn-open").dataset.tip');
  assert(bookTip.includes(linked.name_zh || linked.name) && bookTip.includes('v'+linked.version),'playbook tooltip identifies the linked method and version');
  await click(editor,pinnedBook);
  await workspace('playbook');
  const bookPage = id => click(editor,'.book-nav [data-page='+id+']');
  await until(()=>has(editor,'.book-overview .play:enabled'),'independent example in the editor');
  await shot(editor,'playbook-linked');
  const posterPath = path.join(temp,'Opening.png');
  const posterArea = await js(editor,'('+(()=>{
    const {x,y,width,height} = document.querySelector('.book-overview .playbook-picture iframe').getBoundingClientRect();
    return {x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)};
  }).toString()+')()');
  await fs.writeFile(posterPath,(await editor.capturePage(posterArea,{stayHidden:true})).toPNG());
  await click(editor,'.book-overview .play');
  await until(()=>has(editor,'.book-overview .play[aria-label="暂停"]'),'example plays');
  await bookPage('method');
  assert(!await has(editor,'.book-overview iframe'),'the example leaves with its page');
  await until(()=>has(editor,'[data-chapter=Inputs] .playbook-markdown'),'read continuous chapters');
  await click(editor,'.book-reader .playbook-chapters button:nth-child(2)');
  await until(()=>has(editor,'.book-reader .playbook-chapters button:nth-child(2)[aria-current=true]'),'switch playbook chapters');
  await input(editor,'.composer textarea','Keep my draft');
  await click(editor,'[data-chapter=Inputs] .book-quote');
  await until(()=>has(editor,'.composer-quotes li'),'quote a whole chapter');
  assert.equal(await js(editor,'document.querySelector(".composer textarea").value'),'Keep my draft');
  await click(editor,'.composer-quotes button');
  await js(editor,'window.getSelection().selectAllChildren(document.querySelector("[data-chapter=Inputs] .playbook-markdown li"))');
  await until(()=>has(editor,'.book-quote-selection'),'offer selected passage');
  await click(editor,'.book-quote-selection');
  await until(()=>has(editor,'.composer-quotes li'),'quote just the selection');
  await shot(editor,'book-method');
  await click(editor,'.composer-quotes button');
  await input(editor,'.composer textarea','');
  await button(editor,'编辑','[data-chapter=Inputs] ');
  await input(editor,'.playbook-text-edit','Keep this chapter draft');
  await click(editor,'[data-workspace=edit] .wn-open');
  await click(editor,pinnedBook);
  await bookPage('lessons');
  await until(()=>visible('.book-lessons'),'review lessons');
  await bookPage('method');
  assert.equal(await js(editor,'document.querySelector(".playbook-text-edit").value'),'Keep this chapter draft');
  await click(editor,'.playbook-text-actions .quiet');
  await until(()=>has(editor,'.book-check .checklist-item'),'checklist shows the film’s results');
  await bookPage('films');
  await until(()=>visible('.book-film-poster'),'related film cover');
  await click(editor,'.book-film-poster');
  await until(()=>has(editor,'.book-film-preview .play:enabled'),'preview this specific film');
  await click(editor,'.book-film-heading .icon-button');
  await bookPage('history');
  await until(()=>visible('.book-version-heading'),'version history');
  await click(editor,'.book-more > button');
  await until(()=>visible('.book-more .menu'),'playbook actions');
  await click(editor,'.book-more > button');
  pass('playbook overview, method, quotes, drafts, checklist, lessons, related film preview and history');
  await click(editor,'[data-workspace=edit] .wn-open');
  await workspace('edit');
  if (await has(editor,'.rail-side')) await click(editor,'.rail-side');
  await click(editor,'.side-tabs nav button:last-child');
  const { execFileSync } = require('node:child_process');
  const ffmpeg = ${JSON.stringify(ffmpeg)};
  const assetClip = path.join(temp,'clip.mp4');
  execFileSync(ffmpeg,['-v','error','-filter_complex','color=red:s=64x64:r=30:d=3,trim=end_frame=89[a];color=lime:s=64x64:r=30:d=2,trim=end_frame=31[b];[a][b]concat=n=2:v=1[v]','-map','[v]','-c:v','libx264','-pix_fmt','yuv420p',assetClip]);
  const assetPicker = dialog.showOpenDialog;
  let assetExtensions;
  dialog.showOpenDialog = async (...args) => {
    assetExtensions = args.at(-1).filters.flatMap(filter=>filter.extensions);
    return {canceled:false,filePaths:[assetClip]};
  };
  try { await click(editor,'.assets-panel .asset-actions button:enabled'); }
  finally { dialog.showOpenDialog = assetPicker; }
  assert(['mp4','png','mp3','woff2'].every(ext=>assetExtensions.includes(ext)), 'the asset picker supports every media kind');
  const clipCard = '.asset-card[data-path="media/clip.mp4"]';
  const posterCard = '.asset-card[data-path="media/Opening.png"]';
  const assetSearch = '.asset-search input';
  const closeAsset = '.asset-head .icon-button:last-child';
  const inspectVideo = () => until(()=>js(editor,'('+(()=>{
    const v = document.querySelector('.asset-inspector video');
    return v?.readyState >= 2 && v.videoWidth === 64 && v.videoHeight === 64;
  }).toString()+')()'),'imported video decodes in asset preview');
  await until(()=>visible(clipCard),'imported clip in sidebar');
  async function dropFile(selector, file) {
    const coords = await js(editor,'('+((sel)=>{
      const rect=document.querySelector(sel).getBoundingClientRect();
      return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
    }).toString()+')('+JSON.stringify(selector)+')');
    editor.debugger.attach();
    try {
      for (const type of ['dragEnter','dragOver','drop']) await editor.debugger.sendCommand('Input.dispatchDragEvent',{type,...coords,data:{items:[],files:[file],dragOperationsMask:1}});
    } finally { editor.debugger.detach(); }
  }
  await dropFile('.asset-browser',posterPath);
  await until(()=>visible(posterCard),'drop directly into the library');
  assert(!await has(editor,'.reference-cards'), 'import media without attaching it to chat');
  await shot(editor,'assets-side-light');
  await click(editor,posterCard);
  await until(()=>js(editor,'document.querySelector("dialog[open] .asset-inspector img")?.naturalWidth > 0'),'sidebar image preview');
  await click(editor,closeAsset);
  await button(editor,'素材库','.side-tabs ');
  await workspace('assets');
  assert(await visible('.assets-panel[data-expanded=true]'));
  await until(()=>visible('.asset-main .asset-inspector img'),'carry sidebar selection to non-modal details');
  await shot(editor,'assets-light');
  const [clipHeight,posterHeight] = await js(editor,JSON.stringify([clipCard,posterCard])+'.map(card=>document.querySelector(card+" .asset-cover").getBoundingClientRect().height)');
  assert(clipHeight > 0 && Math.abs(clipHeight-posterHeight)<1,'square clips and widescreen stills share the same grid thumbnail height');
  await click(editor,'.asset-grid [data-kind=font] .asset-card');
  await until(()=>visible('.asset-inspector .av-type'),'editable font preview');
  await input(editor,'.asset-inspector .av-type','Kinetic type');
  await input(editor,'.asset-inspector .av-size input','36');
  assert(await js(editor,'document.querySelector(".av-type").value === "Kinetic type" && getComputedStyle(document.querySelector(".av-type")).fontSize === "36px"'),'font sample text and size');
  await click(editor,'.asset-grid [data-kind=audio] .asset-card');
  await until(()=>visible('.asset-inspector .av-wave svg path'),'audio waveform');
  await shot(editor,'assets-audio-light');
  await click(editor,clipCard);
  await inspectVideo();
  await js(editor,'document.querySelector(".asset-inspector video").play()');
  await until(()=>js(editor,'document.querySelector(".asset-inspector video").currentTime > 0'),'play a video in details');
  await click(editor,'.asset-head .icon-button:first-of-type');
  await until(()=>visible('dialog[open] .asset-inspector video'),'large video preview');
  await inspectVideo();
  await shot(editor,'assets-video-light');
  await click(editor,closeAsset);
  await until(()=>visible('.asset-main .asset-inspector'),'return to details');
  await click(editor,posterCard+' ~ .asset-tick');
  await input(editor,'.composer textarea','Keep my asset draft');
  await click(editor,'.asset-batch .button:enabled');
  await until(()=>js(editor,'document.querySelectorAll(".reference-cards li").length===2'),'attach both selected assets');
  assert.deepEqual(await js(editor,'Array.from(document.querySelectorAll(".reference-cards strong"),e=>e.textContent).sort()'),['Opening.png','clip.mp4']);
  await shot(editor,'assets-batch-light');
  await click(editor,'.reference-cards li button.icon-button');
  await click(editor,'.reference-cards li button.icon-button');
  assert(!await has(editor,'.reference-cards'));
  assert.equal(await js(editor,'document.querySelector(".composer textarea").value'),'Keep my asset draft');
  await input(editor,'.composer textarea','');
  await click(editor,'.asset-batch .icon-button');
  assert(!await has(editor,'.asset-card[aria-pressed=true]'));
  await click(editor,'.asset-options .icon-button:last-child');
  assert(await visible('.asset-grid[data-list=true]'));
  await input(editor,assetSearch,'OPENING');
  assert(await visible(posterCard) && !await has(editor,clipCard),'filter names case-insensitively');
  await click(editor,posterCard);
  await click(editor,'[data-workspace=edit] .wn-open');
  await workspace('edit');
  assert(await visible('.assets-panel[data-expanded=false]'));
  assert(await visible(posterCard+'[aria-pressed=true]') && !await has(editor,clipCard),'keep selection and filter on return to the sidebar');
  await input(editor,assetSearch,'');
  await until(()=>visible(clipCard),'clear asset search');
  pass('asset import, sidebar and workspace details, video playback, multi-reference draft and search continuity');
  await click(editor,'.side-tabs nav button:first-child');
  await click(editor,'.wn-tools');
  await button(editor,'代码','.wn-menu ');
  await workspace('code');
  await until(()=>js(editor,'document.querySelector(".code-tree")?.innerText.includes("film.tsx") && !!document.querySelector(".code-text .code-line")'),'film source and file tree');
  assert(await visible('.code-tree') && await visible('.code-text'));
  await shot(editor,'code-light');
  await click(editor,'[data-workspace=edit] .wn-open');
  await workspace('edit');
  assert(await has(editor,pinnedBook),'opening other tools must not move the linked playbook');
  await shot(editor,'workspace-modes');
  assert(!await has(editor,'.wn-track .wn-close'), 'mode switch must contain no close controls');
  // Drive Chromium input rather than synthesizing the events the gesture should produce.
  editor.debugger.attach('1.3');
  const dispatchInput = (method, params) => editor.debugger.sendCommand(method, params);
  const modePoint = id => js(editor,'('+((id)=>{
    const r = document.querySelector('[data-workspace='+id+'] .wn-open').getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};
  }).toString()+')('+JSON.stringify(id)+')');
  async function modeMouse(id,button) {
    const pos = await modePoint(id);
    for (const type of ['mousePressed','mouseReleased']) await dispatchInput('Input.dispatchMouseEvent',{type,button,...pos,clickCount:1});
  }
  await modeMouse('edit','middle');
  await workspace('edit');
  await modeMouse('playbook','middle');
  await modeMouse('playbook','right');
  await until(()=>has(editor,'.wn-context button:only-child'),'pinned playbook only offers a bulk close');
  assert.equal(await js(editor,'document.querySelector(".wn-context button").textContent'),'关闭全部工作区','no individual close for a linked playbook');
  await modeMouse('edit','left');
  await until(async()=>!await has(editor,'.wn-context'),'dismiss playbook menu');
  assert(await has(editor,pinnedBook),'middle click must keep the linked playbook');
  await modeMouse('assets','middle');
  await until(()=>js(editor,'!document.querySelector("[data-workspace=assets]")'),'middle click closes only its target');
  await click(editor,'.wn-tools');
  await button(editor,'素材库','.wn-menu ');
  await workspace('assets');
  await click(editor,'[data-workspace=edit] .wn-open');
  await workspace('edit');
  await dispatchInput('Emulation.setTouchEmulationEnabled',{enabled:true});
  const touch = (type,...touchPoints) => dispatchInput('Input.dispatchTouchEvent',{type,touchPoints});
  const codePoint = await modePoint('code');
  await touch('touchStart',codePoint);
  await touch('touchMove',{...codePoint,x:codePoint.x+24});
  await new Promise(resolve=>setTimeout(resolve,650));
  await touch('touchEnd');
  await workspace('edit');
  assert(!await has(editor,'.wn-context'),'sliding cancels a hold');
  await touch('touchStart',codePoint);
  await new Promise(resolve=>setTimeout(resolve,650));
  await touch('touchEnd');
  await new Promise(resolve=>setTimeout(resolve,350));
  assert(await has(editor,'.wn-context'),'release keeps the touch menu open');
  await workspace('edit');
  await touch('touchStart',await modePoint('assets'));
  await touch('touchEnd');
  await workspace('assets');
  assert(!await has(editor,'.wn-context'),'a tap switches and dismisses the menu');
  await dispatchInput('Emulation.setTouchEmulationEnabled',{enabled:false});
  await modeMouse('code','right');
  editor.debugger.detach();
  await until(()=>has(editor,'.wn-context'),'right click opens the menu');
  pass('touch hold, slide cancellation, tap, middle and right click');
  await workspace('assets');
  await shot(editor,'workspace-context');
  await button(editor,'关闭其他工作区','.wn-context ');
  await workspace('code');
  assert(!await has(editor,'[data-workspace=assets]'));
  await click(editor,'.wn-tools');
  await shot(editor,'workspace-tools');
  await button(editor,'关闭全部工作区','.wn-menu ');
  await workspace('edit');
  assert.deepEqual(await js(editor,'Array.from(document.querySelectorAll(".wn-tab"),tab=>tab.dataset.workspace)'),['edit','playbook'],'bulk close keeps both fixed workspaces');
  pass('workspace navigation, expanded assets, restored side panel and code tree');
  await button(editor,'首页');
  await until(()=>win.isFocused(),'Home button focuses Home');
  assert(await has(home,'.playbook-page'), 'Home button lost the playbook page');
  checkWindows(1);
  assert(!(await has(home,playingExample)) && !home.isCurrentlyAudible(),'the playbook kept playing behind the editor');
  pass('playbook playback and sound stop on entering the editor');
  const project=await js(editor,'window.studio.currentProject()'); assert(project?.path);
  assert((await fs.readdir(project.path)).includes('film.tsx')); pass('playbook creates real independent project');
  // A recorded clip: the Studio's own stage photographs each frame of an export at the clip's own frame, on a frame's boundary too.
  assert.deepEqual(await fs.readFile(path.join(project.path,'media/clip.mp4')),await fs.readFile(assetClip),'export uses the exact clip imported through the asset picker');
  const playbook=await fs.readFile(path.join(project.path,'film.tsx'),'utf8');
  await fs.writeFile(path.join(project.path,'film.tsx'),${JSON.stringify(clipFilm)});
  await until(()=>js(editor,'document.body.innerText.includes("trimmed")'),'the clip film built');
  const runCommand = async (text, id, ...steps) => {
    requests.length = 0;
    decisions.push(...steps, 'Complete.');
    const result = await js(editor, 'window.studio.sendMessage(' + JSON.stringify(text) + ',[],[],1,[],' + JSON.stringify(id) + ')');
    assert(result.ok && !decisions.length, 'Incomplete task: ' + text + ' ' + (await textOfTools()));
    return requests[0].tools.map(t => t.function.name);
  };
  const textOfTools = () => JSON.stringify(requests.at(-1)?.messages.at(-1)).slice(0,400);
  await runCommand('Show the file', undefined, { name: 'show_workspace', args: { workspace: 'code', target: 'film.tsx', participation: true, message: 'Check the source.' } });
  await until(()=>has(editor,'[data-workspace=code][data-state=pending]'),'agent request on the code tab');
  await workspace('edit');
  await click(editor,'.approval-card .button');
  await workspace('code');
  await click(editor,'[data-workspace=edit] .wn-open');
  await button(editor,'跟随智能体');
  await runCommand('Show assets', undefined, { name: 'show_workspace', args: { workspace: 'assets' } });
  await workspace('assets');
  await click(editor,'[data-workspace=edit] .wn-open');
  assert(await has(editor,'[aria-label="跟随智能体"][aria-pressed=false]'));
  pass('agent can offer a workspace without taking focus; following yields to manual navigation');
  await click(editor,'.stage-bar .play[aria-label="播放"]:enabled');
  await until(()=>has(editor,'.stage-bar .play[aria-label="暂停"]'),'clip on the film stage');
  await click(editor,'.stage-bar .play');
  await until(()=>has(editor,'.stage-bar .play[aria-label="播放"]'),'pause before inspecting asset usage');
  await click(editor,'.wn-tools');
  await button(editor,'素材库','.wn-menu ');
  await workspace('assets');
  await click(editor,clipCard);
  await until(()=>visible('.asset-positions .quiet'),'observed clip location');
  assert(!await has(editor,'.asset-controls .asset-trash'),'used clips are protected');
  await shot(editor,'assets-location-light');
  await click(editor,'.asset-positions .quiet');
  await workspace('edit');
  pass('locate a played asset from the library in the video editor');
  await click(editor,'.side-tabs nav button:last-child');
  await until(()=>visible(posterCard),'picture to drag onto the clip');
  const requestCount = requests.length;
  await js(editor,'('+(()=>{
    const dataTransfer = new DataTransfer();
    const tile = document.querySelector('.asset-card[data-path="media/Opening.png"]').closest('li');
    const picture = document.querySelector('.picture');
    const rect = picture.getBoundingClientRect();
    const drag = type => new DragEvent(type, { dataTransfer, bubbles:true, cancelable:true, clientX:rect.left+rect.width/2, clientY:rect.top+rect.height/2 });
    tile.dispatchEvent(drag('dragstart'));
    picture.dispatchEvent(drag('dragover'));
    picture.dispatchEvent(drag('drop'));
  }).toString()+')()');
  await until(()=>visible('.asset-choice .button.primary'),'choose replacement on a playing clip');
  await shot(editor,'assets-replacement');
  await click(editor,'.asset-choice .button.primary');
  await until(()=>js(editor,'document.querySelector(".mark-tray input")?.value.includes("media/Opening.png") && document.querySelector(".mark-tray input").value.includes("media/clip.mp4")'),'asset and target in replacement draft');
  assert.equal(requests.length,requestCount,'drop cannot send automatically');
  await click(editor,'.mark-remove');
  await click(editor,'.reference-cards .icon-button');
  await click(editor,'.side-tabs nav button:first-child');
  pass('drop on a clip offers replacement, only attaching a draft and location');
  const plan = await runCommand('Plan five shots', undefined, { name: 'read_command', args: { id: 'storyboard' } });
  assert(plan.includes('read_command') && textOfTools().includes('storyboard'), 'load the storyboard instructions on demand');
  const review = await runCommand('/review', 'builtin:review', { name: 'check' }, { name: 'verify_film' });
  assert(review.includes('verify_film') && !review.includes('write_file') && !review.includes('export_film'), 'review must not edit or deliver');
  const delivery = await runCommand('/export', 'builtin:export', { name: 'verify_film' }, { name: 'export_film' });
  assert(delivery.includes('export_film') && textOfTools().includes('Exported the film'), 'agent export: ' + textOfTools());
  assert((await fs.readdir(project.path)).some(name => name.endsWith('.mp4')), 'agent output missing');
  pass('on-demand storyboard, read-only review and verified agent export');
  const exported=path.join(temp,'exported-clip.mp4');
  require('electron').dialog.showSaveDialog=async()=>({canceled:false,filePath:exported});
  await js(editor,'window.studio.exportFilm()');
  const colour=frame=>{ const [r,g,b]=execFileSync(ffmpeg,['-v','error','-i',exported,'-vf','select=eq(n\\\\,'+frame+'),format=rgb24,crop=2:2:31:31,scale=1:1','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-']);
    return r>180&&g<80?'red':g>180&&r<80?'green':Math.max(r,g,b)<40?'black':'rgb('+[r,g,b]+')'; };
  for (const [frame,expected] of [[88,'red'],[89,'green'],[119,'black'],[120,'red'],[133,'red'],[134,'green'],[299,'green']]) assert.equal(colour(frame),expected,'frame '+frame+' of the Studio export');
  await fs.writeFile(path.join(project.path,'film.tsx'),playbook);
  pass('a recorded clip in the Studio export');
  const originalHost = editorWindow(editor);
  originalHost.focus();
  await button(editor,'关闭','dialog[open] ');
  await button(editor,'键盘快捷键'); await button(editor,'打开设置');
  await until(()=>has(home,'.studio-settings .general-settings'),'editor opens global settings in Home');
  assert(win.isFocused() && !await has(editor,'.studio-settings') && (await text(home)).includes('偏好设置应用于所有 OpenMotionStudio 窗口'));
  await choice(home,'主题','深色');
  await until(async()=>await js(editor,'document.documentElement.dataset.theme')==='dark','cross-window theme');
  const normalSize = originalHost.getSize();
  originalHost.setSize(960,700);
  await until(()=>js(editor,'innerWidth<=1000'),'compact editor');
  await shot(editor,'editor-dark-compact');
  await click(editor,'.wn-tools');
  await button(editor,'素材库','.wn-menu ');
  await workspace('assets');
  await click(editor,'.asset-kinds button:first-child');
  await shot(editor,'assets-dark-compact');
  await click(editor,posterCard);
  await until(()=>visible('.asset-inspector img'),'compact asset details');
  await shot(editor,'assets-detail-dark-compact');
  assert(await js(editor,'Array.from(document.querySelectorAll(".assets-panel,.asset-main,.asset-inspector")).every(el=>el.scrollWidth<=el.clientWidth+1)'),'no horizontal clipping in compact asset details');
  await click(editor,closeAsset);
  await click(editor,'.wn-tools');
  await button(editor,'关闭素材库','.wn-menu ');
  await workspace('edit');
  await click(editor,pinnedBook);
  await bookPage('overview');
  await until(()=>has(editor,'.book-overview .play:enabled'),'compact example');
  await shot(editor,'book-compact');
  await bookPage('method');
  await shot(editor,'book-reader-compact');
  assert(await js(editor,'document.querySelector(".playbook-side").scrollWidth <= document.querySelector(".playbook-side").clientWidth'),'no clipped reader');
  await click(editor,'[data-workspace=edit] .wn-open');
  await workspace('edit');
  await click(editor,'.wn-tools');
  await button(editor,'代码','.wn-menu ');
  await workspace('code');
  await until(()=>visible('.code-text'),'visible code in compact mode');
  await shot(editor,'code-dark-compact');
  await click(editor,'.wn-tools');
  await button(editor,'关闭代码','.wn-menu ');
  await workspace('edit');
  originalHost.setSize(...normalSize);
  pass('compact dark workspace selection and close');
  await button(home,'返回原页面');
  assert.equal((await js(editor,'window.studio.currentProject()')).path,project.path);
  assert.equal(editorWindow(editor),originalHost);
  assert(await has(home,'.playbook-page'), 'leaving Settings must restore the same Home page');
  pass('editor settings preserve the project, route to Home and broadcast preferences');
  const homePrompt = await respond(()=>win.close(),0,true);
  assert.match(homePrompt.detail,/系统托盘/);
  await until(()=>!win.isVisible(),'Home hidden');
  checkWindows(1);
  assert(originalHost.isVisible(), 'closing Home hid an editor');
  assert.equal(trayMenu.items[0].label, '打开首页');
  trayMenu.items[0].click();
  await until(()=>win.isVisible() && win.isFocused(),'tray restored the original Home');
  assert(await has(home,'.playbook-page'));
  await release(editor);
  checkWindows(0);
  pass('closing Home leaves the editor intact; tray restores Home; closing idle editor releases its view');
  // The home view is retained: no reload or synthetic focus event should be necessary.
  await button(home,'首页','.home-nav ');
  assert((await text(home)).includes('继续创作'), 'returned home has stale library: '+await text(home));
  const firstOpened=(await js(home,'window.studio.projectLibrary()'))[0].lastOpened;
  await button(home,'我的作品','.home-nav ');
  await until(()=>has(home,'.page-tools > .tool-toggle:last-child[aria-pressed="true"]'),'projects grouped by default');
  assert.equal(await js(home,'document.querySelectorAll(".home-projects.grid .project-more > button").length'),1,'a single project menu, no duplicate open shortcut');
  assert(await has(home,'.project-more > button[aria-expanded]'));
  await js(home,'Promise.all([window.studio.openRecent('+JSON.stringify(project.path)+'),window.studio.openTask('+JSON.stringify(project.path)+')])');
  const reopened=await editorFor(project.path);
  await until(()=>has(reopened,pinnedBook),'playbook pinned again after reopening the project');
  checkWindows(1);
  assert.notEqual(reopened,editor, 'retired editor must be released and rebuilt from disk');
  const reopenedHost=editorWindow(reopened);
  assert(await has(home,'.page-tools > .tool-toggle:last-child[aria-pressed="true"]'), 'opening a project changed the current page');
  await button(home,'按制作手册分组');
  assert(await has(home,'.page-tools .tool-toggle[aria-pressed="false"]'),'ungroup projects');
  await input(home,'input[type="search"]','no-match'); assert((await text(home)).includes('没有找到匹配的作品'));
  await input(home,'input[type="search"]','');
  const query=await js(home,'document.querySelector(".project-caption strong").innerText.slice(0,2)');
  assert(query);
  await input(home,'input[type="search"]',query);
  reopenedHost.minimize();
  await click(home,'.project-open');
  await until(()=>!reopenedHost.isMinimized() && reopenedHost.isFocused(), 'card restores minimized editor');
  checkWindows(1);
  assert.equal(editorWindow(reopened),reopenedHost);
  assert.equal(await js(home,'document.querySelector("input[type=search]").value'),query,'card navigation lost search');
  assert(await has(home,'.page-tools .tool-toggle[aria-pressed="false"]'),'card navigation changed grouping');
  assert((await js(home,'window.studio.projectLibrary()'))[0].lastOpened>firstOpened, 'reopening must update last opened');
  await js(home,'window.studio.createProject()');
  const other=await until(()=>editors().find(w=>w!==reopened && editorWindow(w)),'second window');
  await until(()=>has(other,'.composer textarea'),'second editor ready');
  await click(other,'.wn-tools');
  await until(()=>js(other,'document.querySelector(".wn-menu")?.innerText.includes("制作手册")'),'unlinked playbook available in Tools');
  assert(!await has(other,'[data-workspace=playbook]'),'a new film has no playbook tab by default');
  await button(other,'制作手册','.wn-menu ');
  await until(()=>has(other,'.book-start button'),'offer to draft a playbook from this film');
  await shot(other,'playbook-unlinked');
  await click(other,'.wn-tools');
  await button(other,'关闭制作手册','.wn-menu ');
  await until(async()=>!await has(other,'[data-workspace=playbook]'),'unlinked workspace can be closed');
  checkWindows(2);
  assert.notEqual((await js(other,'window.studio.currentProject()')).path,project.path);
  assert(editorWindow(other).isFocused());
  await click(home,'.project-open');
  await until(()=>reopenedHost.isFocused(),'return to the original editor');
  checkWindows(2);
  const otherPath = (await js(other,'window.studio.currentProject()')).path;
  const picker = dialog.showOpenDialog;
  dialog.showOpenDialog = async () => ({canceled:false,filePaths:[path.join(otherPath,'film.tsx')]});
  try { await js(reopened,'window.studio.openProject()'); } finally { dialog.showOpenDialog = picker; }
  assert(editorWindow(other).isFocused(), 'importing an open project did not focus its window');
  checkWindows(2);
  await js(home,'window.studio.libraryAction('+JSON.stringify(otherPath)+',"rename","Renamed film")');
  await until(()=>other.isDestroyed(),'original view released on rename');
  const renamedPath = path.join(path.dirname(otherPath),'Renamed film');
  const renamed=await editorFor(renamedPath);
  checkWindows(2);
  assert(!await taskFor(otherPath) && await taskFor(renamedPath), 'rename left stale entries');
  await js(renamed,'window.studio.libraryAction('+JSON.stringify(renamedPath)+',"duplicate")');
  const copy=await until(()=>editors().find(w=>w!==reopened && w!==renamed && editorWindow(w)),'independent duplicate');
  await until(()=>has(copy,'.composer textarea'),'duplicate ready');
  checkWindows(3);
  assert.notEqual((await js(copy,'window.studio.currentProject()')).path,renamedPath);
  assert(editorWindow(copy).isFocused(), 'copy must open its own editor');
  const readyFilm = await until(()=>js(copy,'window.studio.lastBuild().then(b=>b?.ok && b)'), 'new project preview ready');
  const verifiedTurn = () => {
    copy.send('film:built', { ...readyFilm, verification: 'verified' });
    copy.send('agent:event', { type: 'end' });
  };
  verifiedTurn();
  await until(()=>has(copy,'.book-offer'), 'suggest a draft after final verification');
  await shot(copy,'playbook-offer');
  await button(copy,'暂不','.book-offer ');
  await until(async()=>!await has(copy,'.book-offer'),'decline the draft');
  verifiedTurn();
  await js(copy,'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  assert(!await has(copy,'.book-offer'),'do not ask twice');
  pass('linked playbook pinned and readable; unlinked playbook optional in Tools; one draft offer');
  await release(copy);
  await release(renamed);
  checkWindows(1);
  assert.equal(editorWindow(reopened),reopenedHost);
  await release(reopened);
  checkWindows(0);
  pass('concurrent open, minimized restore, independent editors, retained search and grouping, last-opened ordering');
  await button(home,'首页','.home-nav ');
  const projectsBefore = await fs.readdir(path.join(temp,'projects'));
  const invalid = path.join(temp,'invalid.mp4');
  await fs.writeFile(invalid, 'not a movie');
  assert.equal(await js(home,'window.studio.createProject("Invalid attachment",undefined,'+JSON.stringify([exported,invalid])+').then(()=>false,()=>true)'),true);
  assert.deepEqual(await fs.readdir(path.join(temp,'projects')),projectsBefore,'a rejected attachment must not create an empty project');
  const originalPicker = dialog.showOpenDialog;
  let extensions;
  dialog.showOpenDialog = async (_,options) => { extensions = options.filters[0].extensions; return {canceled:false,filePaths:[exported]}; };
  try { await click(home,'.home-prompt-bar .icon-button'); } finally { dialog.showOpenDialog = originalPicker; }
  assert(['mp4','png','mp3','woff2'].every(ext=>extensions.includes(ext)), 'Home must accept all reference kinds');
  const screenshot = (await home.capturePage({x:0,y:0,width:32,height:32},{stayHidden:true})).toPNG();
  await js(home,'('+((png)=>{
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(png)],'image.png',{type:'image/png'}));
    document.querySelector('.home-prompt textarea').dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  }).toString()+')('+JSON.stringify([...screenshot])+')');
  await until(()=>js(home,'document.querySelectorAll(".home-file").length===2'),'video and pasted screenshot in Home');
  const firstTurn = Promise.withResolvers();
  const beforeBrief = requests.length;
  decisions.push(firstTurn.promise);
  const brief='Reading app launch teaser: calm, warm, 15 seconds';
  await input(home,'.home-prompt textarea',brief);
  const known=new Set(webContents.getAllWebContents().map(w=>w.id));
  await click(home,'.home-prompt button[type="submit"]');
  const briefed=await until(()=>webContents.getAllWebContents().find(w=>!known.has(w.id)&&w.getURL()===home.getURL()),'briefed editor');
  const briefedProject=await until(()=>js(briefed,'window.studio.currentProject()'),'briefed project');
  assert.match(briefedProject.name, /^OMS-\d{8}-\d{2,}$/);
  assert.equal(briefedProject.provisionalTitle,queueProject);
  assert(await has(briefed, '.project-switcher .untitled-badge'));
  await until(async()=>(await text(briefed)).includes(brief),'brief in the assistant');
  assert.equal(await js(briefed,'window.studio.takeBrief()'),null,'a brief is taken once');
  const attached = (await js(briefed,'window.studio.references()')).references;
  assert.deepEqual(attached.map(r=>r.kind),['clip','image']);
  assert.deepEqual(await fs.readFile(path.join(briefedProject.path,'.oms','references',attached[1].file)),screenshot);
  assert(!(await js(briefed,'window.studio.projectAssets()')).some(asset=>asset.path.endsWith('clip.mp4')||asset.path.endsWith('.png')), 'Home inputs must not go to media');
  await until(()=>!decisions.length,'first request with references');
  const firstMessages = JSON.stringify(requests.at(-1).messages);
  assert(attached.every(r=>firstMessages.includes(r.id)), 'Both references must reach the assistant on the first turn');
  pass('Home validates before creation and hands video and screenshot references to the first message');
  // Keep a model request in flight until the real editor has been closed and reopened. A second request is a bug.
  const running = editorWindow(briefed);
  const status = () => taskFor(briefedProject.path);
  const followUps = ['Use a wider opening shot.', 'Finish with the reading app logo.'];
  await compose(briefed,followUps[0],true);
  await compose(briefed,followUps[1]);
  await until(()=>js(briefed,'document.querySelectorAll("[data-queue-item]").length === 2'),'two visible queue items');
  assert.deepEqual(await waitingTexts(briefed),followUps);
  assert.equal(requests.length,beforeBrief+1,'queue started another request in parallel');
  pass('Enter and Send both queue separate follow-ups during a built-in turn');
  const cancelled = await respond(()=>running.close(),0);
  assert.equal(cancelled.message,'作品将在后台继续运行');
  assert.match(cancelled.detail,/我的作品/);
  assert.equal(cancelled.buttons[1],'关闭窗口');
  assert.equal(editorWindow(briefed),running);
  assert.equal((await status()).status,'running');
  await respond(()=>running.close(),1,true);
  await until(async()=>running.isDestroyed() && (await status())?.background && await js(briefed,'!document.body.inert'),'editor hidden and unlocked during work');
  assert(!briefed.isDestroyed(),'working renderer retired early');
  const quitting = await respond(()=>trayMenu.items.at(-1).click(),0);
  assert.equal(quitting.buttons[1],'停止任务并退出');
  assert.match(quitting.detail,/正在运行的任务：1/);
  assert.equal((await status()).status,'running');
  await click(home,'.open-projects-list button:has(.running)');
  await until(()=>editorWindow(briefed)?.isFocused(),'sidebar reattaches the same running view');
  checkWindows(1);
  assert.equal(requests.length,beforeBrief+1,'background work started twice');
  assert.equal(await js(briefed,'window.studio.takeBrief()'),null,'reopening repeated the brief');
  pass('running close, cancellation, quit protection and sidebar restore without duplicate work');

  firstTurn.resolve({name:'ask_person',args:{question:'Which look?',options:['Calm','Bold']}});
  await until(async()=> (await status())?.status==='waiting' && await has(briefed,'.question-options'),'waiting for user input');
  const asking = editorWindow(briefed);
  const waiting = await respond(()=>asking.close(),1);
  assert.deepEqual(waiting.buttons,['返回处理','关闭窗口']);
  assert.match(waiting.detail,/继续等待/);
  await until(async()=>asking.isDestroyed() && (await status())?.background,'question retained');
  assert.equal((await status()).status,'waiting');
  const pendingMenu = await until(()=>trayMenu.items.find(item=>item.label.endsWith('等待您的回答')),'pending project in tray');
  pendingMenu.click();
  await until(()=>editorWindow(briefed)?.isFocused(),'tray restores the pending editor');
  assert.equal(requests.length,beforeBrief+1,'reopening or a queued follow-up answered a question');
  assert.deepEqual(await waitingTexts(briefed),followUps);
  assert((await text(briefed)).includes('Which look?'));
  pass('queued messages wait for an explicit answer even after reopening from the tray');

  const secondTurn = Promise.withResolvers();
  decisions.push(secondTurn.promise);
  await click(briefed,'.question-options button:nth-child(2):enabled');
  await until(()=>!decisions.length,'answer submitted');
  assert(JSON.stringify(requests.at(-1).messages.at(-1)).includes('Bold'));
  const lastHost = editorWindow(briefed);
  lastHost.close();
  await until(()=>lastHost.isDestroyed(),'remembered background preference');
  win.close();
  await until(()=>!win.isVisible(),'all windows closed');
  const notificationCount = notifications.length;
  const wide = Promise.withResolvers(), logo = Promise.withResolvers();
  decisions.push(wide.promise,logo.promise);
  secondTurn.resolve('Received both references.');
  await until(()=>decisions.length===1,'first queued message in the background');
  assert(lastInput().includes(followUps[0]) && !lastInput().includes(followUps[1]),'queue reordered or merged inputs');
  assert((await status())?.background && !editorWindow(briefed) && !win.isVisible());
  wide.resolve('Opening widened.');
  await until(()=>!decisions.length,'second queued message in the background');
  assert(lastInput().includes(followUps[1]));
  assert(JSON.stringify(requests.at(-1).messages).includes('Opening widened.'),'successive messages must share conversation history');
  assert.equal(notifications.length,notificationCount,'intermediate completion notified before the queue drained');
  logo.resolve('Closing logo added.');
  await until(async()=>briefed.isDestroyed() && (await status())?.status==='done','release after background completion');
  const notice = await until(()=>notifications[notificationCount],'completion notification');
  assert.match(notice.body,/任务已完成/);
  assert.equal(notifications.length,notificationCount+1,'duplicate notification');
  assert(!win.isVisible() && !editors().length,'work stole focus on completion');
  trayMenu.items[0].click();
  await until(()=>has(home,'.open-projects-list .done'),'unread result in Home');
  notice.emit('click');
  const restored=await editorFor(briefedProject.path);
  checkWindows(1);
  await until(async()=>(await text(restored)).includes('Closing logo added.'),'completed answer restored from disk');
  assert((await text(restored)).includes('Received both references.'));
  assert.deepEqual(await waitingTexts(restored),[]);
  assert.equal(requests.length,beforeBrief+4,'notification click restarted work');
  pass('all windows closed, ordered background queue, one unread result and notification restore');

  decisions.push({waitForStop:true});
  await compose(restored,'Wait for a manual stop.');
  await until(()=>!decisions.length,'request to stop in flight');
  await compose(restored,afterStop);
  await until(async()=> (await waitingTexts(restored))[0]===afterStop,'follow-up before stopping');
  await click(restored,'.composer .stop:enabled');
  await until(async()=> (await status())?.status==='stopped' && (await queue(restored)).paused && !await has(restored,'.composer .stop'),'manual stop pauses the queue');
  assert.deepEqual(await waitingTexts(restored),[afterStop]);
  assert.equal(await js(restored,'document.querySelector(".composer textarea").value'),'','stopping must not turn a sent message back into a draft');
  await release(restored);
  await until(async()=>!await has(home,'.open-projects-list'),'viewed result removed');
  assert.equal(requests.length,beforeBrief+5,'manual stop sent the pending message');
  pass('stopping leaves the queue paused, persisted and safe to close');
  // The assistant picked under the prompt is the new project's own from its first message.
  const pickedKnown=new Set(webContents.getAllWebContents().map(w=>w.id));
  await js(home,'window.studio.createProject("A film for Claude Code", "claude")');
  const picked=await until(()=>webContents.getAllWebContents().find(w=>!pickedKnown.has(w.id)&&w.getURL()===home.getURL()),'picked editor');
  const pickedProject=await until(()=>js(picked,'window.studio.currentProject()'),'picked project');
  assert.equal(JSON.parse(await fs.readFile(path.join(pickedProject.path,'.oms','agent.json'),'utf8')).kind,'claude');
  // This isolated profile has no Claude executable, so the unsent brief must survive a close attempt.
  await until(()=>has(picked,'.composer[data-update-draft="true"]'),'pending draft');
  const draftWarning = await respond(()=>editorWindow(picked).close(),0);
  assert.equal(draftWarning.message,'此窗口中有尚未保存的内容。');
  assert.equal(await js(picked,'document.querySelector(".composer textarea").value'),'A film for Claude Code');
  await input(picked,'.composer textarea','');
  await until(()=>has(picked,'.composer[data-update-draft="false"]'),'draft cleared');
  await release(picked);
  assert.match(await js(home,'window.studio.createProject("Another", "someone").then(()=>"made",e=>String(e))'),/Choose an agent/);
  pass('home prompt carries the assistant picked into the new project');
  await button(home,'通用','.home-nav ');
  await js(home, "window.studio.saveMcpServer({name:'Example', url:'https://icons.example/mcp', enabled:true, headers:[]})");
  const settingsPages = ['通用','创作助手','配音服务','MCP 工具','技能'];
  for(const [index,label] of settingsPages.entries()) {
    await button(home,label,'.home-nav ');
    assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'),label+' overflow');
    if (label === 'MCP 工具') {
      await until(() => js(home, "(() => { const img = document.querySelector('[data-mcp=example] .avatar img'); return img?.naturalWidth > 0 && img.src.startsWith('data:image/') && getComputedStyle(img).filter === 'none'; })()"), 'existing MCP icon with original colors');
      await until(() => js(home, "getComputedStyle(document.querySelector('[data-mcp=example] .avatar img')).padding === '2px'"), 'inset transparent cutout');
      const tile = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect rx="5" width="28" height="28"/></svg>';
      home.send('mcp:icon', { endpoint: 'https://icons.example/mcp', url: 'data:image/svg+xml;base64,' + Buffer.from(tile).toString('base64') });
      await until(() => js(home, "(() => { const img = document.querySelector('[data-mcp=example] .avatar img'); return img?.naturalWidth > 0 && img.width === 28 && img.height === 28 && getComputedStyle(img).padding === '0px' && getComputedStyle(img.parentElement).backgroundColor === 'rgba(0, 0, 0, 0)'; })()"), 'full-size MCP tile');
      pass('custom MCP icons retain their colors and fill the avatar without a second background');
    }
    await shot(home,'settings-'+index);
    // The assistants are a list; a coding agent opened is its own page, which fits as well.
    if(label==='创作助手') {
      await until(()=>has(home,'.settings-services [data-agent]'),'agents listed');
      await click(home,'.settings-services [data-agent]');
      await until(async()=>/重新检查|立即检查/.test(await text(home)),'agent settings loaded');
      assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'),'agent page overflow');
      await shot(home,'settings-agent');
    }
  }
  await button(home,'帮助','.home-nav ');
  assert((await text(home)).includes('打开日志文件夹'));
  assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'),'Help overflow');
  await shot(home,'help');
  // Assistants is a list: the service saved in onboarding opens on its own page.
  await button(home,'创作助手','.home-nav ');
  await click(home,'.settings-services [data-provider]');
  await input(home,'.provider-form input[type="text"]','Unsaved name');
  await button(home,'通用','.home-nav ');
  assert((await text(home)).includes('有尚未保存的修改。'));
  assert(await js(home,'!!document.querySelector("dialog:modal")'),'unsaved changes must block background interaction');
  await shot(home,'unsaved-settings');
  await button(home,'继续编辑');
  assert.equal(await js(home,'document.querySelector(".provider-form input[type=text]").value'),'Unsaved name');
  await button(home,'通用','.home-nav ');
  await button(home,'放弃修改');
  assert((await text(home)).includes('分享匿名使用统计'));
  await button(home,'创作助手','.home-nav ');
  await click(home,'.settings-services [data-provider]');
  assert.equal(await js(home,'document.querySelector(".provider-form input[type=text]").value'),'DeepSeek');
  pass('discard navigation restores saved form');
  // A save says so in a toast (toast.tsx): over the window's top centre, not in the page, and gone by itself.
  await click(home,'.provider-form [data-action="save"]');
  await until(()=>has(home,'.toast[role="status"]'),'saved toast');
  assert(await has(home,'.settings-services [data-provider]'), 'Save must return to the assistant list without a second click');
  const toast = await js(home,'(()=>{const r=document.querySelector(".toast").getBoundingClientRect();return {text:document.querySelector(".toast").innerText,centre:r.left+r.width/2,top:r.top,width:innerWidth,position:getComputedStyle(document.querySelector(".toast")).position}})()');
  assert(toast.text.includes('设置已保存'),'the toast says what was saved: '+toast.text);
  assert.equal(toast.position,'fixed');
  assert(Math.abs(toast.centre-toast.width/2)<2 && toast.top<60,'the toast is not over the top centre: '+JSON.stringify(toast));
  await shot(home,'saved-toast');
  await until(async()=>!(await has(home,'.toast')),'the saved toast leaving by itself');
  pass('a save says so in a toast over the top centre, which leaves by itself');
  // Add an assistant (ADR 0067): the coding agents not added yet, then the makers as tiles, each with its mark
  // (plugins/ICONS.md). Model services are the Studio's own catalogue, not plugins: nothing of theirs is installed.
  await button(home,'创作助手','.home-nav ');
  await click(home,'[data-action="add-assistant"]');
  await until(()=>has(home,'.add-plugins .presets .preset-mark.marked'),'preset marks');
  await until(()=>has(home,'.add-plugins [data-plugin="agent/dsh"] [data-action="add"]'),'DeepSeek Harness offered');
  assert.equal(await js(home,'getComputedStyle(document.querySelector('+JSON.stringify('.add-plugins [data-plugin="agent/dsh"] .marked > img')+')).filter'), 'brightness(0) invert(1)', 'The Harness whale must remain white even with a white source icon');
  await shot(home,'add-assistant');
  // An agent added by the install mechanism (ADR 0029), into userData, opens on its own page, which can remove it.
  await until(()=>has(home,'.add-plugins [data-plugin="agent/kimi"] [data-action="add"]'),'Kimi Code offered');
  await click(home,'.add-plugins [data-plugin="agent/kimi"] [data-action="add"]');
  await until(async()=>!(await has(home,'.add-plugins')) && await has(home,'[data-action="remove-plugin"]'),'Kimi Code added');
  assert((await js(home,'window.studio.agents()')).harnesses.some(h=>h.kind==='kimi'),'an added agent is not offered');
  // A voice service taken out of the Studio on its own page comes back only through Add a voice service.
  await button(home,'配音服务','.home-nav ');
  await until(()=>has(home,'.provider-row .avatar.marked'),'voice marks');
  await shot(home,'voices');
  await click(home,'.settings-services [data-voice="azure"]');
  await until(()=>has(home,'[data-action="remove-plugin"]'),'Azure page');
  await click(home,'[data-action="remove-plugin"]');
  await until(async()=>!(await has(home,'[data-voice="azure"]')) && await has(home,'[data-action="add-voice"]'),'Azure removed');
  assert(!(await js(home,'window.studio.voicePlugins()')).some(p=>p.id==='azure'),'a removed voice is still spoken through');
  await click(home,'[data-action="add-voice"]');
  await until(()=>has(home,'.add-plugins [data-plugin="voice/azure"] [data-action="add"]'),'a removed voice offered again');
  await click(home,'dialog:modal [data-action="close-dialog"]');
  await button(home,'技能','.home-nav ');
  await until(()=>has(home,'.skill-empty'),'an empty skills library');
  assert(!(await has(home,'[data-skill-id]')),'No commands should be preinstalled');
  assert(!(await js(home,'window.studio.skillCommands()')).some(c=>['video-breakdown','video-recreate','motion-extract'].includes(c.id)), 'Optional skills must not appear before installation');
  assert.equal(await js(home,'document.querySelectorAll(".skill-browser [role=tab]").length'),2);
  await button(home,'帮助','.home-nav ');
  await until(()=>has(home,'[data-builtin="Film"]'),'built-in command groups');
  assert(await js(home,'document.querySelectorAll("[data-builtin]").length===7 && !document.querySelector(".skill-browser [data-action=install-skill]") && document.documentElement.scrollWidth<=innerWidth'),'Built-in command grid at minimum width');
  await shot(home,'built-in-commands');
  await click(home,'[data-builtin="Voice"] .skill-open');
  await until(()=>has(home,'dialog:modal .builtin-action'),'local voice examples');
  assert((await text(home)).includes('/voice-generate'),'Voice command missing');
  await click(home,'dialog:modal .icon-button');
  await fs.access(path.join(temp,'user-data','plugins','agent','kimi','oms.json'));
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(temp,'user-data','plugins','removed.json'),'utf8')),['voice/azure']);
  pass('Settings adds an agent and removes a voice into userData');
  pass('all settings pages at minimum window size');
  win.setSize(1440,900); await button(home,'首页','.home-nav ');
  assert(await js(home,'!!document.querySelector(".home-projects.recent .home-project") && !document.querySelector(".project-group")'),'library layout leaked into home');
  // Home fits in one screen: the hero, the composer and one row of the latest films.
  await until(()=>js(home,'!document.querySelector(".home-start[aria-busy=true]") && document.getAnimations().every(a=>a.effect.getTiming().iterations===Infinity || a.playState!=="running")'),'Home library and entry transitions settled');
  const layout = await js(home,'('+(()=>{
    const content=document.querySelector('.home-content');
    const rows=[...document.querySelectorAll('.home-projects.recent .home-project')].filter(e=>e.offsetParent).map(e=>e.offsetTop);
    return { width:innerWidth, height:innerHeight, full:content.scrollHeight, visible:content.clientHeight, rows };
  }).toString()+')()');
  assert(layout.full<=layout.visible+1 && new Set(layout.rows).size===1,'home needs no scrolling: '+JSON.stringify(layout));
  await shot(home,'home');
  console.log('Artifacts: '+temp); app.exit(0);
})().catch(error=>{console.error(error);console.error('Artifacts: '+temp);app.exit(1);});
`);
// Keep the run isolated from personal playbooks and skills, including downloaded commands.
const env = { ...process.env, OMS_MODELS_API: 'https://openmotion.studio/api/models',
  OMS_SKILLS_DIR: join(temp, 'skills'), OMS_COMMANDS_DIR: join(temp, 'commands'),
  OMS_PLAYBOOKS_DIR: join(temp, 'playbooks'), OMS_PLAYBOOKS_INDEX: 'http://localhost:8787/playbooks/index.json' };
delete env.ELECTRON_RUN_AS_NODE;
async function run(args = []) {
  return new Promise(resolve => {
    const child = spawn(electron, [join(temp, 'runner.cjs'), ...args], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 150000);
    child.on('error', error => { clearTimeout(timeout); console.error(error); resolve(1); });
    child.on('exit', code => { clearTimeout(timeout); resolve(code ?? 1); });
  });
}
process.exitCode = await run();
if (!process.exitCode) process.exitCode = await run(['--verify-relaunch']);

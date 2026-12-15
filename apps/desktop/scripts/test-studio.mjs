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
async function until(fn, label) { for (let i=0;i<160;i++) { const value = await fn(); if(value) return value; await sleep(100); } throw Error('Timed out: '+label); }
const js = (wc, source) => wc.executeJavaScript(source, true);
const has = (wc, selector) => js(wc, '!!document.querySelector('+JSON.stringify(selector)+')');
const click = async (wc, selector) => { await js(wc, 'document.querySelector('+JSON.stringify(selector)+')?.click()'); await sleep(120); };
const text = wc => js(wc, 'document.body.innerText');
// The first run's headline sets its second phrase on a line of its own, so it is read as one line of text.
const firstRun = wc => js(wc, '('+(()=>document.querySelector('.onboarding h1')?.textContent.replace(/\\s+/g,' ').trim() ?? null).toString()+')()');
async function button(wc, label, scope='') {
  const found = await js(wc, '('+((label,scope)=>{ const buttons=[...document.querySelectorAll(scope+'button')]; const el=buttons.find(b=>b.textContent.trim()===label||b.getAttribute('aria-label')===label); if(!el) return false; el.click();return true; }).toString()+')('+JSON.stringify(label)+','+JSON.stringify(scope)+')');
  assert(found, 'Missing button: '+label); await sleep(150);
}
async function input(wc, selector, value) {
  await js(wc, '('+((selector,value)=>{ const el=document.querySelector(selector);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true})); }).toString()+')('+JSON.stringify(selector)+','+JSON.stringify(value)+')'); await sleep(100);
}
async function choice(wc, label, option) { await click(wc,'[role="combobox"][aria-label="'+label+'"]'); await js(wc, '('+(option=>[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent===option)?.click()).toString()+')('+JSON.stringify(option)+')'); await sleep(150); }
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
  if(process.argv.includes('--verify-relaunch')) {
    assert.equal(await firstRun(home),null,'onboarding repeated after restart');
    assert((await text(home)).includes('继续创作'),'library missing after restart');
    assert.equal(await js(home,'document.documentElement.dataset.theme'),'dark');
    assert((await js(home,'window.studio.providers()')).providers.some(p=>p.offering==='deepseek'));
    pass('restart preserves completed onboarding, library, preferences and providers');
    assert((await js(home,'window.studio.agents()')).harnesses.some(h=>h.kind==='kimi'),'an installed agent was not kept');
    assert(!(await js(home,'window.studio.voicePlugins()')).some(p=>p.id==='azure'),'an uninstalled voice came back');
    pass('restart keeps the plugins installed and uninstalled'); app.exit(0); return;
  }
  assert.equal((await firstRun(home)).replace(/ /g,''),'准备好，开始第一个视频。');
  assert((await text(home)).includes('界面偏好')); pass('first-run onboarding');
  await choice(home,'语言','English'); assert.equal(await firstRun(home),'Make room for your first film.');
  await choice(home,'Language','简体中文');
  await choice(home,'主题','深色'); assert.equal(await js(home,'document.documentElement.dataset.theme'),'dark');
  await choice(home,'主题','浅色'); pass('live language and theme');
  win.setSize(960,600); await sleep(200); await shot(home,'onboarding-small');
  assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'), 'onboarding overflow');
  assert(await js(home,'document.querySelector(".setup-actions").getBoundingClientRect().bottom <= innerHeight'), 'onboarding primary action is below fold');
  await button(home,'继续'); assert((await text(home)).includes('视频保存在哪里'));
  await button(home,'继续'); assert((await text(home)).includes('选择创作方式'));
  await button(home,'模型服务','.setup-options ');
  await click(home,'.presets [data-maker="ollama"]');
  await button(home,'返回原页面');
  assert((await text(home)).includes('选择创作方式') && !await js(home,'!!document.querySelector("dialog:modal")'),'browsing a service must not require saving');
  // A service from the catalogue (ADR 0031): a key, its default model, nothing else asked; saving calls nothing.
  await button(home,'模型服务','.setup-options ');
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
  await click(home,'button.home-playbook');
  assert.equal((await fs.readdir(path.join(temp,'projects'))).length,0,'preview created project');
  // Its example builds into the player, above what the playbook is and its action.
  await until(()=>has(home,'.playbook-page .play:not(:disabled)'),'playbook example loads');
  await shot(home,'playbook-small');
  assert(await has(home,'.playbook-page-actions button:not(:disabled)'), 'playbook has no action to use it');
  pass('playbook preview does not create project');
  await button(home,'使用此制作手册');
  const editor=await until(()=>webContents.getAllWebContents().find(w=>w.id!==home.id&&w.getURL()===home.getURL()),'editor');
  await until(()=>js(editor,'!!document.querySelector('+JSON.stringify('[aria-label="键盘快捷键"]')+')'),'editor loaded');
  const project=await js(editor,'window.studio.currentProject()'); assert(project?.path);
  assert((await fs.readdir(project.path)).includes('film.tsx')); pass('playbook creates real independent project');
  // A recorded clip: the Studio's own stage photographs each frame of an export at the clip's own frame, on a frame's boundary too.
  const { execFileSync } = require('node:child_process');
  const ffmpeg = ${JSON.stringify(ffmpeg)};
  await fs.mkdir(path.join(project.path,'media'),{recursive:true});
  execFileSync(ffmpeg,['-v','error','-filter_complex','color=red:s=64x64:r=30:d=3,trim=end_frame=89[a];color=lime:s=64x64:r=30:d=2,trim=end_frame=31[b];[a][b]concat=n=2:v=1[v]','-map','[v]','-c:v','libx264','-pix_fmt','yuv420p',path.join(project.path,'media/clip.mp4')]);
  const playbook=await fs.readFile(path.join(project.path,'film.tsx'),'utf8');
  await fs.writeFile(path.join(project.path,'film.tsx'),${JSON.stringify(clipFilm)});
  await until(()=>js(editor,'document.body.innerText.includes("trimmed")'),'the clip film built');
  const exported=path.join(temp,'clip.mp4');
  require('electron').dialog.showSaveDialog=async()=>({canceled:false,filePath:exported});
  await js(editor,'window.studio.exportFilm()');
  const colour=frame=>{ const [r,g,b]=execFileSync(ffmpeg,['-v','error','-i',exported,'-vf','select=eq(n\\\\,'+frame+'),format=rgb24,crop=2:2:31:31,scale=1:1','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-']);
    return r>180&&g<80?'red':g>180&&r<80?'green':Math.max(r,g,b)<40?'black':'rgb('+[r,g,b]+')'; };
  for (const [frame,expected] of [[88,'red'],[89,'green'],[119,'black'],[120,'red'],[133,'red'],[134,'green'],[299,'green']]) assert.equal(colour(frame),expected,'frame '+frame+' of the Studio export');
  await fs.writeFile(path.join(project.path,'film.tsx'),playbook);
  pass('a recorded clip in the Studio export');
  await button(editor,'键盘快捷键'); await button(editor,'打开设置');
  assert((await text(editor)).includes('偏好设置应用于所有 OpenMotionStudio 窗口'));
  await choice(editor,'主题','深色');
  await until(async()=>await js(home,'document.documentElement.dataset.theme')==='dark','cross-window theme');
  await button(editor,'返回原页面');
  assert.equal((await js(editor,'window.studio.currentProject()')).path,project.path); pass('editor settings preserves project and broadcasts preferences');
  await js(editor,'window.studio.closeProject()'); await sleep(400);
  // The home view is retained: no reload or synthetic focus event should be necessary.
  await button(home,'首页','.home-nav ');
  assert((await text(home)).includes('继续创作'), 'returned home has stale library: '+await text(home));
  const firstOpened=(await js(home,'window.studio.projectLibrary()'))[0].lastOpened;
  await button(home,'我的项目','.home-nav ');
  await button(home,'列表视图');
  await input(home,'input[type="search"]','no-match'); assert((await text(home)).includes('没有找到匹配的项目'));
  await input(home,'input[type="search"]','');
  await click(home,'.project-open'); await sleep(250);
  assert((await js(home,'window.studio.projectLibrary()'))[0].lastOpened>firstOpened, 'reopening must update last opened');
  await js(editor,'window.studio.closeProject()'); await sleep(250);
  pass('home refresh, library search/list and last-opened ordering');
  await button(home,'首页','.home-nav ');
  const brief='Reading app launch teaser: calm, warm, 15 seconds';
  await js(home,'('+((value)=>{ const el=document.querySelector('.home-prompt textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true})); }).toString()+')('+JSON.stringify(brief)+')'); await sleep(100);
  const known=new Set(webContents.getAllWebContents().map(w=>w.id));
  await click(home,'.home-prompt button[type="submit"]');
  const briefed=await until(()=>webContents.getAllWebContents().find(w=>!known.has(w.id)&&w.getURL()===home.getURL()),'briefed editor');
  const briefedProject=await until(()=>js(briefed,'window.studio.currentProject()'),'briefed project');
  assert.equal(briefedProject.name,'Reading app launch teaser calm, warm');
  await until(async()=>(await text(briefed)).includes(brief),'brief in the assistant');
  assert.equal(await js(briefed,'window.studio.takeBrief()'),null,'a brief is taken once');
  await js(briefed,'window.studio.closeProject()'); await sleep(250);
  pass('home prompt creates a named project and hands its brief to the assistant once');
  // The assistant picked under the prompt is the new project's own from its first message.
  const pickedKnown=new Set(webContents.getAllWebContents().map(w=>w.id));
  await js(home,'window.studio.createProject("A film for Claude Code", "claude")');
  const picked=await until(()=>webContents.getAllWebContents().find(w=>!pickedKnown.has(w.id)&&w.getURL()===home.getURL()),'picked editor');
  const pickedProject=await until(()=>js(picked,'window.studio.currentProject()'),'picked project');
  assert.equal(JSON.parse(await fs.readFile(path.join(pickedProject.path,'.oms','agent.json'),'utf8')).kind,'claude');
  await js(picked,'window.studio.closeProject()'); await sleep(250);
  assert.match(await js(home,'window.studio.createProject("Another", "someone").then(()=>"made",e=>String(e))'),/Choose an agent/);
  pass('home prompt carries the assistant picked into the new project');
  await button(home,'通用','.home-nav ');
  const settingsPages = ['通用','本地 Agent','模型服务','语音服务'];
  for(const [index,label] of settingsPages.entries()) {
    await button(home,label,'.home-nav ');
    assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'),label+' overflow');
    await shot(home,'settings-'+index);
    // The local agents are a list; one opened is its own page, which fits as well.
    if(label==='本地 Agent') {
      await until(()=>has(home,'.settings-services .provider-row'),'agents listed');
      await click(home,'.settings-services .provider-row');
      await until(async()=>(await text(home)).includes('重新检查'),'agent settings loaded');
      assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'),'agent page overflow');
      await shot(home,'settings-agent');
    }
  }
  await button(home,'帮助','.home-nav ');
  assert((await text(home)).includes('打开日志文件夹'));
  assert(await js(home,'document.documentElement.scrollWidth <= innerWidth'),'Help overflow');
  await shot(home,'help');
  // Model Providers is a list: the service saved in onboarding opens on its own page.
  await button(home,'模型服务','.home-nav ');
  await click(home,'.settings-services .provider-row');
  await input(home,'.provider-form input[type="text"]','Unsaved name');
  await button(home,'通用','.home-nav ');
  assert((await text(home)).includes('有尚未保存的修改。'));
  assert(await js(home,'!!document.querySelector("dialog:modal")'),'unsaved changes must block background interaction');
  await shot(home,'unsaved-settings');
  await button(home,'继续编辑');
  assert.equal(await js(home,'document.querySelector(".provider-form input[type=text]").value'),'Unsaved name');
  await button(home,'通用','.home-nav ');
  await button(home,'放弃修改');
  assert((await text(home)).includes('开机自动启动'));
  await button(home,'模型服务','.home-nav ');
  await click(home,'.settings-services .provider-row');
  assert.equal(await js(home,'document.querySelector(".provider-form input[type=text]").value'),'DeepSeek');
  pass('discard navigation restores saved form');
  // A save says so in a toast (toast.tsx): over the window's top centre, not in the page, and gone by itself.
  await click(home,'.provider-form [data-action="save"]');
  await until(()=>has(home,'.toast[role="status"]'),'saved toast');
  const toast = await js(home,'(()=>{const r=document.querySelector(".toast").getBoundingClientRect();return {text:document.querySelector(".toast").innerText,centre:r.left+r.width/2,top:r.top,width:innerWidth,position:getComputedStyle(document.querySelector(".toast")).position}})()');
  assert(toast.text.includes('设置已保存'),'the toast says what was saved: '+toast.text);
  assert.equal(toast.position,'fixed');
  assert(Math.abs(toast.centre-toast.width/2)<2 && toast.top<60,'the toast is not over the top centre: '+JSON.stringify(toast));
  await shot(home,'saved-toast');
  await until(async()=>!(await has(home,'.toast')),'the saved toast leaving by itself');
  pass('a save says so in a toast over the top centre, which leaves by itself');
  // Settings → Plugins (ADR 0029): an agent installed, a voice uninstalled, by the install mechanism, in userData.
  // Each service's mark where it is named (plugins/ICONS.md): the makers of a new provider, the voices.
  await button(home,'模型服务','.home-nav ');
  await click(home,'.settings-services .add-service');
  await until(()=>has(home,'.presets .preset-mark.marked'),'preset marks');
  await shot(home,'presets');
  await button(home,'语音服务','.home-nav ');
  await until(()=>has(home,'.provider-row .avatar.marked'),'voice marks');
  await shot(home,'voices');
  await button(home,'插件','.home-nav ');
  await until(()=>has(home,'.plugin-tabs [data-kind="agent"]'),'plugin tabs');
  // Model services are the Studio's own catalogue, not plugins: their tab lists its makers, with nothing to install.
  await click(home,'.plugin-tabs [data-kind="model"]');
  await until(()=>has(home,'[data-plugin="model/kimi"]'),'the catalogue in Plugins');
  assert(!(await has(home,'#plugin-panel-model [data-action="install"], #plugin-panel-model [data-action="uninstall"]')),'a model service offers to be installed');
  await click(home,'.plugin-tabs [data-kind="agent"]');
  await until(()=>has(home,'[data-plugin="agent/kimi"] [data-action="install"]'),'Kimi Code offered');
  await click(home,'[data-plugin="agent/kimi"] [data-action="install"]');
  await until(()=>has(home,'[data-plugin="agent/kimi"] [data-action="uninstall"]'),'Kimi Code installed');
  // An agent installed says its state, as the Local Agents list does, beside the way to its page.
  await until(()=>has(home,'[data-plugin="agent/kimi"] .plugin-state .state-dot'),'Kimi Code state');
  assert(await has(home,'[data-plugin="agent/kimi"] [data-action="open"]'),'an installed agent has no way to its page');
  assert((await js(home,'window.studio.agents()')).harnesses.some(h=>h.kind==='kimi'),'an installed agent is not offered');
  await shot(home,'plugins');
  await click(home,'.plugin-tabs [data-kind="voice"]');
  // A voice installed says whether it is set up, beside the way to its page.
  assert(await has(home,'[data-plugin="voice/azure"] .plugin-state .state-dot') && await has(home,'[data-plugin="voice/azure"] [data-action="open"]'),'an installed voice says nothing of its state');
  await click(home,'[data-plugin="voice/azure"] [data-action="uninstall"]');
  await until(()=>has(home,'[data-plugin="voice/azure"] [data-action="install"]'),'Azure uninstalled');
  assert(!(await js(home,'window.studio.voicePlugins()')).some(p=>p.id==='azure'),'an uninstalled voice is still spoken through');
  await click(home,'.plugin-tabs [data-kind="skill"]');
  assert(await has(home,'[data-plugin="skill/film"]') && !(await has(home,'[data-plugin="skill/film"] button')),'the required skill offers an action');
  // A maker with no service set up offers Set up, adding one on it; one with a service (DeepSeek, saved in
  // onboarding) says so and opens that service's own page.
  await click(home,'.plugin-tabs [data-kind="model"]');
  assert(await has(home,'[data-plugin="model/deepseek"] [data-action="open"]') && !(await has(home,'[data-plugin="model/deepseek"] [data-action="set-up"]')),'a maker set up still offers Set up');
  await click(home,'[data-plugin="model/kimi"] [data-action="set-up"]');
  await until(()=>has(home,'.presets [data-maker="kimi"][aria-pressed="true"]'),'Set up goes to adding Kimi');
  await button(home,'插件','.home-nav ');
  await click(home,'.plugin-tabs [data-kind="model"]');
  await click(home,'[data-plugin="model/deepseek"] [data-action="open"]');
  await until(async()=>(await js(home,'document.querySelector(".provider-form h2")?.textContent'))==='DeepSeek','Settings goes to the page of DeepSeek');
  // Its way back is to Plugins, on the tab it came from.
  await click(home,'.settings-header button');
  await until(async()=>(await js(home,'document.querySelector(".plugin-tabs [aria-selected=true]")?.dataset.kind'))==='model','back to the Model Providers tab of Plugins');
  await fs.access(path.join(temp,'user-data','plugins','agent','kimi','oms.json'));
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(temp,'user-data','plugins','removed.json'),'utf8')),['voice/azure']);
  pass('Settings installs an agent and uninstalls a voice into userData');
  pass('all settings pages at minimum window size');
  win.setSize(1440,900); await button(home,'首页','.home-nav ');
  assert(await js(home,'!!document.querySelector(".home-projects.recent .home-project") && !document.querySelector(".home-projects.list")'),'library layout leaked into home');
  // Home fits in one screen: the hero, the composer and one row of the latest films.
  assert(await js(home,'(e=>e.scrollHeight<=e.clientHeight+1)(document.querySelector(".home-content")) && new Set([...document.querySelectorAll(".home-projects.recent .home-project")].filter(e=>e.offsetParent).map(e=>e.offsetTop)).size===1'),'home needs no scrolling');
  await shot(home,'home');
  console.log('Artifacts: '+temp); app.exit(0);
})().catch(error=>{console.error(error);console.error('Artifacts: '+temp);app.exit(1);});
`);
// My playbooks live in the person's home folder: the run keeps its own, so it never reads or writes theirs.
const env = { ...process.env, OMS_PLAYBOOKS_DIR: join(temp, 'playbooks') };
delete env.ELECTRON_RUN_AS_NODE;
async function run(args = []) {
  return new Promise(resolve => {
    const child = spawn(electron, [join(temp, 'runner.cjs'), ...args], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 90000);
    child.on('error', error => { clearTimeout(timeout); console.error(error); resolve(1); });
    child.on('exit', code => { clearTimeout(timeout); resolve(code ?? 1); });
  });
}
process.exitCode = await run();
if (!process.exitCode) process.exitCode = await run(['--verify-relaunch']);

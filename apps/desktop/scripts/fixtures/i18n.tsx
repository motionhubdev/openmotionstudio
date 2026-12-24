import type { StudioUpdate, MessageQueueState, QueueAction } from '../../src/shared/api';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../src/renderer/src/app';
import { PreferencesProvider } from '../../src/renderer/src/preferences';
import '../../src/renderer/src/styles.css';
// The voice plugins' own manifests, as the main process reads them (docs/tech/plugins.md).
import samples from '../../../../scripts/skill-site/catalogue.json';
import breakdown from '../../../../skills/oms-video-breakdown/oms.json';
import remake from '../../../../skills/oms-video-recreate/oms.json';
import extract from '../../../../skills/oms-motion-extract/oms.json';
import azure from '../../../../plugins/voice/azure/oms.json';
import elevenlabs from '../../../../plugins/voice/elevenlabs/oms.json';
import minimax from '../../../../plugins/voice/minimax/oms.json';
import openai from '../../../../plugins/voice/openai/oms.json';
// Two makers of the catalogue of model services (ADR 0031): one with its regions and plan, one on this machine.
const catalogue = [
  {
    id: 'kimi', name: 'Kimi', zh: 'Kimi', plan: 'Coding Plan', mark: null,
    offerings: [
      { id: 'moonshotai-cn', region: 'cn', billing: 'metered', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', models: [{ id: 'kimi-k3', name: 'Kimi K3', context: 256000, cost: { input: 3, output: 15 } }] },
      { id: 'moonshotai', region: 'global', billing: 'metered', protocol: 'openai', baseUrl: 'https://api.moonshot.ai/v1', models: [{ id: 'kimi-k3', name: 'Kimi K3' }] },
      { id: 'kimi-code-plan-cn', region: 'cn', billing: 'plan', protocol: 'openai', baseUrl: 'https://api.kimi.com/coding/v1', models: [{ id: 'kimi-for-coding', name: 'Kimi for Coding', cost: { input: 0, output: 0 } }] },
    ],
  },
  { id: 'ollama', name: 'Ollama', zh: 'Ollama', local: true, mark: null, offerings: [{ id: 'ollama', region: 'global', billing: 'metered', protocol: 'openai', baseUrl: 'http://localhost:11434/v1', models: [] }] },
];

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let language = 'zh-CN';
let editor = false;
let complete = true;
let library: any[] = [];
let created = 0;
const listeners = new Set<() => void>();
const providers = { active: 'test', weakKeyStorage: false, catalogue, providers: [{id: 'test', name: 'English provider name', model: 'model-English', protocol: 'openai', baseUrl: 'https://example.com', hasKey: true, ready: true, needsModel: false, mark: null}] };
const agents = {current: 'built-in', settings: {claude: {model: '', effort: '', fallbackModel: '', budgetUsd: null}, codex: {model: '', effort: ''}}, harnesses: [{kind: 'codex', name: 'Codex', protocol: 'codex-app-server', mark: {url: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'), background: '#000000'}, state: 'signed-out', version: '1.0', hint: 'Sign in with your ChatGPT account'}]};
let update: StudioUpdate = { installed: '0.1.0', available: null, dismissed: null, status: 'idle' };
let automaticUpdates = true;
let openedDownloads = 0;
let openedLogs = 0;
const updateListeners = new Set<(state: StudioUpdate) => void>();
function publishUpdate(change: Partial<StudioUpdate>) {
  update = { ...update, ...change };
  updateListeners.forEach(listener => listener(update));
}
const agentListeners = new Set<(event: unknown) => void>();
const agentEvent = (event: unknown) => agentListeners.forEach(listen => listen(event));
const installed = new Map<string, string>();
let personal = false;
let offline = false;
let attempts = 0;
const sentSkills: (string | undefined)[] = [];
const settingsListeners = new Set<() => void>();
let finishTurn: () => void;
let queue: MessageQueueState = { items: [], canSteer: true };
let queueListener = (_state: MessageQueueState) => {};
const steered: string[] = [];
const updates: QueueAction[] = [];
function publishQueue(change: Partial<MessageQueueState>) {
  queue = { ...queue, ...change };
  queueListener(queue);
}
const api = {
  references: async () => ({ references: [] }), takeBrief: async () => null,
  skills: async () => editor ? [{ name: 'export', description: 'My old export skill', bytes: 1, origin: null }] : !personal ? [] : [
    { name: 'brand-intro', description: '按品牌配色制作片头，保留标志和标题动画。', bytes: 180, origin: { kind: 'made' } },
    { name: 'caption-style', description: '为访谈视频统一字幕样式与重点词标注。', bytes: 200, origin: { kind: 'installed', from: 'studio/captions' } },
  ],
  skillText: async (name: string) => ({ name, description: 'Example', body: 'Example' }),
  agentSkills: async () => [],
  previewSkill: async () => ({ id: 'local', fields: { name: 'my-intro', description: 'My intro', body: 'Example' }, from: 'local', text: 'Example', left: [] }),
  installSkill: async () => {},
  uninstallSkill: async () => {},
  saveSkill: async () => {},
  previewOfficialSkill: async (_id: string, digest?: string) => digest ? 'New guide' : 'Current guide',
  officialSkills: async () => ({ offline, items: [breakdown, remake, extract].flatMap(p => {
    const current = installed.get(p.id);
    const latest = p === breakdown ? '1.2.0' : p.version;
    if (offline && !current) return [];
    return [{ ...p, current, listed: !offline, sample: p === breakdown ? samples['oms-video-breakdown'] : undefined,
      ...(!offline && latest !== current && { latest, digest: latest }) }];
  }) }),
  changeOfficialSkill: async (id: string, digest: string | null) => {
    if (!digest) { installed.delete(id); return; }
    if (id === remake.id && ++attempts === 1) throw new Error('Download interrupted');
    installed.set(id, digest);
  },
  skillCommands: async () => [breakdown, remake, extract].filter(p => installed.has(p.id)).map(p => ({ ...p, current: installed.get(p.id) })),
  onSettingsChanged: (listener: () => void) => { settingsListeners.add(listener); return () => settingsListeners.delete(listener); },
  onAgentEvent: (listen: typeof agentEvent) => { agentListeners.add(listen); return () => agentListeners.delete(listen); },
  browserState: async () => ({ driver: 'person' }),
  onBrowserState: () => () => {},
  onVoiceProgress: () => () => {},
  messageQueue: async () => queue,
  onMessageQueue: (listener: typeof queueListener) => { queueListener = listener; return () => {}; },
  steerAgent: async (text: string) => { steered.push(text); return true; },
  changeQueue: async (action: QueueAction) => {
    updates.push(action);
    if ('message' in action) publishQueue({ items: [...queue.items, { ...action.message, id: String(updates.length) }] });
    if (action.type === 'pause') publishQueue({ paused: 'manual' });
    if (action.type === 'resume') publishQueue({ paused: undefined });
    if (action.type === 'remove') publishQueue({ items: queue.items.filter(item => item.id !== action.id) });
    if (action.type === 'edit') publishQueue({ items: queue.items.map(item => item.id === action.id ? { ...item, text: action.text } : item) });
  },
  stopAgent: async () => { finishTurn(); },
  sendMessage: async (_text: string, _marks: unknown, _refs: unknown, _version: number, _chips: string[], skill?: string) => {
    sentSkills.push(skill);
    if (_text === 'Stop this turn') {
      await new Promise<void>(resolve => { finishTurn = resolve; });
      agentEvent({ type: 'end' });
      return { ok: false };
    }
    if (_text === '/review first pass') await new Promise<void>(resolve => { finishTurn = resolve; });
    if (sentSkills.length === 1 || _text === 'Plan my film') {
      if (_text === 'Plan my film') agentEvent({ type: 'builtin-task', id: 'storyboard' });
      const id = 'shot-plan-' + sentSkills.length;
      agentEvent({ type: 'tool', id, name: 'ask_person', summary: 'Confirm', ask: { question: '确认分镜？', options: ['按此制作'] } });
      agentEvent({ type: 'tool-result', id, ok: true, text: 'Waiting' });
    } else agentEvent({ type: 'text', text: 'Done' });
    agentEvent({ type: 'end' });
    return { ok: true };
  },
  updateStatus: async () => update,
  onUpdateChanged: (listener: (state: StudioUpdate) => void) => {
    updateListeners.add(listener);
    return () => updateListeners.delete(listener);
  },
  checkForUpdates: async () => publishUpdate({ available: '0.2.0', status: 'checked' }),
  openUpdateDownload: async () => { openedDownloads++; },
  showLogs: async () => { openedLogs++; },
  dismissUpdate: async (dismissed: string) => publishUpdate({ dismissed }),
  preferences: async () => ({ theme: 'light', language, onboardingComplete: complete, checkUpdatesAutomatically: automaticUpdates }),
  onPreferencesChanged: (callback: () => void) => { listeners.add(callback); return () => listeners.delete(callback); },
  savePreferences: async (input: any) => { if (input.onboardingComplete !== undefined) complete = input.onboardingComplete; if (input.language) language = input.language; if (input.checkUpdatesAutomatically !== undefined) automaticUpdates = input.checkUpdatesAutomatically; listeners.forEach(callback => callback()); return {theme:'light',language,onboardingComplete:complete,checkUpdatesAutomatically:automaticUpdates}; },
  projectLibrary: async () => library, validateWorkspace: async () => {},
  newFromPlaybook: async () => { created++; return null; },
  libraryAction: async (path: string, action: string) => { if (action === 'remove') library = library.filter(project => project.path !== path); },
  currentProject: async () => editor ? {name: 'English project name', path: '/test', film: true, display: '/test'} : null,
  providers: async () => providers, workspace: async () => ({path: '/English/workspace'}),
  agentModels: async () => [],
  saveAgentSettings: async () => {
    if (offline) throw new Error('Save failed');
    return structuredClone(agents);
  },
  agents: async () => structuredClone(agents), voices: async () => [], voicePlugins: async () => [azure, elevenlabs, minimax, openai], myVoices: async () => [],
  // The plugins as the main process lists them (ADR 0029): the voices installed, an agent offered, the skill required.
  plugins: async () => [
    ...[azure, elevenlabs, minimax, openai].map((p) => ({ kind: 'voice', id: p.id, name: p.name, note: p.note, version: p.version, installed: true, required: false, setUp: false, translations: p.translations.zh })),
    { kind: 'agent', id: 'kimi', name: 'Kimi Code', note: "Moonshot AI's coding agent", version: '1.0.0', installed: false, required: false, setUp: false, translations: { "Moonshot AI's coding agent": '月之暗面的编程智能体' } },
  ], systemStartup: async () => ({supported: false, enabled: false}),
  tasks: async () => [],
  showExported: async () => { shownExports++; },
  onTasks: (listener: typeof updateTasks) => { updateTasks = listener; return () => {}; },
  openTask: async (path: string) => { openedTasks.push(path); },
  showHome: async (target?: SettingsTarget) => { homeRequests.push(target); },
  onShowSettings: (listener: typeof showSettings) => { showSettings = listener; return () => {}; },
  playbooks: async () => [{place:'builtin', folder:'data', id:'data', name:'A story in numbers', name_zh:'用数字讲故事', summary:'Turn a change into a clear visual.', summary_zh:'把变化讲成清楚的画面。', version:1, needs:[], seconds:7, origin:{from:'builtin', id:'data', version:1}, updated:'', history:[], leave:[], missing:[], tooNew:false}],
  lastBuild: async () => null, projectUsage: async () => null,
  conversation: async () => ({ items: [], running: false, skills: [] }), projectAssets: async () => [], projectMotions: async () => [], history: async () => [],
};
window.studio = new Proxy(api, {get(target, key: string) {
  if (key in target) return (target as any)[key];
  if (key.startsWith('on')) return () => () => {};
  return () => Promise.reject(new Error('Unmocked API: ' + key));
}}) as any;
type ProjectTask = import('../../src/shared/api').ProjectTask;
let shownExports = 0;
let updateTasks: (tasks: (Pick<ProjectTask, 'project' | 'status'> & Partial<ProjectTask>)[]) => void;
type SettingsTarget = import('../../src/shared/api').SettingsTarget;
let showSettings: (target: SettingsTarget) => void;
const homeRequests: (SettingsTarget | undefined)[] = [];
const openedTasks: string[] = [];
const root = createRoot(document.getElementById('root')!);
const action = async (work: () => void) => { await act(async () => { work(); await new Promise(resolve => setTimeout(resolve, 20)); }); };
const assert = (value: unknown, description: string) => { if (!value) throw new Error(description); };
const text = () => document.body.innerText;
// The first run's headline sets its second phrase on a line of its own, so it is read as one line of text.
const firstRun = () => document.querySelector('.onboarding h1')?.textContent?.replace(/\s+/g, ' ').trim();
const button = (name: string) => {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.getAttribute('aria-label') === name || button.textContent?.trim() === name);
  if (!found) throw new Error('Missing button: ' + name);
  return found;
};
const switchLanguage = async (next: string) => { await action(() => {language = next; listeners.forEach(callback => callback());}); };
const nav = async (label: string) => action(() => { const found = Array.from(document.querySelectorAll<HTMLButtonElement>('.home-nav button')).find(node => node.textContent === label || node.getAttribute('aria-label') === label); if (!found) throw Error('Missing settings category ' + label); found.click(); });
(window as any).runTests = async () => {
  const readLibrary = api.projectLibrary;
  const readPlaybooks = api.playbooks;
  let finish!: (projects: any[]) => void;
  const pending = new Promise<any[]>((resolve) => { finish = resolve; });
  api.projectLibrary = () => pending;
  api.playbooks = async () => { await pending; return readPlaybooks(); };
  await action(() => root.render(<PreferencesProvider><App /></PreferencesProvider>));
  assert(document.querySelector('.home-start[inert] .home-composer'), 'Missing Home loading layout');
  await nav('我的作品');
  assert(document.querySelector('.home-projects.grid .skeleton') && !document.querySelector('.home-hero'), 'Projects borrowed the Home skeleton');
  await nav('制作手册');
  assert(document.querySelector('.home-playbooks .skeleton') && !document.querySelector('.home-hero'), 'Playbooks borrowed the Home skeleton');
  await nav('首页');
  const layout = () => ['.home-hero h1', '.home-prompt', '.home-prompt-after', '.home-recent .section-heading', '.home-project .project-art', '.home-project .project-caption'].map((selector) => {
    const node = document.querySelector<HTMLElement>(selector)!;
    return [node.offsetTop, node.offsetWidth, node.offsetHeight];
  });
  const before = layout();
  await action(() => finish([{ name: 'Test', path: '/test', lastOpened: Date.now() }]));
  const after = layout();
  const rows = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.open-projects-list button'));
  const film = (path: string) => ({ name: 'Long title '.repeat(20), path, display: path, film: true });
  await action(() => updateTasks([{ project: film('/a'), status: 'waiting' }, { project: film('/b'), status: 'running', progress: 0.42 }]));
  assert(rows().length === 2 && rows()[0].querySelector('[aria-label="等待确认"]') && rows()[1].querySelector('[title="进行中 42%"]'), 'Open projects need live status');
  assert(rows()[1].querySelector('circle[stroke-dasharray="42 100"]') && !rows()[1].querySelector('.turning'), 'Known progress must fill the ring without spinning');
  assert(rows().every(row => row.scrollWidth <= row.clientWidth), 'Long names must leave room for status');
  assert(document.querySelectorAll('.project-more > button').length === 1, 'A project card should have no secondary opening mode');
  await action(() => rows()[0].click());
  await action(() => rows()[1].click());
  assert(JSON.stringify(openedTasks) === JSON.stringify(['/a', '/b']), 'Switch to the existing editor by path');
  await nav('已打开的作品');
  assert(!rows().length, 'Open projects did not collapse');
  await nav('已打开的作品');
  await action(() => updateTasks([{ project: film('/b'), status: 'done' }]));
  assert(rows().length === 1 && rows()[0].querySelector('[aria-label="已完成"]'), 'Closed projects and stale status must disappear');
  for (const status of ['idle', 'running', 'waiting', 'done', 'failed', 'stopped'] as const) {
    const task = { project: film('/test'), status, activity: 'Ready' };
    await action(() => updateTasks([task]));
    const ring = rows()[0].querySelector<HTMLElement>('.task-ring');
    const card = document.querySelector('.project-art .task-ring');
    assert(ring?.title && ring.querySelector('svg circle') && !ring.innerText && ring.classList.contains(status) && ring.isEqualNode(card), 'Sidebar and card need the same accessible ring: ' + status);
    assert(!!ring!.querySelector('.turning') === (status === 'running'), 'Only indeterminate work should spin');
    const rect = ring!.getBoundingClientRect();
    for (const marker of [ring!, card!]) {
      const { width, height, borderRadius } = getComputedStyle(marker);
      assert(parseFloat(width) >= 12 && parseFloat(width) <= 14 && height === width && borderRadius === '50%', `Use a small circular marker without a badge: ${status} ${width} × ${height}, radius ${borderRadius}`);
    }
    const rail = rows()[0].getBoundingClientRect().left + parseFloat(getComputedStyle(rows()[0], '::before').left) + 0.5;
    assert(Math.abs(rect.left + rect.width / 2 - rail) < 1, 'Status must sit on the sidebar line');
  }
  await action(() => updateTasks([]));
  assert(!document.querySelector('.open-projects'), 'Empty list should leave the original navigation');
  assert(JSON.stringify(before) === JSON.stringify(after), 'Home layout changed after loading: ' + JSON.stringify({ before, after }));
  api.projectLibrary = readLibrary;
  api.playbooks = readPlaybooks;
  await action(() => root.render(<PreferencesProvider key="empty"><App /></PreferencesProvider>));
  assert(document.documentElement.lang === 'zh-CN', 'Document language not applied');
  assert(text().includes('导入作品') && text().includes('做一个什么样的视频'), 'Home not localized');
  // With no projects Home is its title and composer alone.
  assert(!document.querySelector('.home-recent, .home-playbooks'), 'Home shows more than the composer before any project');
  await nav('通用');
  assert(text().includes('分享匿名使用统计') && text().includes('简体中文'), 'General settings not localized');
  const automatic = document.querySelector<HTMLInputElement>('input[role="switch"][aria-label="自动检查更新"]');
  assert(automatic?.checked && document.querySelector('.update-panel')?.textContent?.includes('版本 0.1.0'), 'Update version or automatic-update switch missing');
  await action(() => automatic!.click());
  assert(!automaticUpdates && !automatic!.checked, 'Automatic-update switch did not save');
  await action(() => automatic!.click());
  assert(automaticUpdates && automatic!.checked, 'Automatic-update switch did not restore');
  await action(() => button('检查更新').click());
  assert(document.querySelector('.update-panel')?.textContent?.includes('OpenMotionStudio 0.2.0 已可下载。'), 'Available version missing from update card');
  assert(document.querySelector('.update-notice'), 'Missing update notice');
  await action(() => button('下载更新').click());
  assert(openedDownloads === 1, 'Download action did not reach Studio');
  await action(() => button('稍后提醒').click());
  assert(!document.querySelector('.update-notice') && text().includes('下载更新'), 'Dismissal hid Settings download');
  await nav('创作助手');
  // The coding agents, then the model services: a row opens its own page, with the way back to the list at its top.
  assert(text().includes('本机的编程 Agent') && text().includes('English provider name') && text().includes('添加创作助手') && !text().includes('测试连接'), 'Assistants is not a list');
  const logo = document.querySelector<HTMLImageElement>('[data-agent] .avatar.marked img');
  assert(logo, "Missing the agent plugin's mark");
  await logo!.decode();
  assert(text().includes('未登录'), 'Agent states not localized');
  await action(() => document.querySelector<HTMLButtonElement>('.settings-services [data-provider]')!.click());
  assert(!!document.querySelector('.settings-crumb')?.textContent?.includes('创作助手') && text().includes('测试连接') && text().includes('English provider name') && text().includes('读取模型列表'), 'Provider labels or user name changed');
  const keyField = document.querySelector<HTMLInputElement>('.provider-form input[type="password"]')!;
  await action(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(keyField, 'unsaved');
    keyField.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await action(() => showSettings({}));
  assert(text().includes('有尚未保存的修改。'), 'An editor cannot replace unsaved settings');
  await action(() => button('继续编辑').click());
  assert(keyField.isConnected && keyField.value === 'unsaved', 'Keep editing must retain the settings draft');
  await action(() => showSettings({}));
  await action(() => button('放弃修改').click());
  assert(text().includes('分享匿名使用统计'), 'The deferred settings request should reach its target');
  await nav('创作助手');
  await action(() => document.querySelector<HTMLButtonElement>('.settings-services [data-provider]')!.click());
  // Add an assistant: the coding agents the Studio offers that are not added, then the makers as tiles, none chosen.
  // Esc takes the way back to the list, as the crumb does.
  await action(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert(!document.querySelector('[data-action="back-to-list"]') && !!document.querySelector('[data-action="add-assistant"]'), 'Esc did not go back to the list');
  await action(() => document.querySelector<HTMLButtonElement>('[data-action="add-assistant"]')!.click());
  assert(text().includes('Kimi Code') && text().includes('月之暗面的编程智能体') && text().includes('其他服务') && text().includes('按量付费或 Coding Plan'), 'Add an assistant not localized');
  assert(!document.querySelector('.preset.selected') && !document.querySelector('.way-choice'), 'A new service starts on a tile');
  // A tile chosen: the dialog closes on the new service's page, its region and billing with it.
  await action(() => document.querySelector<HTMLButtonElement>('.add-plugins .preset[data-maker]')!.click());
  assert(!document.querySelector('.add-plugins') && text().includes('区域') && text().includes('中国大陆') && text().includes('计费'), 'Region and billing not localized');
  await action(() => document.querySelector<HTMLButtonElement>('.way-choice [data-value="plan"]')!.click());
  assert(text().includes('请使用 Coding Plan 订阅生成的密钥') && text().includes('由订阅支付'), 'A plan says to use its own key');
  assert(!text().includes('模型支持图像'), 'The images setting is still asked');
  await nav('配音服务');
  await action(() => document.querySelector<HTMLButtonElement>('.settings-services [data-voice="azure"]')!.click());
  assert(text().includes('在 Azure 门户创建语音资源') && text().includes('获取音色列表'), 'Voice help not localized');
  // Its page ends with taking it out of the Studio, which says where it comes back from.
  assert(text().includes('从 Studio 移除') && text().includes('添加配音服务'), 'A voice service cannot be removed');
  assert(document.querySelector('nav[aria-label="设置"] [aria-label="MCP 工具"] + [aria-label="技能"]'), 'Skills belongs below Tools in Settings');
  await nav('技能');
  assert(!document.querySelector('[data-skill-id]') && text().includes('还没有安装技能'), 'A fresh library must not preinstall commands');
  await action(() => button('发现技能').click());
  assert(document.querySelectorAll('[data-skill-id] .primary').length === 3, 'Discover must offer each command for installation');
  await nav('通用');
  offline = true;
  personal = true;
  installed.set(breakdown.id, breakdown.version);
  await nav('技能');
  assert(text().includes('我的技能') && text().includes('/video-breakdown'), 'Skills page not localized');
  const tabs = document.querySelectorAll<HTMLButtonElement>('.skill-browser [role=tab]');
  assert(tabs.length === 2 && tabs[0]!.textContent?.startsWith('我的技能') && tabs[0]!.ariaSelected === 'true' &&
    tabs[1]!.textContent?.startsWith('发现') && !text().includes('内置命令'), 'Only My skills and Discover belong in Skills');
  const skillTab = (i: number) => action(() => tabs[i]!.click());
  assert(document.querySelector('.skill-grid [data-skill="brand-intro"] .skill-open'), 'Missing personal card');
  const checkSkillToolbar = () => assert(document.querySelector('.page-search + [data-action="install-skill"] + [role="tablist"]') &&
    !document.querySelector('[data-action="create-skill"]'), 'Only Install belongs between search and the skill tabs');
  checkSkillToolbar();
  const command = document.querySelector<HTMLElement>('[data-skill-id="video-breakdown"]')!;
  assert(!command.querySelector('.skill-card-actions .quiet'), 'Open details from the card, not a Preview button');
  const opener = command.querySelector<HTMLButtonElement>('.skill-open')!;
  for (const card of [command, document.querySelector<HTMLElement>('[data-skill="brand-intro"]')!]) {
    const trigger = card.querySelector<HTMLButtonElement>('.skill-open')!;
    trigger.focus();
    assert(document.activeElement === trigger && getComputedStyle(trigger).outlineStyle === 'none' &&
      getComputedStyle(card).outlineStyle === 'solid', 'Focus must outline the entire skill card, not its title');
  }
  command.scrollIntoView({ block: 'center' });
  const bounds = command.getBoundingClientRect();
  assert(document.elementFromPoint(bounds.right - 6, bounds.bottom - 6) === opener,
    'Keep the card padding clickable without a Preview button');
  const hasFilm = () => document.querySelector('[data-skill-id="film"]');
  assert(!hasFilm(), 'Always-on context must not appear in My skills');
  await action(() => tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true})));
  assert(tabs[1]!.ariaSelected === 'true' && document.activeElement === tabs[1], 'Keyboard navigation failed');
  const feedback = (part: string) => {
    const messages = document.querySelectorAll<HTMLElement>('.toast[role="status"]');
    const toast = messages[0]!;
    assert(messages.length === 1 && toast.textContent?.includes(part) && getComputedStyle(toast).position === 'fixed',
      'Expected one floating success message: ' + part);
    return toast;
  };
  checkSkillToolbar();
  assert(!hasFilm(), 'Always-on context must not appear in Discover');
  assert(!document.querySelector('.skill-grid [data-skill]'), 'Personal cards belong in My skills');
  assert(!document.querySelector('[data-skill-id]') && !tabs[1]!.querySelector('.count') && text().includes('仍可离线使用'), 'Offline Discover must not invent available skills');
  offline = false;
  await action(() => window.dispatchEvent(new Event('online')));
  assert(document.querySelectorAll('[data-skill-id]').length === 3 && tabs[1]!.querySelector('.count')?.textContent === '3', 'Reconnecting must refresh the index');
  const install = () => action(() => document.querySelector<HTMLButtonElement>('[data-skill-id="video-recreate"] .primary')!.click());
  await install();
  assert(document.querySelector('.skill-browser [role=alert]'), 'Failed download must be visible');
  await install();
  assert(document.body === feedback('/video-recreate').parentElement, 'An installation must not push the grid down');
  const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-skill-id]'));
  assert(cards.length === 3 && new Set(cards.map(card => card.offsetHeight)).size === 1, 'Installed, available and updatable cards must stay equally tall');
  const status = document.querySelector<HTMLElement>('[data-skill-id="video-recreate"] .skill-installed')!;
  assert(status.textContent?.includes('已安装') && Math.abs(status.getBoundingClientRect().right - status.parentElement!.getBoundingClientRect().right) < 1,
    'Keep the installed status at the right edge of the action row');
  await skillTab(0);
  assert(document.querySelector('[data-skill-id="video-recreate"]'), 'Retry did not install');
  await action(() => document.querySelector<HTMLButtonElement>('[data-skill-id="video-breakdown"] .skill-open')!.click());
  const story = document.querySelector('.skill-story')!;
  assert(story.textContent?.includes('跟着一条弧线逛香港') &&
    story.querySelector('img')?.getAttribute('src')?.endsWith('/skills/demos/city.gif?v=1'), 'Missing illustrated breakdown');
  await action(() => story.querySelector<HTMLButtonElement>('.story-frames button')!.click());
  const enlarged = story.querySelector('dialog[open]')!;
  await action(() => enlarged.dispatchEvent(new Event('cancel', { cancelable: true })));
  assert(!story.querySelector('dialog[open]') && story.closest('dialog[open]'), 'Escape must only close the enlarged frame');
  assert(text().includes('输出示例') && text().includes('reference.mp4'), 'Missing sample');
  await action(() => document.querySelectorAll('dialog summary')[1]!.click());
  assert(text().includes('New guide') && installed.get(breakdown.id) === breakdown.version, 'Preview must not install');
  assert(text().includes('另存为个人技能') && text().includes('选中 /video-breakdown'), 'Installed command should explain customization');
  offline = true;
  await action(() => document.querySelector<HTMLButtonElement>('dialog footer .primary')!.click());
  assert(installed.get(breakdown.id) === '1.2.0' && text().includes('已安装 · v1.2.0'), 'Catalog update failed');
  assert(feedback('/video-breakdown v1.2.0').closest('dialog[open]'), 'Update feedback must remain visible above the preview');
  await action(() => document.querySelector<HTMLElement>('dialog summary')!.click());
  assert(text().includes('Current guide'), 'Installed instructions unavailable offline');
  const uninstall = () => action(() => document.querySelector<HTMLButtonElement>('dialog footer button')!.click());
  await uninstall();
  assert(installed.has(breakdown.id) && text().includes('从所有作品中移除此命令'), 'Confirmation missing');
  await uninstall();
  assert(!installed.has(breakdown.id) && !document.querySelector('[data-skill-id="video-breakdown"]') &&
    feedback('已卸载 /video-breakdown').parentElement === document.body, 'Offline uninstall failed');
  const skillAction = (id: string) => action(() => document.querySelector<HTMLButtonElement>(`[data-action="${id}"]`)!.click());
  await skillAction('install-skill');
  await action(() => document.querySelector<HTMLButtonElement>('[data-install-tab="files"]')!.click());
  await skillAction('install-skill-file');
  await skillAction('confirm-install-skill');
  feedback('已安装 /my-intro');
  await skillAction('edit-skill');
  await skillAction('save-skill');
  feedback('已保存 /brand-intro');
  await skillAction('uninstall-skill');
  await skillAction('confirm-uninstall-skill');
  feedback('已卸载 /brand-intro');
  offline = false;
  await nav('创作助手');
  await action(() => document.querySelector<HTMLButtonElement>('.settings-services [data-agent]')!.click());
  assert(text().includes('浏览器会打开它的登录页面'), 'Agent help not localized');
  const originalHarness = agents.harnesses[0]!;
  agents.harnesses[0] = { ...originalHarness, state: 'unknown', hint: 'Status command timed out' };
  await action(() => button('立即检查').click());
  const warning = document.querySelector<HTMLElement>('.agent-pane .callout');
  assert(warning?.textContent?.includes('暂时无法读取 Codex 的状态'), 'Failed check must appear within agent settings');
  await action(() => warning!.querySelector('button')!.click());
  assert(!document.querySelector('.agent-pane .callout'), 'Status warning was not dismissed');
  agents.harnesses[0] = originalHarness;
  await action(() => button('重新检查').click());
  assert(text().includes('浏览器会打开它的登录页面'), 'Retry must render the refreshed status');
  agents.harnesses[0] = { ...originalHarness, state: 'ready' };
  await action(() => button('立即检查').click());
  const saveAgent = () => action(() => document.querySelector<HTMLButtonElement>('.agent-pane [data-action="save"]')!.click());
  offline = true;
  await saveAgent();
  assert(document.querySelector('.agent-pane'), 'A failed save must leave agent settings open');
  offline = false;
  await saveAgent();
  assert(!document.querySelector('.agent-pane') && document.querySelector('.settings-services [data-agent]'), 'A successful save must return to the assistant list');
  agents.harnesses[0] = originalHarness;
  await nav('通用');
  assert(text().includes('已有作品仍保留在原位置'), 'Workspace help not localized');
  assert(!document.querySelector('.home-nav button[aria-label="诊断"]'), 'Diagnostics still has a sidebar entry');
  offline = true;
  await nav('帮助');
  assert(document.querySelectorAll('[data-builtin]').length === 7 && !document.querySelector('[data-action="install-skill"], [data-skill], [data-skill-id]') &&
    !text().includes('仍可离线使用'), 'Built-in groups should work offline without installation controls');
  const filterCommands = (value: string) => action(() => {
    const field = document.querySelector<HTMLInputElement>('.command-help input[type="search"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await filterCommands('/playbook-query');
  const showPlaybook = document.querySelector<HTMLButtonElement>('[data-builtin="Playbook"] .skill-open')!;
  assert(showPlaybook && document.querySelectorAll('[data-builtin]').length === 1, 'Slash search should find a group by a member command');
  await action(() => {showPlaybook.focus(); showPlaybook.click();});
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!;
  assert(dialog.querySelectorAll('.builtin-action').length === 3 && dialog.textContent?.includes('/playbook-update') &&
    dialog.textContent.includes('查询制作手册') && !dialog.querySelector('.skill-versions, footer'), 'Expected localized read-only command examples');
  let example = '';
  const write = navigator.clipboard.writeText;
  try {
    navigator.clipboard.writeText = async value => {example = value;};
    await action(() => dialog.querySelector<HTMLButtonElement>('.skill-example button')!.click());
    assert(example && !example.startsWith('/') && example === dialog.querySelector('.skill-example span')!.textContent, 'Copy the natural-language example only');
    const first = feedback('复制');
    assert(dialog.contains(first), 'Feedback must be accessible above the modal backdrop');
    await action(() => dialog.querySelector<HTMLButtonElement>('.skill-example button')!.click());
    assert(first !== feedback('复制'), 'Repeated feedback must restart the toast timer');
  } finally {navigator.clipboard.writeText = write;}
  await switchLanguage('en');
  assert(dialog.textContent?.includes('Consult a playbook') && text().includes('Built-in commands'), 'English command labels missing');
  await action(() => dialog.dispatchEvent(new Event('cancel', {cancelable:true})));
  assert(document.activeElement === showPlaybook && !dialog.isConnected, 'Closing an example must restore focus to its card');
  await filterCommands('音色');
  assert(document.querySelector('[data-builtin="Voice"]'), 'Chinese keywords should work in English');
  await filterCommands('');
  await switchLanguage('zh-CN');
  offline = false;
  assert(text().includes('快速上手') && text().includes('常见问题排查') && text().includes('诊断'), 'Help content not localized');
  await action(() => button('打开日志文件夹').click());
  assert(openedLogs === 1, 'Help did not open the logs folder');
  await nav('通用');
  await switchLanguage('en');
  assert(text().includes('Default workspace') && !text().includes('已有作品仍保留在原位置'), 'Settings did not switch back live');
  await action(() => root.render(<></>));
  editor = true; language = 'zh-CN';
  await action(() => root.render(<PreferencesProvider><App /></PreferencesProvider>));
  assert(text().includes('English project name'), 'Project name was rewritten');
  assert(text().includes('想让这个视频表达什么') && text().includes('解释一个概念'), 'Assistant labels not localized');
  assert(document.querySelector('[aria-label="添加到消息"]') || document.querySelector('[data-tip="添加文件、素材或动效"]'), 'Composer hint not localized');
  const field = document.querySelector<HTMLTextAreaElement>('.composer textarea')!;
  const type = (value: string) => action(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const hasDraft = () => !!document.querySelector('[data-update-draft="true"]');
  await type('Keep my draft');
  assert(hasDraft(), 'Unsent editor input must block closing');
  await action(() => button('首页').click());
  await action(() => dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, metaKey: true, bubbles: true })));
  assert(homeRequests.length === 2 && homeRequests[0] === undefined && JSON.stringify(homeRequests[1]) === '{}', 'Home and settings should activate the launcher');
  assert(!document.querySelector('.studio-settings, .home-nav') && field.isConnected && field.value === 'Keep my draft', 'Home requests must not replace the editor');
  await type('');
  assert(!hasDraft(), 'Clearing the editor input must allow closing');
  const project = { name: 'English project name', path: '/test', display: '/test', film: true };
  const exported: ProjectTask = { project, kind: 'export', title: 'Export the film', activity: 'Completed', startedAt: 1, updatedAt: 2, status: 'done', background: false };
  await action(() => updateTasks([exported]));
  assert(!text().includes('在文件夹中显示'), 'A foreground export must not get a second result toast');
  await action(() => updateTasks([{ ...exported, restored: true }]));
  await action(() => button('在文件夹中显示').click());
  assert(shownExports === 1 && !hasDraft(), 'Restored export must reveal the trusted output without blocking close');
  await action(() => document.querySelector<HTMLButtonElement>('.toast .toast-close')!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 220)); });
  await action(() => updateTasks([{ ...exported, restored: true }]));
  assert(!text().includes('在文件夹中显示'), 'Task refresh must not reopen a dismissed result');
  await action(() => button('作品菜单').click());
  await action(() => button('查看任务结果').click());
  assert(text().includes('在文件夹中显示'), 'A dismissed result must remain available in the project menu');
  await action(() => updateTasks([{ ...exported, startedAt: 3, restored: true, status: 'failed', activity: 'Encoder <failed-output> refused' }]));
  assert(!text().includes('在文件夹中显示') && !text().includes('Encoder'), 'A failure must not reveal an older export or untranslated details by default');
  await action(() => button('技术详情').click());
  assert(text().includes('Encoder <failed-output> refused') && !document.querySelector('failed-output'), 'Failure details must be available as text');
  await action(() => updateTasks([{ project, status: 'waiting' }]));
  assert(!text().includes('Encoder'), 'A new task must replace the previous result');
  assert(document.querySelector('.assistant .task-ring.waiting') && !hasDraft(), 'Waiting is not a draft and needs an editor status ring');
  const transfer = new DataTransfer();
  transfer.items.add(new File(['example'], 'intro.mp4', { type: 'video/mp4' }));
  const drag = (selector: string, event: string, dataTransfer = transfer) => action(() => {
    document.querySelector(selector)!.dispatchEvent(new DragEvent(event, { bubbles: true, cancelable: true, dataTransfer }));
  });
  await drag('.workspace', 'dragover', new DataTransfer());
  assert(!document.querySelector('.project-drop'), 'Internal drags must not activate file intake');
  for (const theme of ['dark', 'light']) {
    document.documentElement.dataset.theme = theme;
    await drag('.topbar', 'dragenter');
    const overlay = document.querySelector<HTMLElement>('.project-drop')!;
    const box = overlay.getBoundingClientRect();
    assert(Math.round(box.width) === innerWidth && Math.round(box.height) === innerHeight && document.elementFromPoint(24, 24) === overlay &&
      document.elementFromPoint(innerWidth / 2, innerHeight / 2) === overlay, `Expected a window-sized drop surface; got ${JSON.stringify(box)} in ${innerWidth}x${innerHeight}, hit ${document.elementFromPoint(24, 24)?.className} / ${document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.className}`);
    await drag('.project-drop', 'dragleave');
    assert(!document.querySelector('.project-drop'), 'Leaving must clear the drop overlay');
  }
  const clip = { id: '123456789abcdef0', kind: 'clip', name: 'intro.mp4', file: '123456789abcdef0.mp4', bytes: 1536, seconds: 5, width: 320, height: 180 };
  const added = { references: [clip], taken: [clip.id] };
  let finishDrop!: () => void;
  Object.assign(api, { addDroppedReferences: () => new Promise(resolve => { finishDrop = () => resolve(added); }), showReference: async () => added });
  await drag('.workspace', 'dragover');
  await drag('.project-drop', 'drop');
  assert(!document.querySelector('.project-drop') && document.querySelector('.attachment-progress')?.textContent?.includes(clip.name), 'Show the file being prepared without blocking the window');
  await action(finishDrop);
  assert(!document.querySelector('.attachment-progress') && document.activeElement === field && document.querySelector('.attachment-card')?.textContent?.includes('MP4'), 'Focus the composer with a ready file card');
  Object.assign(api, { addDroppedReferences: async () => added });
  await drag('.workspace', 'drop');
  assert(document.querySelectorAll('.attachment-card').length === 1 && text().includes('文件已在本条消息中'), 'Do not attach duplicates');
  await action(() => button('预览 intro.mp4').click());
  await action(() => button('移除引用 intro.mp4').click());
  assert(!document.querySelector('.attachment-card'), 'Remove should detach the file');
  Object.assign(api, { addDroppedReferences: async () => { throw new Error('The reference is missing.'); } });
  await drag('.workspace', 'drop');
  assert(document.querySelector('.toast.bad') && !document.querySelector('.attachment-progress, .attachment-card, .project-drop'), 'A failed drop must release the editor and explain the error');
  await action(() => document.querySelector<HTMLButtonElement>('.toast.bad .toast-close')!.click());
  assert(!document.querySelector('.composer-actions [aria-label="命令和技能"]'), 'Only typing / should open the command picker');
  await type('/');
  const checkCommand = (id: string) => {
    const command = Array.from(document.querySelectorAll<HTMLElement>('.reference-picker .picker-label')).find(el => el.textContent === '/' + id);
    const description = command?.nextElementSibling;
    assert(command && description?.textContent && !description.textContent.startsWith('/') && command.getBoundingClientRect().right <= description.getBoundingClientRect().left, 'Expected command on left and description on right: ' + id);
  };
  checkCommand('video-recreate');
  checkCommand('export');
  assert(document.querySelectorAll('.reference-picker [data-domain]').length === 7 && document.querySelectorAll('.reference-picker [id^="skill-"]').length === 1 && document.querySelector('#skill-video-recreate'), 'Group built-ins separately from installed commands');
  await action(() => document.querySelector<HTMLButtonElement>('.reference-picker [data-domain="Playbook"]')!.click());
  checkCommand('playbook-create');
  assert(document.querySelector('#builtin-playbook-create') && !document.querySelector('#builtin-playbook-update, #builtin-playbook-query'), 'Unlinked project must only offer playbook creation');
  await action(() => document.querySelector<HTMLButtonElement>('.reference-picker .picker-back')!.click());
  assert(document.querySelector('.reference-picker [data-domain="Playbook"].active'), 'Back must restore the highlighted domain');
  await action(() => document.querySelector<HTMLButtonElement>('#skill-video-recreate')!.click());
  assert(document.querySelector('.command-chip')?.textContent?.includes('/video-recreate'), 'Skill chip missing');
  await action(() => button('移除命令 video-recreate').click());
  assert(!document.querySelector('.command-chip'), 'Removing a skill failed');
  await action(() => button('键盘快捷键').click());
  assert(text().includes('显示或隐藏助手') && text().includes('播放或暂停'), 'Shortcut help not localized');
  await action(() => button('关闭').click());
  if (document.querySelector('.rail-side')) await action(() => button('显示创作工具').click());
  await action(() => button('素材').click());
  assert(text().includes('导入文件') && text().includes('原始文件保持不变'), 'Assets help not localized');
  await action(() => button('工具').click());
  await action(() => button('动效库').click());
  assert(text().includes('动效来自 motionhub'), 'Motions intro not localized');
  await switchLanguage('en');
  assert(text().includes('What should this film do?') && text().includes('English project name'), 'Editor did not switch back live');
  const enter = () => action(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await type('/export retain my words');
  await enter();
  assert(!document.querySelector('.command-chip') && !sentSkills.length && text().includes('Choose the source'), 'Typing a colliding name must not choose a source');
  await action(() => document.querySelector<HTMLButtonElement>('#builtin-export')!.click());
  assert(field.value === 'retain my words', 'Resolving a command collision must keep the rest of the request');
  await action(() => button('Remove command export').click());
  await type('/复刻');
  await enter();
  assert(document.querySelector('.command-chip')?.textContent?.includes('video-recreate'), 'Keyboard selection failed');
  await type('My product');
  await enter();
  assert(text().includes('确认分镜？') && !hasDraft(), 'An unanswered question is not an unsent draft');
  await action(() => document.querySelector<HTMLButtonElement>('.question-options button')!.click());
  await type('One more ordinary change');
  await enter();
  assert(sentSkills.length === 3 && sentSkills[0] === 'video-recreate' && sentSkills[1] === 'video-recreate' && sentSkills[2] === undefined, 'Command lifetime was not one task');
  await type('/动效');
  assert(document.querySelector('#builtin-motion-search') && document.querySelector('#builtin-motion-use'), 'Localized domain search failed');
  await action(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })));
  assert(!document.querySelector('.command-chip'), 'Composition Enter must not select');
  await action(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })));
  assert(document.querySelector('.command-chip')?.textContent?.includes('/motion-search') && sentSkills.length === 3, 'Choosing a built-in must not send');
  await enter();
  assert(sentSkills[3] === 'builtin:motion-search', 'Send a built-in with its source even without further text');
  await type('Plan my film');
  await enter();
  assert(document.querySelector('.command-status')?.textContent?.includes('/storyboard'), 'Natural-language task lost its public name');
  await action(() => document.querySelector<HTMLButtonElement>('.question-options button')!.click());
  assert(sentSkills[5] === 'builtin:storyboard', 'Natural-language clarification lost its command');
  await type('/review ');
  assert(!field.value && document.querySelector('.command-chip')?.textContent?.includes('/review'), 'An exact name followed by space selects without sending');
  await type('first pass');
  await enter();
  assert(sentSkills[6] === 'builtin:review' && finishTurn, 'The selected command should send on Enter');
  const queueClick = (key: string) => action(() => document.querySelector<HTMLButtonElement>('[data-action="' + key + '"]')!.click());
  const split = () => document.querySelector('.composer .send-picker .send + [data-action="send-mode"]');
  assert(document.querySelector('.composer .stop') && !document.querySelector('.composer .send, .send-picker'), 'Empty running composer should only offer Stop');
  await type('first queued');
  assert(split() && document.querySelector('.composer .stop'), 'A draft needs a split send control and separate Stop');
  await queueClick('send-mode');
  await action(() => document.querySelector<HTMLButtonElement>('[data-mode=interrupt]')!.click());
  await type('   ');
  assert(!split(), 'Clearing the draft should hide the mode');
  await type('first queued');
  assert(!document.querySelector('.composer .interrupt'), 'A new draft must not inherit Stop and send');
  await enter();
  await type('second queued');
  await enter();
  assert(!hasDraft() && queue.items.length === 2 && !steered.length, 'Enter must queue multiple messages, not steer or block closing');
  assert(document.querySelector('[data-action="send-queued"]'), 'Each pending item should have its own send action');
  await queueClick('toggle-queue');
  assert(!document.querySelector('[data-queue-item]'), 'Collapse must hide the pending list');
  await queueClick('toggle-queue');
  await type('newer draft');
  await queueClick('edit-queued');
  const edit = document.querySelector<HTMLTextAreaElement>('[data-queue-item] textarea')!;
  assert(queue.paused === 'manual' && edit.value === 'first queued', 'Pending message must not start while being edited');
  await action(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(edit, 'edited');
    edit.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await queueClick('save-queued');
  assert(queue.items[0]?.text === 'edited' && !queue.paused && field.value === 'newer draft', 'Saving must preserve draft and previous queue state');
  await queueClick('pause-queue');
  await queueClick('prioritize-queued');
  assert(updates.at(-1)?.type === 'first', 'Prioritizing must not interrupt the turn');
  await queueClick('resume-queue');
  await queueClick('remove-queued');
  await queueClick('remove-queued');
  await action(() => publishQueue({ canSteer: false }));
  await queueClick('send-mode');
  assert(!document.querySelector('[data-mode=steer]'), 'Do not offer unsupported steering');
  await action(() => publishQueue({ canSteer: true }));
  await action(() => document.querySelector<HTMLButtonElement>('[data-mode=steer]')!.click());
  await enter();
  assert(steered[0] === 'newer draft' && !queue.items.length && !hasDraft(), 'The selected mode steers plain text once');
  await type('/video-recreate make an intro');
  await enter();
  assert(document.querySelector('.message-queue')?.textContent?.includes('make an intro'), 'Task should wait instead of steering');
  await action(() => { installed.set(remake.id, '2.0.0'); settingsListeners.forEach(listener => listener()); });
  await action(() => finishTurn());
  await action(() => publishQueue({ paused: 'agent' }));
  await type('Wait for my confirmation');
  assert(!split() && document.querySelector('.composer .send'), 'Idle queue has only one send action');
  await enter();
  assert(queue.paused === 'agent' && queue.items.length === 2 && updates.at(-1)?.type === 'add', 'Adding after a switch cannot implicitly resume the queue');
  await action(() => document.querySelectorAll<HTMLButtonElement>('[data-action="remove-queued"]')[1]!.click());
  assert(sentSkills.length === 7 && document.querySelector('.message-queue')?.textContent?.includes('unavailable'), 'A changed command must not run automatically');
  await action(() => button('Take the waiting message back').click());
  assert(field.value === 'make an intro' && document.querySelector('.command-chip')?.textContent?.includes('/video-recreate'), 'A stale queue must retain the draft and the selected command');
  await action(() => document.querySelector<HTMLButtonElement>('.command-chip')!.click());
  await type('Stop this turn');
  await enter();
  await queueClick('stop');
  assert(!hasDraft() && field.value === '', 'Stopping must not recreate the submitted message as an unsaved draft');
  await action(() => root.render(<></>));
  editor = false; language = 'zh-CN'; complete = false;
  await action(() => root.render(<PreferencesProvider><App /></PreferencesProvider>));
  assert(firstRun()?.replace(/ /g, '') === '准备好，开始第一个视频。', 'First-run guide missing');
  await switchLanguage('en');
  assert(firstRun() === 'Make room for your first film.' && text().includes('Explore playbooks first'), 'First-run guide not localized');
  await switchLanguage('zh-CN');
  await action(() => button('继续').click());
  assert(text().includes('作品保存在哪里'), 'Workspace step missing');
  await action(() => button('继续').click());
  assert(text().includes('选择创作方式'), 'Assistant step missing');
  await action(() => Array.from(document.querySelectorAll<HTMLButtonElement>('.setup-options button')).find(node => node.textContent?.includes('添加 API Key'))!.click());
  await action(() => button('返回原页面').click());
  assert(text().includes('选择创作方式'), 'Settings return lost onboarding step');
  await action(() => button('先体验制作手册').click());
  assert(complete && text().includes('全部制作手册') === false, 'Onboarding completion not persisted');
  await action(() => document.querySelector<HTMLButtonElement>('.home-playbook')!.click());
  assert(text().includes('使用此制作手册') && created === 0, 'Playbook browsing created a project');
  await action(() => button('使用此制作手册').click());
  assert(created === 1, 'Playbook use did not create a project');
  await action(() => root.render(<></>));
  complete = false;
  library = [{name:'English project name',path:'/test',display:'/test',film:true,lastOpened:1000,modified:1000,missing:true}];
  await action(() => root.render(<PreferencesProvider><App /></PreferencesProvider>));
  assert(!document.querySelector('.onboarding') && text().includes('继续创作'), 'Existing user was forced through onboarding');
  assert(text().includes('找不到作品文件夹') && text().includes('重新定位作品文件夹'), 'Missing project not recoverable');
  await action(() => button('作品操作').click());
  await action(() => button('从列表移除').click());
  assert(library.length === 0, 'Library removal failed');
  await act(async () => root.unmount());
  return 'Chinese UI smoke test passed: home, all settings categories, editor, help, tooltips and live switching; user content preserved.';
};

(window as any).previewHome = async () => {
  editor = false; complete = true; language = 'zh-CN';
  library = ['品牌发布影片', '阅读应用介绍', '季度数据回顾'].map((name, index) => ({name,path:'/demo/'+index,display:'/demo/'+index,film:true,lastOpened:Date.now()-index*86400000,modified:Date.now(),missing:false}));
  const previewRoot = createRoot(document.getElementById('root')!);
  await action(() => previewRoot.render(<PreferencesProvider><App /></PreferencesProvider>));
  await action(() => updateTasks(library.map((project, i) => ({ project, status: (['running', 'waiting', 'idle'] as const)[i] }))));
};

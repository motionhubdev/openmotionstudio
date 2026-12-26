// One Home window and one dedicated window per open editor. Work outlives the window that started it.

import { EditorBounds } from './editor-bounds';
import { taskDescription } from '../shared/i18n';
import { EditorTasks } from './editor-tasks';

import { studioFetch, useNetwork } from './network';
import './logging-startup';
import { StudioUpdates, downloads } from './updates';
import { createUpdateDownloader } from './installer-update';
import { BaseWindow, BrowserWindow, Menu, Notification, screen, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, webContents, session, shell, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, open as openFile, rm } from 'node:fs/promises';
import { MessageQueue } from './message-queue';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { BRIEF_FILES, CHANNELS, EVENTS, MAX_BRIEF, referenceVideo, type AgentKind, type StudioApi, type ChatItem, type Project, type ProjectTask, type SettingsTarget, projectTitle, type Reference } from '../shared/api';
import { keepFilmsInPlace, registerPreviewScheme, SCHEME, servePreview } from './film/preview';
import { allowSoftwareWebGL } from './film/stage';
import { startFilm } from './film/film';
import { type CarriedAsk, settlePlaybook, playbookInWorkspace, playbookSource } from './playbooks';
import { OMS_EXTENSION, filmFileQueue, filmFilesIn, takeProject } from './oms-file';
import { createInWorkspace, duplicateProject, folderName, forgetProject, inLibrary, openProject, projectAt, projectLibrary, projectPlaybook, rememberProject, renameProject } from './project';
import { restorePlaybookCatalog } from './playbook-catalog';
import { askCatalogue } from './models/catalogue';
import { providers, studioTranslator } from './providers';
import { answerNextSave, renamedExport, createWorkspace, ffmpegPath, onAgentsChanged, saveAgent, type WorkspaceHost } from './workspace';
import { addCheckedReferences, addReferences, checkReferenceFiles, findReference, REFERENCE_FILE_EXTENSIONS, referenceList } from './references';
import { respondMediaImport, withMediaChoices } from './media-import';
import { usageFile } from './usage';
import { WebContentsView } from 'electron';
import { log, logFailure } from './log';
import { ElectronPluginHost } from './plugins/host';
import { PluginInstalls, useInstalls } from './plugins/installs';
import { agentPlugin } from './plugins/registry';
import { usePluginHost } from './voice';
import { count, useStatistics } from './statistics';
import { mcpServers } from './mcp';
import { McpIcons } from './mcp-icons';
import type { McpServerView } from '../shared/api';
import { guardPermissions } from './permissions';

// Chromium's graphics backend is selected before app readiness and applies to
// every window: the UI and the film's preview (stills and exports are drawn in headless Chrome, ADR 0021).
if (process.env.OMS_RENDER_GPU === '1') {
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', process.platform === 'win32' ? 'd3d11' : process.platform === 'darwin' ? 'metal' : 'gl-egl');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
}

// Windows marks a window another app covers as hidden, and Chromium then draws none of its pages: the built-in browser
// would stop answering the agent whenever the person looks at another app (docs/tech/built-in-browser.md).
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

app.once('gpu-info-update', () => {
  const { gpu_compositing, rasterization, webgl } = app.getGPUFeatureStatus();
  log('graphics.status', { requested: process.env.OMS_RENDER_GPU === '1', gpu_compositing, rasterization, webgl });
});

type Workspace = ReturnType<typeof createWorkspace>;
interface Editor {
  project: Project;
  view: WebContentsView;
  workspace: Workspace;
  host: BaseWindow | null;
  closing?: boolean;
  /** A detached view can be settling a short write without any unread work. */
  background?: 'settling' | 'working';
  releasing?: boolean;
  previous?: ProjectTask;
  ready: Promise<void>;
  openedAt: number;
  /** What the person asked for when they created the project from Home, and the files that went with it, until its editor takes it. */
  brief: Awaited<ReturnType<StudioApi['takeBrief']>>;
}
const surfaces = new Map<number, Workspace>();
const editors = new Map<string, Editor>();
let mainWindow: BrowserWindow;
let homeWorkspace: Workspace;
let editorBounds: EditorBounds;
const inbox = new EditorTasks();
const notices = new Map<string, { path: string; notice: Notification }>();
const retiring = new Map<string, Promise<void>>();
let tray: Tray;
let quitting = false;
let quitReady = false;
let installingUpdate = false;
let pendingActions = 0;
let taskUpdate: NodeJS.Timeout | undefined;
const libraryFile = () => join(app.getPath('userData'), 'projects.json');
const icon = () => join(app.getAppPath(), 'resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const workspaceSettings = () => providers().workspace(join(app.getPath('documents'), 'OpenMotionStudio'));

/** An editor's project as its workspace has it now, with its film's title, else as it was opened. */
const shown = (entry: Editor): Project => entry.workspace.project() ?? entry.project;

function taskList(): ProjectTask[] {
  return inbox.list([...editors.values()].map((entry) => ({
    ...(entry.workspace.task() ?? entry.previous ?? {
      project: shown(entry), kind: 'work' as const, status: 'idle' as const,
      title: 'Ready to create', activity: 'Ready', startedAt: entry.openedAt, updatedAt: entry.openedAt,
    }),
    background: !entry.host || entry.host.isDestroyed() || !entry.host.isVisible(),
  })));
}

function changed(): void {
  if (quitting || taskUpdate) return;
  taskUpdate = setTimeout(() => {
    taskUpdate = undefined;
    if (quitting || mainWindow.isDestroyed()) return;
    for (const entry of editors.values()) {
      if (entry.background && entry.workspace.canRelease()) void releaseBackground(entry).catch(error => logFailure('editor.release', error));
    }
    const tasks = taskList();
    for (const id of surfaces.keys()) {
      const contents = id === mainWindow.webContents.id ? mainWindow.webContents
        : [...editors.values()].find((e) => e.view.webContents.id === id)?.view.webContents;
      if (contents && !contents.isDestroyed()) contents.send(EVENTS.tasks, tasks);
    }
    void showTasksInTray(tasks).catch((error) => logFailure('tray.update', error));
  }, 150);
}

/**
 * The tray, and the dock or launcher badge where the system has one, say how many tasks need the person and how many
 * run, in the interface's language; each project that needs them is one click away in the tray's menu.
 */
async function showTasksInTray(tasks: ProjectTask[]): Promise<void> {
  if (!tray || tray.isDestroyed()) return;
  const tr = await studioTranslator();
  const waiting = tasks.filter((task) => task.status === 'waiting');
  const running = tasks.filter((task) => task.status === 'running').length;
  tray.setToolTip(waiting.length || running
    ? `OpenMotionStudio · ${tr('{0} need attention · {1} running', { 0: waiting.length, 1: running })}`
    : 'OpenMotionStudio');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tr('Open Home'), click: showHome },
    ...(tasks.length ? [{ type: 'separator' as const }] : []),
    ...tasks.map(task => ({
      label: projectTitle(task.project).replaceAll('&', '&&') + ' · ' + taskDescription(task, tr),
      click: () => openFromSystem(task.project.path),
    })),
    { type: 'separator' },
    { label: tr('Quit OpenMotionStudio'), click: () => app.quit() },
  ]));
  if (process.platform === 'darwin') tray.setTitle(waiting.length ? String(waiting.length) : '');
  app.setBadgeCount(waiting.length);
}

function secure(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (url !== contents.getURL()) event.preventDefault();
  });
  keepFilmsInPlace(contents);
}

/** Where the interface is loaded from in development; in a packaged Studio, its files. */
const devServer = (): string | undefined => (app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL) || undefined;

async function loadUI(contents: WebContents): Promise<void> {
  const server = devServer();
  if (server) await contents.loadURL(server);
  else await contents.loadFile(join(__dirname, '../renderer/index.html'));
}

function fit(entry: Editor): void {
  if (!entry.host || entry.host.isDestroyed()) return;
  const [width = 960, height = 600] = entry.host.getContentSize();
  entry.view.setBounds({ x: 0, y: 0, width, height });
}

function detach(entry: Editor): void {
  entry.view.webContents.send(EVENTS.viewVisibility, false);
  if (entry.host && !entry.host.isDestroyed()) entry.host.contentView.removeChildView(entry.view);
  entry.view.setVisible(false);
  entry.host = null;
  entry.workspace.moved();
}

function front(host: BaseWindow): WebContents | null {
  if (host === mainWindow) return mainWindow.webContents;
  return [...editors.values()].find((entry) => entry.host === host)?.view.webContents ?? null;
}

/** What a Studio window shows stops playing (`viewVisibility` false). */
function silence(host: BaseWindow): void {
  const contents = front(host);
  if (contents && !contents.isDestroyed()) contents.send(EVENTS.viewVisibility, false);
}

/**
 * Nothing plays out of sight or behind another Studio window: a window hidden, minimised or left for another of the
 * Studio's stops what it shows (closing an editor's window detaches its view, which says the same).
 */
function quietWhenLeft(host: BaseWindow): void {
  host.on('hide', () => silence(host));
  host.on('minimize', () => silence(host));
  host.on('focus', () => {
    for (const other of [mainWindow, ...[...editors.values()].map((entry) => entry.host)]) {
      if (other && other !== host && !other.isDestroyed()) silence(other);
    }
  });
}

function showHome(): void {
  if (quitting || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(EVENTS.viewVisibility, true);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus(); mainWindow.webContents.focus();
}

/** Tells every Studio surface that app-wide state changed; settings events say whether another surface changed it. */
function broadcast(event: typeof EVENTS.preferences | typeof EVENTS.settings, from?: number): void {
  for (const id of surfaces.keys()) webContents.fromId(id)?.send(event, ...(from === undefined ? [] : [id !== from]));
}
// A check of the agents made behind a window that found them changed: every surface reads them again.
onAgentsChanged(() => broadcast(EVENTS.settings));
const SETTINGS_CHANNELS: string[] = [
  CHANNELS.saveProvider, CHANNELS.removeProvider, CHANNELS.activateProvider, CHANNELS.saveAgentSettings, CHANNELS.saveVoice, CHANNELS.removeVoice,
  CHANNELS.saveMyVoice, CHANNELS.removeMyVoice, CHANNELS.cloneVoice, CHANNELS.forgetClone, CHANNELS.forgetMyVoice, CHANNELS.installPlugin, CHANNELS.uninstallPlugin, CHANNELS.changeOfficialSkill, CHANNELS.saveSkill, CHANNELS.installSkill, CHANNELS.uninstallSkill, CHANNELS.saveSkillDraft, CHANNELS.saveMcpServer, CHANNELS.removeMcpServer, CHANNELS.signInMcpServer,
];

function isSettingsTarget(value: unknown): value is SettingsTarget {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, field]) =>
    key === 'models' || key === 'workspace' ? typeof field === 'boolean'
      : ['agent', 'voice', 'provider', 'maker'].includes(key) && typeof field === 'string');
}

function openFromSystem(path: string): void {
  void openKnown(path).catch(async error => {
    logFailure('editor.open', error);
    showHome();
    const tr = await studioTranslator();
    await dialog.showMessageBox(mainWindow, { type: 'error', message: tr('Could not open the project. Locate its folder in My projects.') });
  }).catch(error => logFailure('editor.open-notice', error));
}

async function notifyTask(task: ProjectTask): Promise<void> {
  const tr = await studioTranslator();
  const current = taskList().find(item => item.project.path === task.project.path);
  if (quitting || current?.status !== task.status || current.startedAt !== task.startedAt) return;
  const host = [...editors.values()].find(e => e.project.path === task.project.path)?.host;
  if (host?.isFocused()) return;
  host?.flashFrame(true);
  if (!Notification.isSupported()) return;
  const body = task.activity === 'Open the editor to continue browsing' ? tr('Open the editor to continue browsing')
    : task.status === 'waiting' ? tr('Open the project to answer or approve a request.')
    : task.status === 'failed' ? tr('Task failed. Open the project for details.')
    : task.kind === 'export' ? tr('Export complete. Open the project to view the result.')
    : tr('Task complete. Open the project to view the result.');
  const notice = new Notification({ title: projectTitle(task.project), body });
  const destination = { path: task.project.path, notice };
  notices.get(destination.path)?.notice.close();
  notices.set(destination.path, destination);
  notice.once('close', () => {
    if (notices.get(destination.path) === destination) notices.delete(destination.path);
  });
  notice.once('click', () => openFromSystem(destination.path));
  notice.on('failed', (_, error) => logFailure('task.notification', new Error(error)));
  notice.show();
}

/** A background task can end while its editor is detached. Never drop a draft created by the last response. */
async function releaseBackground(entry: Editor): Promise<void> {
  if (entry.releasing || entry.closing || installingUpdate || checkingQuit) return;
  entry.releasing = true;
  try {
    if (!await lockUpdateView(entry.view.webContents)) return;
    if (!entry.background || !entry.workspace.canRelease() || installingUpdate || quitting) {
      await unlockView(entry.view.webContents);
      return;
    }
    await retire(entry);
  } finally { entry.releasing = false; }
}

async function closeEditor(entry: Editor, window: BaseWindow): Promise<void> {
  const tr = await studioTranslator();
  const status = entry.workspace.task()?.status;
  const waiting = status === 'waiting';
  const running = status === 'running';
  if (waiting || (running && !(await providers().preferences()).editorBackgroundNoticeSeen)) {
    const answer = await dialog.showMessageBox(window, {
      type: 'info', title: projectTitle(shown(entry)),
      message: waiting ? tr('This project needs your input') : tr('Work will continue in the background'),
      detail: waiting ? tr('The task will wait for your response. Reopen it from My projects on Home.')
        : tr('Closing this window will not stop the task. Reopen it from My projects on Home.'),
      buttons: [waiting ? tr('Return to task') : tr('Cancel'), tr('Close window')], defaultId: waiting ? 0 : 1, cancelId: 0,
      ...(!waiting && { checkboxLabel: tr('Do not show again'), checkboxChecked: false }),
    });
    if (answer.response !== 1) return;
    if (!waiting && answer.checkboxChecked) await providers().savePreferences({ editorBackgroundNoticeSeen: true });
  }
  if (quitting || installingUpdate || window.isDestroyed()) return;
  if (entry.workspace.unsavedConversation() || entry.brief || !await lockUpdateView(entry.view.webContents)) {
    await dialog.showMessageBox(window, { type: 'warning', message: tr('This window has unsaved work.'),
      detail: tr('Save your changes or clear drafts before closing. If a save failed, keep this window open and copy the unsaved content first.') });
    return;
  }
  if (!waiting && entry.workspace.task()?.status === 'waiting') {
    await unlockView(entry.view.webContents);
    return closeEditor(entry, window);
  }
  entry.background = running || waiting || entry.workspace.task()?.status === 'running' ? 'working' : 'settling';
  if (entry.workspace.canRelease()) {
    await retire(entry);
    return;
  }
  editorBounds.remember(entry.project.path, window);
  detach(entry);
  window.destroy();
  await unlockView(entry.view.webContents);
  changed();
}

function openEditor(entry: Editor): void {
  if (quitting || installingUpdate) return;
  if (entry.host) {
    if (entry.host.isMinimized()) entry.host.restore();
    entry.host.show(); entry.host.focus(); entry.view.webContents.focus();
    return;
  }
  const { maximized, ...bounds } = editorBounds.forProject(entry.project.path);
  const window = new BaseWindow({ ...bounds, title: projectTitle(shown(entry)) + ' — OpenMotionStudio', icon: icon(), show: false });
  entry.host = window;
  entry.background = undefined;
  inbox.clear(entry.project.path);
  window.contentView.addChildView(entry.view);
  entry.view.setVisible(true); fit(entry); entry.workspace.moved();
  window.on('resize', () => fit(entry));
  quietWhenLeft(window);
  window.on('focus', () => {
    window.flashFrame(false);
    notices.get(entry.project.path)?.notice.close();
  });
  window.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    if (entry.closing || installingUpdate || checkingQuit) return;
    entry.closing = true;
    void closeEditor(entry, window).catch(error => logFailure('editor.close', error)).finally(() => { entry.closing = false; });
  });
  editorBounds.track(entry.project.path, window);
  if (maximized) window.maximize();
  window.show(); window.focus(); entry.view.webContents.focus(); changed();
}

async function editorFor(project: Project, brief: Editor['brief'] = null): Promise<Editor> {
  const resolved = await realpath(project.path);
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const leaving = retiring.get(key);
  if (leaving) await leaving;
  const existing = editors.get(key);
  if (existing) { await existing.ready; return existing; }
  const partition = `oms-project-${randomUUID()}`;
  const view = new WebContentsView({ webPreferences: {
    partition, preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true,
    nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required',
  } });
  let entry: Editor;
  const host: WorkspaceHost = {
    webContents: view.webContents,
    editor: () => entry?.host ?? null,
    window: () => entry?.host ?? mainWindow,
    isDestroyed: () => view.webContents.isDestroyed(),
    isVisible: () => !!entry?.host && !entry.host.isDestroyed() && entry.host.isVisible(),
    isMinimized: () => !!entry?.host?.isMinimized(),
    restore: () => entry?.host?.restore(),
    focus: () => openEditor(entry),
    setTitle: (title) => entry?.host?.setTitle(title),
  };
  const workspace = createWorkspace(host, () => {
    const task = entry?.workspace.task();
    if (entry?.background === 'settling' && task?.status === 'running') entry.background = 'working';
    if (!quitting && task && inbox.observe(task, !!entry.host?.isFocused())) {
      void notifyTask(task).catch(error => logFailure('task.notification', error));
    }
    changed();
  });
  entry = { project, view, workspace, host: null, ready: Promise.resolve(), openedAt: Date.now(), brief };
  editors.set(key, entry); surfaces.set(view.webContents.id, workspace);
  secure(view.webContents);
  servePreview(view.webContents.session, workspace.previewSource, workspace.exampleSource, workspace.historySource);
  guardPermissions(view.webContents.session, devServer());
  entry.ready = (async () => {
    await workspace.open(project);
    const result = inbox.result(project.path);
    if (result) {
      entry.previous = { ...result.task, project: shown(entry), restored: true, background: false };
      if (result.output) workspace.restoreExport(result.output);
    }
    await loadUI(view.webContents);
  })();
  try { await entry.ready; }
  catch (error) {
    editors.delete(key); surfaces.delete(view.webContents.id);
    await workspace.dispose();
    view.webContents.session.protocol.unhandle(SCHEME);
    view.webContents.close(); throw error;
  }
  changed(); return entry;
}

/** Ends a project's editor: its view and its own window close and its sessions stop serving; its files stay. */
async function retire(entry: Editor): Promise<void> {
  const key = [...editors].find(([, known]) => known === entry)?.[0];
  if (!key) return;
  editors.delete(key);
  surfaces.delete(entry.view.webContents.id);
  inbox.closed(entry.project.path, entry.workspace.task(), entry.background === 'working', entry.workspace.exportSnapshot());
  if (entry.host) {
    const window = entry.host;
    editorBounds.remember(entry.project.path, window);
    detach(entry);
    window.destroy();
  }
  const disposing = entry.workspace.dispose();
  retiring.set(key, disposing);
  try { await disposing; }
  finally {
    retiring.delete(key);
    entry.view.webContents.session.protocol.unhandle(SCHEME);
    entry.view.webContents.close();
    changed();
  }
}

/**
 * Renames a project's folder. An open project's editor is retired first, since its watcher and its agent hold the
 * folder, and opens again on the renamed folder where it was; a project with a task running is refused.
 */
async function renameKnown(path: string, name: unknown): Promise<void> {
  const entry = [...editors.values()].find((e) => e.project.path === path);
  if (entry?.workspace.busy()) throw new Error('Finish or stop the current task before renaming the project.');
  if (entry) {
    if (entry.closing || entry.releasing || !await lockUpdateView(entry.view.webContents)) throw new Error('Save or discard your changes before renaming the project.');
    if (!entry.workspace.canRelease()) {
      await unlockView(entry.view.webContents);
      throw new Error('Finish or stop the current task before renaming the project.');
    }
  }
  const shown = !!entry && !!entry.host;
  if (entry) await retire(entry);
  let project;
  try {
    const data = app.getPath('userData');
    await MessageQueue.assertDestination(data, path, join(dirname(path), folderName(name)));
    project = await renameProject(path, name);
    try { await MessageQueue.rename(data, path, project.path); }
    catch (error) {
      await renameProject(project.path, basename(path));
      throw error;
    }
  } catch (error) {
    if (shown) {
      // The editor comes back on the folder as it was, so a refused name loses nothing.
      const back = await editorFor(projectAt(path));
      openEditor(back);
    }
    throw error;
  }
  await forgetProject(libraryFile(), path);
  await rememberProject(libraryFile(), project);
  editorBounds.rename(path, project.path);
  const output = inbox.result(path)?.output;
  inbox.rename(path, project, output ? renamedExport(output, project) : null);
  const destination = notices.get(path);
  if (destination) {
    notices.delete(path);
    destination.path = project.path;
    notices.set(project.path, destination);
  }
  changed();
  if (!shown) return;
  const renamed = await editorFor(project);
  openEditor(renamed);
}

async function openKnown(path: unknown): Promise<void> {
  if (quitting || checkingQuit || installingUpdate) return;
  pendingActions++;
  try {
    await openKnownProject(path);
  } finally {
    pendingActions--;
  }
}

async function openKnownProject(path: unknown): Promise<void> {
  if (typeof path !== 'string') throw new Error('Choose a project to open.');
  const known = [...editors.values()].find((e) => e.project.path === path);
  if (!known && !(await inLibrary(libraryFile(), path))) throw new Error('That project is not in your library.');
  if (!known) await settleProjectPlaybook(path, mainWindow);
  if (known) await rememberProject(libraryFile(), shown(known));
  const entry = await editorFor(known?.project ?? await openProject(path));
  openEditor(entry);
}

/**
 * Keeps an opened or imported project's playbook in My playbooks (settlePlaybook, ADR 0056) and says what that did:
 * asking first before it installs the playbook a film file carries, or updates the person's to a newer one it carries.
 * A film whose playbook is not here is said only on `imported`, as opening it again changes nothing. A failure is
 * said too, and the project still opens.
 */
async function settleProjectPlaybook(dir: string, host: BaseWindow, imported = false): Promise<void> {
  const tr = await studioTranslator();
  let askedAlready = false;
  const ask: CarriedAsk = async (asked) => {
    askedAlready = true;
    const answer = await dialog.showMessageBox(host, asked.action === 'link'
      ? {
          type: 'question', title: 'OpenMotionStudio',
          message: tr('Link this film to “{0}” on this computer?', { 0: asked.name }),
          detail: tr('Linking lets this film’s agent receive the playbook and summaries of earlier films in this series, and read their files. Open separately to share none of these.'),
          buttons: [tr('Open separately'), tr('Link to series')], defaultId: 0, cancelId: 0,
        }
      : asked.action === 'install'
      ? {
          type: 'warning', title: 'OpenMotionStudio',
          message: tr('This film carries the playbook “{0}”', { 0: asked.name }),
          detail: tr('Install it into My playbooks only if you trust whoever sent the film: a playbook holds code the Studio runs in its preview and export, and a PLAYBOOK.md every agent of its films is given, which can direct the agent’s commands. Installing also links this film: its agent can receive summaries and read files of other films in the series. Without it, the film opens separately.'),
          buttons: [tr('Not now'), tr('Install')], defaultId: 0, cancelId: 0,
        }
      : {
          type: 'warning', title: 'OpenMotionStudio',
          message: tr('Update “{0}” to the version this film carries?', { 0: asked.name }),
          detail: tr('Yours is version {0}; the film carries version {1}. Update only if you trust whoever sent the film: its playbook holds code the Studio runs and words every agent of its films is given. The one you have now is kept among its versions, to go back to.', { 0: asked.here, 1: asked.incoming }),
          buttons: [tr('Keep mine'), tr('Update')], defaultId: 0, cancelId: 0,
        });
    return answer.response === 1;
  };
  try {
    const settled = await settlePlaybook(dir, ask, undefined, app.getVersion(), imported);
    if (!settled || ('waiting' in settled && (!imported || askedAlready))) return;
    await dialog.showMessageBox(host, 'imported' in settled
      ? { type: 'info', title: 'OpenMotionStudio', message: tr('Imported the playbook “{0}” into My playbooks', { 0: settled.imported }), detail: tr('This project was made from it. A film only uses playbooks kept in My playbooks.') }
      : 'updated' in settled
        ? { type: 'info', title: 'OpenMotionStudio', message: tr('Updated the playbook “{0}”', { 0: settled.updated }) }
        : { type: 'info', title: 'OpenMotionStudio', message: tr('This film is not linked to “{0}”', { 0: settled.waiting }), detail: tr('This film opens separately. You can link it when you reopen it with the playbook available.') });
  } catch (error) {
    logFailure('playbook.settle', error);
    // Never open a picked folder with an untrusted link if detaching it failed.
    if (imported && (await projectPlaybook(dir))?.folder) throw error;
    await dialog.showMessageBox(host, { type: 'warning', title: 'OpenMotionStudio', message: tr('Could not bring in the playbook this project was made from'), detail: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * Opens a film file the system handed the Studio (a double-click, Open with, a drop on the Dock) as Home's Import does:
 * taken into a new project in the workspace and opened. What goes wrong is said in a message box, since no view asked.
 */
async function openFilmFile(file: string): Promise<void> {
  if (quitting || checkingQuit || installingUpdate) return;
  pendingActions++;
  try {
    const project = await takeProject(file, (await workspaceSettings()).path);
    await settleProjectPlaybook(project.path, mainWindow, true);
    openEditor(await editorFor(project));
  } catch (error) {
    logFailure('film-file.open', error);
    const tr = await studioTranslator();
    showHome();
    await dialog.showMessageBox(mainWindow, {
      type: 'error', title: 'OpenMotionStudio', message: tr('Could not open the film file'),
      detail: `${basename(file)}\n${error instanceof Error ? error.message : String(error)}`,
    });
  } finally {
    pendingActions--;
  }
}
const filmFiles = filmFileQueue(openFilmFile, (error) => logFailure('film-file.open', error));

async function createMain(): Promise<void> {
  const partition = `oms-home-${randomUUID()}`;
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 600, show: false,
    title: 'OpenMotionStudio', icon: icon(),
    // On a Mac the window has no title bar: its buttons sit over each page's top bar (styles.css leaves them room).
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
    webPreferences: { partition, preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  homeWorkspace = createWorkspace(mainWindow, changed);
  surfaces.set(mainWindow.webContents.id, homeWorkspace);
  secure(mainWindow.webContents);
  servePreview(mainWindow.webContents.session, homeWorkspace.previewSource, homeWorkspace.exampleSource);
  guardPermissions(mainWindow.webContents.session, devServer());
  let explainingClose = false;
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (explainingClose || checkingQuit || installingUpdate) return;
    explainingClose = true;
    void (async () => {
      if (!(await providers().preferences()).backgroundNoticeSeen) {
        const tr = await studioTranslator();
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'info', title: 'OpenMotionStudio', message: tr('Keep OpenMotionStudio running in the background?'),
          detail: tr('Closing Home leaves editors and tasks running. Reopen Home from the tray or the app icon.'),
          buttons: [tr('Keep in background'), tr('Keep window open')], defaultId: 0, cancelId: 1,
          checkboxLabel: tr('Do not show again'), checkboxChecked: true,
        });
        if (result.response !== 0) return;
        if (result.checkboxChecked) await providers().savePreferences({backgroundNoticeSeen:true});
      }
      mainWindow.hide(); changed();
    })().catch(error => { logFailure('window.close', error); }).finally(() => { explainingClose = false; });
  });
  quietWhenLeft(mainWindow);
  mainWindow.once('ready-to-show', showHome);
  tray = new Tray(nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icon.png')).resize({ width: 20, height: 20 }));
  await showTasksInTray([]);
  tray.on('double-click', showHome);
  if (process.platform !== 'darwin') tray.on('click', showHome);
  await loadUI(mainWindow.webContents);
}

async function lockUpdateView(contents: WebContents): Promise<boolean> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      contents.executeJavaScript('window.studioUpdateLock?.(true) === true') as Promise<boolean>,
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 2000); }),
    ]);
    // A slow renderer can still run the queued lock after the timeout. Queue the matching unlock behind it.
    if (result === null) void unlockView(contents).catch(error => logFailure('window.unlock', error));
    return result === true;
  } catch (error) {
    logFailure('window.lock', error);
    return false;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function unlockView(contents: WebContents): Promise<void> {
  if (!contents.isDestroyed()) await contents.executeJavaScript('window.studioUpdateLock?.(false)');
}

let checkingQuit = false;
async function requestQuit(): Promise<void> {
  if (checkingQuit || quitting || installingUpdate) return;
  checkingQuit = true;
  for (const workspace of surfaces.values()) workspace.holdDispatch(true);
  const frozen: WebContents[] = [];
  try {
    const tr = await studioTranslator();
    const changingProjects = () => pendingActions > 0 || [...editors.values()].some(entry => entry.closing || entry.releasing || entry.brief);
    const defer = () => dialog.showMessageBox({ type: 'info', message: tr('A window or file operation is still in progress. Wait for it to finish, then quit again.') });
    if (changingProjects()) { await defer(); return; }
    // Freeze all windows before counting tasks; a confirmation for one editor must not silently stop work begun in another.
    const drafts = new Set<Workspace>();
    for (const [id, workspace] of surfaces) {
      const contents = webContents.fromId(id);
      if (!contents || contents.isDestroyed()) continue;
      frozen.push(contents);
      if (await contents.executeJavaScript(`document.body.inert = true; !!document.querySelector('[data-update-draft="true"]')`)) drafts.add(workspace);
    }
    const active = () => taskList().filter(task => task.status === 'running' || task.status === 'waiting');
    const tasks = active();
    const waiting = tasks.filter(task => task.status === 'waiting').length;
    if (tasks.length) {
      const answer = await dialog.showMessageBox({
        type: 'warning', title: 'OpenMotionStudio', message: tr('Stop active tasks and quit?'),
        detail: tr('Running: {0}. Waiting for input: {1}. Quitting stops these tasks.', { 0: tasks.length - waiting, 1: waiting }),
        buttons: [tr('Cancel'), tr('Stop tasks and quit')], defaultId: 0, cancelId: 0,
      });
      if (answer.response !== 1) return;
    }
    for (const workspace of surfaces.values()) {
      if (!workspace.unsavedConversation() && !drafts.has(workspace)) continue;
      const entry = [...editors.values()].find(item => item.workspace === workspace);
      if (entry) openEditor(entry); else showHome();
      const answer = await dialog.showMessageBox(entry?.host ?? mainWindow, { type: 'warning', message: tr('This window has unsaved work.'),
        detail: tr('Quitting will discard unsaved changes in this window.'), buttons: [tr('Cancel'), tr('Discard and quit')], defaultId: 0, cancelId: 0 });
      if (answer.response !== 1) return;
    }
    if (changingProjects() || active().some(next => !tasks.some(t => t.project.path === next.project.path && t.startedAt === next.startedAt))) {
      await defer(); return;
    }
    await shutdown(() => app.quit());
  } finally {
    checkingQuit = false;
    if (!quitting) {
      for (const workspace of surfaces.values()) workspace.holdDispatch(false);
      for (const contents of frozen) void unlockView(contents).catch(error => logFailure('quit.unlock', error));
      changed();
    }
  }
}

async function shutdown(exit: () => void): Promise<void> {
  quitting = true;
  if (taskUpdate) clearTimeout(taskUpdate);
  try {
    await editorBounds?.flush();
    await Promise.allSettled(retiring.values());
    await Promise.allSettled([homeWorkspace, ...[...editors.values()].map(e => e.workspace)].filter(Boolean).map(w => w.dispose()));
    for (const entry of editors.values()) {
      const window = entry.host;
      detach(entry);
      if (window && !window.isDestroyed()) window.destroy();
      entry.view.webContents.session.protocol.unhandle(SCHEME);
      entry.view.webContents.close();
    }
    tray?.destroy();
    pluginHost.closeAll();
    // A local MCP server's program ends with the Studio (ADR 0033).
    await mcpServers().close();
  } catch (error) {
    logFailure('app.shutdown', error);
  }
  quitReady = true;
  try { exit(); }
  catch (error) {
    logFailure('app.relaunch', error);
    app.quit();
  }
}

/**
 * A dev build's control server (dev-control.ts, ADR 0023). Every call runs `window.studio` in Home or in the project's
 * editor view, as a click there does, through the same bridge, router and handlers; only an export's save dialog is
 * answered for it. Logged by name, never by its words.
 */
async function startControl(): Promise<void> {
  const { startDevControl } = await import('./dev-control');
  const inView = <T>(contents: WebContents, name: string, ...args: unknown[]): Promise<T> =>
    contents.executeJavaScript(`window.studio.${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`, true) as Promise<T>;
  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
  /** The editor of the project at `path`: the one open, else the library's project opened as the UI's Open does. */
  const editorOf = async (path: unknown): Promise<Editor> => {
    if (typeof path !== 'string' || !path) throw new Error('Name a project folder (project).');
    const key = async () => {
      const resolved = await realpath(path).catch(() => path);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    if (!editors.has(await key())) await openKnown(path);
    const entry = editors.get(await key());
    if (!entry) throw new Error('That project is not in your library.');
    await entry.ready;
    return entry;
  };
  /** Until a task begun at or after `since` has started; the turn's own promise, if it ends or fails first, decides. */
  const started = async (entry: Editor, since: number, sent: Promise<unknown>): Promise<void> => {
    let settled = false;
    const ended = sent.finally(() => (settled = true));
    while (!settled && !((entry.workspace.task()?.startedAt ?? 0) >= since)) await sleep(100);
    if (settled) await ended;
  };
  const turnLog = async (entry: Editor) => {
    const lines = (await readFile(usageFile(entry.project.path), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);
    return lines.length ? (JSON.parse(lines[lines.length - 1]!) as unknown) : null;
  };
  const saveTo = (file: unknown, extension: string): string => {
    if (typeof file !== 'string' || !isAbsolute(file) || !file.toLowerCase().endsWith(extension)) throw new Error(`Name an absolute path ending in ${extension} (file).`);
    return file;
  };
  const calls: Record<string, (input: Record<string, unknown>) => Promise<unknown>> = {
    async status() {
      return {
        projects: await projectLibrary(libraryFile()),
        tasks: taskList(),
        open: [...editors.values()].map((entry) => ({ project: entry.project.path, ...entry.workspace.state() })),
      };
    },
    async new({ brief, agent }) {
      const since = Date.now();
      await inView(mainWindow.webContents, 'createProject', brief, agent);
      const entry = [...editors.values()].sort((a, b) => b.openedAt - a.openedAt)[0];
      if (!entry || entry.openedAt < since) throw new Error('No project was created.');
      return { project: entry.project.path, since };
    },
    async say({ project, text, reference }) {
      const entry = await editorOf(project);
      // a reference video named by its file's name rides with the message, as one picked in the composer does
      const refs: Reference[] = [];
      if (reference !== undefined) {
        const video = findReference(await referenceList(entry.project.path), String(reference));
        if (!video) throw new Error(`The project has no reference named ${reference}.`);
        refs.push(referenceVideo(video));
      }
      const since = Date.now();
      const sent = inView(entry.view.webContents, 'sendMessage', text, [], refs, 0);
      sent.catch((error) => logFailure('dev-control.say', error));
      await started(entry, since, sent);
      return { project: entry.project.path, since };
    },
    async wait({ project, since, timeout = 3600 }) {
      const entry = await editorOf(project);
      const from = typeof since === 'number' ? since : 0;
      const until = Date.now() + Number(timeout) * 1000;
      for (;;) {
        const task = entry.workspace.task();
        if (task && task.startedAt >= from && task.status !== 'running') break;
        if (Date.now() > until) throw new Error(`No turn begun since then ended in ${timeout} s.`);
        await sleep(500);
      }
      const task = entry.workspace.task()!;
      const { items } = await inView<{ items: ChatItem[] }>(entry.view.webContents, 'conversation');
      const reply = [...items].reverse().find((item) => item.kind === 'assistant') as { text: string } | undefined;
      return { status: task.status, activity: task.activity, seconds: (task.updatedAt - task.startedAt) / 1000, reply: reply?.text ?? null, usage: await turnLog(entry) };
    },
    /** Adds a video to the project's references, as a drop on its window does. */
    async reference({ project, file }) {
      const entry = await editorOf(project);
      if (typeof file !== 'string' || !isAbsolute(file)) throw new Error('Name an absolute path to a video (file).');
      return addReferences(entry.project.path, ffmpegPath(), [file]);
    },
    async voice({ project }) {
      return inView((await editorOf(project)).view.webContents, 'voiceFilm');
    },
    async export({ project, file }) {
      const entry = await editorOf(project);
      answerNextSave(saveTo(file, '.mp4'));
      return inView(entry.view.webContents, 'exportFilm');
    },
    async pack({ project, file }) {
      const entry = await editorOf(project);
      answerNextSave(saveTo(file, OMS_EXTENSION));
      return inView(entry.view.webContents, 'exportFilmFile');
    },
  };
  const control = await startDevControl(join(app.getPath('userData'), 'dev-control.json'), async (name, input) => {
    const run = Object.hasOwn(calls, name) ? calls[name] : undefined;
    if (!run) throw new Error(`There is no call ${name}: ${Object.keys(calls).join(', ')}.`);
    const begun = Date.now();
    try {
      const result = await run(input);
      log('dev-control.call', { call: name, project: typeof input.project === 'string' ? input.project : undefined, elapsedMs: Date.now() - begun });
      return result;
    } catch (error) {
      logFailure('dev-control.failed', error, { call: name, elapsedMs: Date.now() - begun });
      throw error;
    }
  });
  app.once('will-quit', () => control.close());
  console.error(`OpenMotionStudio dev control: ${join(app.getPath('userData'), 'dev-control.json')} (OMS_STUDIO_CONTROL=0 turns it off).`);
}

registerPreviewScheme();
// The Studio's plugins (ADR 0028, 0029): its catalogue in its resources, installed into userData when the app is ready,
// each code plugin run in its own sandboxed page when first called (plugins/host.ts).
const pluginDir = join(app.getAppPath(), 'resources', 'plugins');
const pluginHost = new ElectronPluginHost(pluginDir, (line) => log('plugins.page', { line }));
usePluginHost(pluginHost);
allowSoftwareWebGL();
const primary = app.requestSingleInstanceLock();
if (!primary) {
  // The Studio is already running, perhaps with no window: closing its window leaves it in the tray (ADR 0014). This
  // launch hands over to it, which brings its window forward; said where a launch from a terminal (`pnpm dev`) shows it,
  // since the one running may be an older build.
  console.error('OpenMotionStudio is already running (closing its window leaves it in the tray), so this launch brought its window forward and quit. To start this one instead, quit it first: Quit OpenMotionStudio in its tray menu.');
  app.quit();
} else {
  // A film file opened while the Studio runs comes as a second launch's argument (Windows, Linux) or as open-file
  // (macOS, which also sends a cold start's that way, before ready); one from a cold start is in this launch's own.
  filmFiles.add(filmFilesIn(process.argv.slice(1), process.cwd()));
  app.on('open-file', (event, path) => { event.preventDefault(); filmFiles.add([path]); });
  app.on('second-instance', (_event, argv, cwd) => {
    filmFiles.add(filmFilesIn(argv.slice(1), cwd));
    void app.whenReady().then(() => { if (mainWindow) showHome(); });
  });
  app.on('before-quit', event => {
    if (quitReady) return;
    event.preventDefault();
    void requestQuit().catch(error => logFailure('app.quit', error));
  });
  void app.whenReady().then(async () => {
    useNetwork(session.fromPartition('oms-network', { cache: false }));
    // The plugins, before anything asks for one: the Studio's own made current, the installed ones checked and run with.
    const installs = new PluginInstalls(pluginDir, join(app.getPath('userData'), 'plugins'), log);
    installs.start();
    useInstalls(installs);
    // The catalogue's models, asked of openmotion.studio now so Settings has them (ADR 0044); a failure is said there.
    void askCatalogue();
    await restorePlaybookCatalog(app.getPath('userData'));
    // Anonymous usage statistics (ADR 0025): a packaged build alone, and only while the person shares them.
    useStatistics({
      enabled: async () => app.isPackaged && (await providers().preferences()).shareUsageStatistics !== false,
      id: () => providers().statisticsId(),
      send: studioFetch,
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      locale: () => app.getLocale(),
    });
    count({ event: 'app_started' });
    const icons = new McpIcons(join(app.getPath('userData'), 'mcp-icons'));
    function loadIcon(endpoint: string, sources: string[] = [], enabled = true) {
      void icons.load(endpoint, sources, enabled).then(url => {
        if (url && !quitting && !mainWindow.isDestroyed()) mainWindow.webContents.send(EVENTS.mcpIcon, { endpoint, url });
      }).catch(error => logFailure('mcp.icon', error));
    }
    mcpServers().onIcons = loadIcon;
    const updates = new StudioUpdates(app.getVersion(), studioFetch, state => {
      for (const id of surfaces.keys()) webContents.fromId(id)?.send(EVENTS.update, state);
    }, await createUpdateDownloader());
    async function installUpdate(): Promise<string | null> {
      if (checkingQuit || installingUpdate || updates.state.status !== 'ready') return null;
      installingUpdate = true;
      const views: WebContents[] = [];
      try {
        const busy = [...editors.values()].find(entry => entry.closing || entry.releasing || entry.brief || !entry.workspace.canRelease());
        if (busy) return projectTitle(shown(busy));
        if (pendingActions || !homeWorkspace.canRelease()) {
          log('updates.restart-deferred', { reason: 'work', pendingActions });
          return 'OpenMotionStudio';
        }
        for (const [id, workspace] of surfaces) {
          const contents = webContents.fromId(id);
          const name = workspace.project()?.name ?? 'OpenMotionStudio';
          if (!contents || contents.isDestroyed()) return name;
          views.push(contents);
          if (!await lockUpdateView(contents)) {
            log('updates.restart-deferred', { reason: 'view' });
            return name;
          }
        }
        const running = [...editors.values()].find(entry => entry.closing || entry.releasing || entry.brief || !entry.workspace.canRelease());
        if (running) return projectTitle(shown(running));
        if (!homeWorkspace.canRelease()) return 'OpenMotionStudio';
        const restart = await updates.prepareInstall();
        await shutdown(restart);
        return null;
      } finally {
        if (!quitting) {
          for (const contents of views) {
            if (!contents.isDestroyed()) void unlockView(contents).catch(error => logFailure('update.unlock', error));
          }
          installingUpdate = false;
        }
      }
    }
    for (const channel of Object.values(CHANNELS)) ipcMain.handle(channel, async (event, ...args) => {
      const started = Date.now();
      let tracked = false;
      try {
        const workspace = surfaces.get(event.sender.id);
        if (quitting || !workspace || event.senderFrame !== event.sender.mainFrame) throw new Error('This view cannot call the Studio.');
        const entry = [...editors.values()].find(e => e.view.webContents.id === event.sender.id);
        if (channel === CHANNELS.updateStatus) return updates.state;
        if (channel === CHANNELS.respondMediaImport) return respondMediaImport(event.sender, args[0], args[1]);
        if (channel === CHANNELS.installUpdate) return await installUpdate();
        if (installingUpdate) throw new Error('An update restart is in progress.');
        if (channel === CHANNELS.checkForUpdates) return updates.check();
        if (checkingQuit && ([CHANNELS.openProject, CHANNELS.openRecent, CHANNELS.openTask, CHANNELS.createProject, CHANNELS.newFromPlaybook, CHANNELS.libraryAction, CHANNELS.showHome, CHANNELS.changeQueue, CHANNELS.sendMessage, CHANNELS.steerAgent] as string[]).includes(channel)) throw new Error('Finish the quit dialog first.');
        pendingActions++;
        tracked = true;
        if (channel === CHANNELS.dismissUpdate) return updates.dismiss(args[0]);
        if (channel === CHANNELS.openUpdateDownload) return shell.openExternal(downloads);
        if (channel === CHANNELS.projectLibrary) return projectLibrary(libraryFile());
        if (channel === CHANNELS.validateWorkspace) {
          const { path } = await workspaceSettings();
          await mkdir(path, { recursive: true });
          const probe = join(path, `.studio-write-check-${randomUUID()}`);
          const handle = await openFile(probe, 'wx');
          try { await handle.close(); } finally { await rm(probe, { force: true }); }
          return;
        }
        if (channel === CHANNELS.libraryAction) {
          const [path, action] = args;
          if (typeof path !== 'string' || !(await inLibrary(libraryFile(), path))) throw new Error('That project is not in your library.');
          if (action === 'remove') {
            if ([...editors.values()].some(editor => editor.project.path === path)) throw new Error('Close the editor and finish its tasks before removing this project from the list.');
            await forgetProject(libraryFile(), path);
            inbox.clear(path); notices.get(path)?.notice.close(); changed();
          }
          else if (action === 'rename') await renameKnown(path, args[2]);
          else if (action === 'duplicate') {
            const copy = await duplicateProject(path);
            await rememberProject(libraryFile(), copy);
            openEditor(await editorFor(copy));
          }
          else if (action === 'show') { const error = await shell.openPath(path); if (error) throw new Error(error); }
          else if (action === 'locate') {
            const result = await dialog.showOpenDialog(entry?.host ?? mainWindow, { properties: ['openDirectory'], title: (await studioTranslator())('Locate project folder') });
            if (!result.canceled && result.filePaths[0]) {
              const next = await openProject(result.filePaths[0]);
              await rememberProject(libraryFile(), next);
              if (next.path !== path) await forgetProject(libraryFile(), path);
            }
          } else throw new Error('Invalid library action.');
          return;
        }
        if (channel === CHANNELS.preferences) return await providers().preferences();
        if (channel === CHANNELS.savePreferences) {
          const next = await providers().savePreferences(args[0]);
          nativeTheme.themeSource = next.theme;
          broadcast(EVENTS.preferences);
          changed(); // the tray speaks the interface's language
          return next;
        }
        if (channel === CHANNELS.systemStartup || channel === CHANNELS.setSystemStartup) {
          const supported = app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin');
          if (channel === CHANNELS.setSystemStartup) {
            if (typeof args[0] !== 'boolean') throw new Error('Invalid startup setting.');
            if (!supported) throw new Error('Launch at login is available in installed Windows and macOS builds.');
            app.setLoginItemSettings({ openAtLogin: args[0] });
          }
          const enabled = supported && app.getLoginItemSettings().openAtLogin;
          if (channel === CHANNELS.setSystemStartup && enabled !== args[0]) throw new Error('The operating system did not apply the startup setting. Check your system login items.');
          if (channel === CHANNELS.setSystemStartup) broadcast(EVENTS.preferences);
          return { supported, enabled };
        }
        if (channel === CHANNELS.showLogs) {
          const error = await shell.openPath(app.getPath('logs'));
          if (error) throw new Error(error);
          return;
        }
        if (channel === CHANNELS.workspace) return await workspaceSettings();
        if (channel === CHANNELS.chooseWorkspace) {
          const tr = await studioTranslator();
          const result = await dialog.showOpenDialog(entry?.host ?? mainWindow, {
            title: tr('Choose your workspace folder'), buttonLabel: tr('Use workspace'),
            defaultPath: (await workspaceSettings()).path, properties: ['openDirectory', 'createDirectory'],
          });
          if (result.canceled || !result.filePaths[0]) return null;
          await mkdir(result.filePaths[0], { recursive: true });
          const next = await providers().setWorkspace(await realpath(result.filePaths[0]));
          broadcast(EVENTS.settings, event.sender.id);
          return next;
        }
        if (channel === CHANNELS.chooseFiles) {
          const t = await studioTranslator();
          const host = entry?.host ?? mainWindow;
          const title = t('Reference videos, images, fonts and sounds');
          const result = await dialog.showOpenDialog(host, {
            title,
            properties: ['openFile', 'multiSelections'],
            filters: [{ name: title, extensions: REFERENCE_FILE_EXTENSIONS }],
          });
          return result.canceled ? [] : result.filePaths.slice(0, BRIEF_FILES).map((path) => ({ path, name: basename(path) }));
        }
        if (channel === CHANNELS.takeBrief) {
          const brief = entry?.brief ?? null;
          if (entry) entry.brief = null;
          return brief;
        }
        if (channel === CHANNELS.tasks) return taskList();
        if (channel === CHANNELS.openTask) return await openKnown(args[0]);
        if (channel === CHANNELS.showHome) {
          if (args[0] !== undefined && !isSettingsTarget(args[0])) throw new Error('Invalid settings destination.');
          showHome();
          if (args[0] !== undefined) mainWindow.webContents.send(EVENTS.showSettings, args[0]);
          return;
        }
        if ([CHANNELS.openProject, CHANNELS.createProject, CHANNELS.openRecent, CHANNELS.newFromPlaybook].includes(channel as never)) {
          let project: Project;
          let brief: Editor['brief'] = null;
          if (channel === CHANNELS.openRecent) { await openKnown(args[0]); count({ event: 'project_opened', how: 'recent' }); return; }
          if (channel === CHANNELS.newFromPlaybook) project = await playbookInWorkspace((await workspaceSettings()).path, playbookSource(args[0]));
          else if (channel === CHANNELS.createProject) {
            if (args[0] !== undefined) {
              if (typeof args[0] !== 'string' || !args[0].trim() || args[0].length > MAX_BRIEF) throw new Error('Describe the film in a few words.');
              brief = { text: args[0].trim(), references: [] };
            }
            const agent = args[1] as AgentKind | undefined;
            if (agent !== undefined && agent !== 'built-in' && !agentPlugin(agent)) throw new Error('Choose an agent.');
            const files = args[2] ?? [];
            if (!Array.isArray(files) || files.length > BRIEF_FILES || !files.every((file) =>
              file instanceof Uint8Array || (typeof file === 'string' && isAbsolute(file))))
              throw new Error(`Add up to ${BRIEF_FILES} files from your computer.`);
            if (files.length && !brief) throw new Error('Describe the film in a few words.');
            // Validate the entire batch before creating a project, including clipboard images without paths.
            const checked = files.length ? await checkReferenceFiles(ffmpegPath(), files.map((file: string | Uint8Array) =>
              typeof file === 'string' ? file : Buffer.from(file.buffer, file.byteOffset, file.byteLength))) : [];
            const result = await withMediaChoices(event.sender, ffmpegPath(), checked, async selected => {
              // Never submit a brief with every attachment cancelled.
              if (checked.length && !selected.length) return null;
              const created = await createInWorkspace((await workspaceSettings()).path, { brief: brief?.text });
              await startFilm(created.path);
              if (brief && selected.length) {
                brief.references = (await addCheckedReferences(created.path, ffmpegPath(), selected)).references;
              }
              return created;
            });
            if (!result) return;
            project = result;
            // The agent picked under Home's prompt is the project's from its first message, the brief's.
            if (agent) {
              await saveAgent(project.path, { kind: agent, items: [] });
              await providers().saveLastAgent(agent);
            }
            project = projectAt(project.path);
          } else {
            // A folder or a film file. Only macOS's dialog picks either, so elsewhere a folder is picked by its film.tsx.
            const t = await studioTranslator();
            const result = await dialog.showOpenDialog(entry?.host ?? mainWindow, {
              title: t('Import a project'),
              properties: process.platform === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile'],
              filters: [{ name: t('Project folder (film.tsx) or film file'), extensions: [OMS_EXTENSION.slice(1), 'tsx'] }],
            });
            if (result.canceled || !result.filePaths[0]) return;
            project = await takeProject(result.filePaths[0], (await workspaceSettings()).path);
            await settleProjectPlaybook(project.path, entry?.host ?? mainWindow, true);
          }
          openEditor(await editorFor(project, brief));
          count({ event: 'project_opened', how: channel === CHANNELS.newFromPlaybook ? 'example' : channel === CHANNELS.createProject ? 'create' : 'open' });
          return;
        }
        const handler = workspace.handlers.get(channel);
        if (!handler) throw new Error('This Studio action is not available.');
        // Workspace operations have their own lifetime, including tasks which Quit must ask about rather than block on.
        pendingActions--;
        tracked = false;
        const result = await handler(event, ...args);
        if (!entry && (channel === CHANNELS.mcpServers || channel === CHANNELS.saveMcpServer || channel === CHANNELS.signInMcpServer)) {
          for (const server of result as McpServerView[]) {
            if (!server.catalogue && server.transport === 'http') loadIcon(server.url, [], server.enabled);
          }
        }
        if (SETTINGS_CHANNELS.includes(channel)) broadcast(EVENTS.settings, event.sender.id);
        return result;
      } catch (error) {
        logFailure('ipc.failed', error, { channel, elapsedMs: Date.now() - started });
        throw error;
      } finally {
        if (tracked) pendingActions--;
      }
    });
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' }, { role: 'windowMenu' },
    ]) : null);
    // The theme chosen is the one every page's prefers-color-scheme answers, so a window opening paints in it from
    // its first frame instead of the system's until its preferences arrive. Unread, the system's stands.
    try { nativeTheme.themeSource = (await providers().preferences()).theme; } catch (error) { logFailure('theme.read', error); }
    editorBounds = await EditorBounds.load(app.getPath('userData'), screen, error => logFailure('editor.bounds', error));
    await createMain();
    filmFiles.start();
    // A dev build's control (ADR 0023): absent from the bundle a released Studio ships (electron.vite.config.mts).
    if (import.meta.env.OMS_DEV_CONTROL && !app.isPackaged && process.env.OMS_STUDIO_CONTROL !== '0') await startControl();
    if (app.isPackaged) {
      const check = async () => {
        if (quitting || installingUpdate) return;
        const { checkUpdatesAutomatically } = await providers().preferences();
        if (!quitting && !installingUpdate && checkUpdatesAutomatically !== false) await updates.check();
      };
      const background = () => { void check().catch(error => logFailure('updates.check', error)); };
      setTimeout(background, 10000).unref();
      setInterval(background, 6 * 60 * 60 * 1000).unref();
    }
    log('app.ready');
    app.on('activate', showHome);
  });
}

// One tray-backed main window, with project-owned editor views that can move into dedicated windows.

import { studioFetch, useNetwork } from './network';
import './logging-startup';
import { StudioUpdates, downloads } from './updates';
import { createUpdateDownloader } from './installer-update';
import { BaseWindow, BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, webContents, session, shell, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, open as openFile, rm } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { BRIEF_FILES, CHANNELS, EVENTS, MAX_BRIEF, referenceVideo, type AgentKind, type StudioApi, type ChatItem, type Project, type ProjectTask, projectTitle, type Reference } from '../shared/api';
import { keepFilmsInPlace, registerPreviewScheme, SCHEME, servePreview } from './film/preview';
import { allowSoftwareWebGL } from './film/stage';
import { startFilm } from './film/film';
import { type CarriedAsk, settlePlaybook, playbookInWorkspace, playbookSource } from './playbooks';
import { OMS_EXTENSION, filmFileQueue, filmFilesIn, takeProject } from './oms-file';
import { createInWorkspace, duplicateProject, filmName, forgetProject, inLibrary, openProject, projectAt, projectLibrary, projectPlaybook, rememberProject, renameProject } from './project';
import { restorePlaybookCatalog } from './playbook-catalog';
import { askCatalogue } from './models/catalogue';
import { providers, studioTranslator } from './providers';
import { answerNextSave, createWorkspace, ffmpegPath, onAgentsChanged, saveAgent, type WorkspaceHost } from './workspace';
import { addCheckedReferences, addReferences, checkReferenceFiles, findReference, REFERENCE_FILE_EXTENSIONS, referenceList } from './references';
import { usageFile } from './usage';
import { WebContentsView } from 'electron';
import { log, logFailure } from './log';
import { ElectronPluginHost } from './plugins/host';
import { PluginInstalls, useInstalls } from './plugins/installs';
import { agentPlugin } from './plugins/registry';
import { usePluginHost } from './voice';
import { count, useStatistics } from './statistics';
import { mcpServers } from './mcp';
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
  window: BaseWindow | null;
  ready: Promise<void>;
  openedAt: number;
  /** What the person asked for when they created the project from Home, and the files that went with it, until its editor takes it. */
  brief: Awaited<ReturnType<StudioApi['takeBrief']>>;
}
const surfaces = new Map<number, Workspace>();
const editors = new Map<string, Editor>();
let mainWindow: BrowserWindow;
let homeWorkspace: Workspace;
let activeEditor: Editor | null = null;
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
  return [...editors.values()].map((entry) => ({
    ...(entry.workspace.task() ?? {
      project: shown(entry), kind: 'work' as const, status: 'idle' as const,
      title: 'Ready to create', activity: 'Ready', startedAt: entry.openedAt, updatedAt: entry.openedAt,
    }),
    background: !entry.host || entry.host.isDestroyed() || !entry.host.isVisible(),
    separate: !!entry.window && entry.host === entry.window,
  })).sort((a, b) => b.updatedAt - a.updatedAt);
}

function changed(): void {
  if (quitting || taskUpdate) return;
  taskUpdate = setTimeout(() => {
    taskUpdate = undefined;
    if (quitting || mainWindow.isDestroyed()) return;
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
    ...waiting.map((task) => ({
      label: tr('{0} needs you', { 0: projectTitle(task.project) }),
      click: () => void openKnown(task.project.path, false).catch((error) => logFailure('tray.open', error)),
    })),
    ...(waiting.length ? [{ type: 'separator' as const }] : []),
    { label: tr('Open OpenMotionStudio'), click: showMain },
    { label: tr('Home'), click: showHome },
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
  if (activeEditor === entry) { activeEditor = null; mainWindow.setTitle('OpenMotionStudio'); }
  entry.host = null;
  entry.workspace.moved();
}

/** The surface a Studio window shows: the main window's editor or Home, or a dedicated window's editor. */
function front(host: BaseWindow): WebContents | null {
  if (host === mainWindow) return activeEditor?.view.webContents ?? mainWindow.webContents;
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
    for (const other of [mainWindow, ...[...editors.values()].map((entry) => entry.window)]) {
      if (other && other !== host && !other.isDestroyed()) silence(other);
    }
  });
}

function showMain(): void {
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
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

function showHome(): void {
  if (activeEditor) detach(activeEditor);
  mainWindow.setTitle('OpenMotionStudio');
  mainWindow.webContents.send(EVENTS.viewVisibility, true);
  showMain(); mainWindow.webContents.focus(); changed();
}

function openInMain(entry: Editor): void {
  if (activeEditor && activeEditor !== entry) detach(activeEditor);
  // Home goes behind the editor, so what it plays stops.
  mainWindow.webContents.send(EVENTS.viewVisibility, false);
  const separate = entry.window;
  detach(entry);
  entry.window = null;
  if (separate && !separate.isDestroyed()) separate.destroy();
  entry.host = mainWindow;
  activeEditor = entry;
  mainWindow.contentView.addChildView(entry.view);
  entry.view.setVisible(true); fit(entry); entry.workspace.moved();
  mainWindow.setTitle(`${projectTitle(shown(entry))} — OpenMotionStudio`);
  showMain(); entry.view.webContents.focus(); changed();
}

function openSeparate(entry: Editor): void {
  if (entry.window && !entry.window.isDestroyed()) {
    if (entry.window.isMinimized()) entry.window.restore();
    entry.window.show(); entry.window.focus(); return;
  }
  detach(entry);
  const window = new BaseWindow({ width: 1440, height: 900, minWidth: 960, minHeight: 600,
    title: `${projectTitle(shown(entry))} — OpenMotionStudio`, icon: icon(), show: false });
  entry.window = window; entry.host = window;
  window.contentView.addChildView(entry.view);
  entry.view.setVisible(true); fit(entry); entry.workspace.moved();
  window.on('resize', () => fit(entry));
  quietWhenLeft(window);
  window.on('close', () => {
    // The view and its pending IPC calls belong to the project, not this native window.
    if (entry.host === window) detach(entry);
    if (entry.window === window) entry.window = null;
    changed();
  });
  window.show(); window.focus(); entry.view.webContents.focus(); changed();
}

async function editorFor(project: Project, brief: Editor['brief'] = null): Promise<Editor> {
  const resolved = await realpath(project.path);
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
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
    isFocused: () => !!entry?.host?.isFocused(),
    isVisible: () => !!entry?.host && !entry.host.isDestroyed() && entry.host.isVisible(),
    isMinimized: () => !!entry?.host?.isMinimized(),
    restore: () => entry?.host?.restore(),
    focus: () => entry.host ? entry.host.focus() : openInMain(entry),
    flashFrame: (flash) => entry?.host?.flashFrame(flash),
    setTitle: (title) => entry?.host?.setTitle(title),
  };
  const workspace = createWorkspace(host, changed);
  entry = { project, view, workspace, host: null, window: null, ready: Promise.resolve(), openedAt: Date.now(), brief };
  editors.set(key, entry); surfaces.set(view.webContents.id, workspace);
  secure(view.webContents);
  servePreview(view.webContents.session, workspace.previewSource);
  guardPermissions(view.webContents.session, devServer());
  entry.ready = (async () => {
    await workspace.open(project);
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
  for (const [key, known] of editors) if (known === entry) editors.delete(key);
  surfaces.delete(entry.view.webContents.id);
  await entry.workspace.dispose();
  detach(entry);
  if (entry.window && !entry.window.isDestroyed()) entry.window.destroy();
  entry.view.webContents.session.protocol.unhandle(SCHEME);
  entry.view.webContents.close();
  changed();
}

/**
 * Renames a project's folder. An open project's editor is retired first, since its watcher and its agent hold the
 * folder, and opens again on the renamed folder where it was; a project with a task running is refused.
 */
async function renameKnown(path: string, name: unknown): Promise<void> {
  const entry = [...editors.values()].find((e) => e.project.path === path);
  if (entry?.workspace.busy()) throw new Error('Finish or stop the current task before renaming the project.');
  const separate = !!entry && !!entry.window && entry.host === entry.window;
  const shown = !!entry && !!entry.host;
  if (entry) await retire(entry);
  let project;
  try {
    project = await renameProject(path, name);
  } catch (error) {
    if (shown) {
      // The editor comes back on the folder as it was, so a refused name loses nothing.
      const back = await editorFor(projectAt(path));
      if (separate) openSeparate(back); else openInMain(back);
    }
    throw error;
  }
  await forgetProject(libraryFile(), path);
  await rememberProject(libraryFile(), project);
  if (!shown) return;
  const renamed = await editorFor(project);
  if (separate) openSeparate(renamed); else openInMain(renamed);
}

async function openKnown(path: unknown, separate: unknown): Promise<void> {
  if (quitting || installingUpdate) return;
  pendingActions++;
  try {
    await openKnownProject(path, separate);
  } finally {
    pendingActions--;
  }
}

async function openKnownProject(path: unknown, separate: unknown): Promise<void> {
  if (typeof path !== 'string' || (separate !== undefined && typeof separate !== 'boolean')) throw new Error('Choose a project to open.');
  const known = [...editors.values()].find((e) => e.project.path === path);
  if (!known && !(await inLibrary(libraryFile(), path))) throw new Error('That project is not in your library.');
  if (!known) await settleProjectPlaybook(path, mainWindow);
  const entry = known ?? await editorFor(await openProject(path));
  await entry.ready;
  if (known) await rememberProject(libraryFile(), entry.project);
  if (separate) openSeparate(entry); else openInMain(entry);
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
  if (quitting || installingUpdate) return;
  pendingActions++;
  try {
    const project = await takeProject(file, (await workspaceSettings()).path);
    await settleProjectPlaybook(project.path, mainWindow, true);
    openInMain(await editorFor(project));
  } catch (error) {
    logFailure('film-file.open', error);
    const tr = await studioTranslator();
    showMain();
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
  servePreview(mainWindow.webContents.session, homeWorkspace.exampleDir, homeWorkspace.exampleOutput);
  guardPermissions(mainWindow.webContents.session, devServer());
  let explainingClose = false;
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (explainingClose) return;
    explainingClose = true;
    void (async () => {
      if (!(await providers().preferences()).backgroundNoticeSeen) {
        const tr = await studioTranslator();
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'info', title: 'OpenMotionStudio', message: tr('Keep working in the background?'),
          detail: tr('Active tasks continue after this window closes. Use the tray icon to reopen OpenMotionStudio or quit.'),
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
  mainWindow.on('resize', () => { if (activeEditor) fit(activeEditor); });
  mainWindow.once('ready-to-show', showMain);
  tray = new Tray(nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icon.png')).resize({ width: 20, height: 20 }));
  await showTasksInTray([]);
  tray.on('double-click', showMain);
  if (process.platform === 'win32') tray.on('click', showMain);
  await loadUI(mainWindow.webContents);
}

async function lockUpdateView(contents: WebContents): Promise<boolean> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      contents.executeJavaScript('window.studioUpdateLock?.(true) === true'),
      new Promise<boolean>(resolve => { timeout = setTimeout(() => resolve(false), 2000); }),
    ]);
  } catch {
    return false;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function shutdown(exit: () => void): Promise<void> {
  quitting = true;
  if (taskUpdate) clearTimeout(taskUpdate);
  try {
    await Promise.allSettled([homeWorkspace, ...[...editors.values()].map(e => e.workspace)].filter(Boolean).map(w => w.dispose()));
    for (const entry of editors.values()) {
      detach(entry);
      if (entry.window && !entry.window.isDestroyed()) entry.window.destroy();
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
    // Opening it again would move its view, and a brief its editor holds could go unsent.
    if (!editors.has(await key())) await openKnown(path, false);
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
      const items = await inView<ChatItem[]>(entry.view.webContents, 'conversation');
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
    void app.whenReady().then(() => { if (mainWindow) showMain(); });
  });
  app.on('before-quit', event => {
    if (quitReady) return;
    event.preventDefault();
    if (!quitting && !installingUpdate) void shutdown(() => app.quit());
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
    const updates = new StudioUpdates(app.getVersion(), studioFetch, state => {
      for (const id of surfaces.keys()) webContents.fromId(id)?.send(EVENTS.update, state);
    }, await createUpdateDownloader());
    async function installUpdate(): Promise<string | null> {
      if (installingUpdate || updates.state.status !== 'ready') return null;
      installingUpdate = true;
      const views: WebContents[] = [];
      try {
        const busy = [...editors.values()].find(entry => entry.workspace.busy());
        if (busy) return projectTitle(shown(busy));
        if (pendingActions || homeWorkspace.busy()) {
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
        const running = [...editors.values()].find(entry => entry.workspace.busy());
        if (running) return projectTitle(shown(running));
        if (homeWorkspace.busy()) return 'OpenMotionStudio';
        const restart = await updates.prepareInstall();
        await shutdown(restart);
        return null;
      } finally {
        if (!quitting) {
          for (const contents of views) {
            if (!contents.isDestroyed()) void contents.executeJavaScript('window.studioUpdateLock?.(false)').catch(() => {});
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
        if (channel === CHANNELS.installUpdate) return await installUpdate();
        if (installingUpdate) throw new Error('An update restart is in progress.');
        if (channel === CHANNELS.checkForUpdates) return updates.check();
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
          if (action === 'remove') await forgetProject(libraryFile(), path);
          else if (action === 'rename') await renameKnown(path, args[2]);
          else if (action === 'duplicate') {
            const copy = await duplicateProject(path);
            await rememberProject(libraryFile(), copy);
            openInMain(await editorFor(copy));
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
          const host = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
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
        if (channel === CHANNELS.openTask) return await openKnown(args[0], args[1]);
        if (channel === CHANNELS.newWindow) { if (entry) openSeparate(entry); else if (activeEditor) openSeparate(activeEditor); else showHome(); return; }
        if (channel === CHANNELS.closeProject) {
          if (entry?.window) entry.window.close();
          showHome(); return;
        }
        if ([CHANNELS.openProject, CHANNELS.createProject, CHANNELS.openRecent, CHANNELS.newFromPlaybook].includes(channel as never)) {
          let project: Project;
          let brief: Editor['brief'] = null;
          if (channel === CHANNELS.openRecent) { await openKnown(args[0], false); count({ event: 'project_opened', how: 'recent' }); return null; }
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
            project = await createInWorkspace((await workspaceSettings()).path, brief ? filmName(brief.text) : undefined);
            await startFilm(project.path);
            if (brief && checked.length) {
              brief.references = (await addCheckedReferences(project.path, ffmpegPath(), checked)).references;
            }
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
            if (result.canceled || !result.filePaths[0]) return null;
            project = await takeProject(result.filePaths[0], (await workspaceSettings()).path);
            await settleProjectPlaybook(project.path, entry?.host ?? mainWindow, true);
          }
          openInMain(await editorFor(project, brief));
          count({ event: 'project_opened', how: channel === CHANNELS.newFromPlaybook ? 'example' : channel === CHANNELS.createProject ? 'create' : 'open' });
          return null;
        }
        const handler = workspace.handlers.get(channel);
        if (!handler) throw new Error('This Studio action is not available.');
        const result = await handler(event, ...args);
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
      { label: 'File', submenu: [{ label: 'Open in Editor Window', accelerator: 'CmdOrCtrl+Shift+N', click: () => { if (activeEditor && !installingUpdate && !quitting) openSeparate(activeEditor); } }] },
      { role: 'editMenu' }, { role: 'windowMenu' },
    ]) : null);
    // The theme chosen is the one every page's prefers-color-scheme answers, so a window opening paints in it from
    // its first frame instead of the system's until its preferences arrive. Unread, the system's stands.
    try { nativeTheme.themeSource = (await providers().preferences()).theme; } catch (error) { logFailure('theme.read', error); }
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
    app.on('activate', showMain);
  });
}

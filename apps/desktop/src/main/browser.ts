// The built-in browser (docs/tech/built-in-browser.md, ADR 0051): a view of the Studio's own, the top view of the
// project's window, in one partition every project shares, with no preload. Chromium draws nothing for a view out of
// sight (hidden, covered by another view, or nested in one), and then never answers its input, so while the person's
// browser pane is closed the view stays on screen as one pixel in the window's corner, its page laid out at the size
// the pane last had. The agent drives it over its debugger: it reads a
// page as a list of named controls, acts on them by pointing and typing as a person does, edits a page by declaring an
// edit, and records a take of scripted steps into media/takes/. A site is browsed once the person says so; a click that
// may send, publish, buy or delete is asked first; a password, a card's number or a one-time code is never typed or read.

import { WebContentsView, nativeImage, type BaseWindow, type Event, type WebContents } from 'electron';
import { isIP } from 'node:net';
import type { ToolOutcome } from './agent/tools';
import type { Approval, ApprovalAnswer, BrowseCommand, BrowserState } from '../shared/api';
import { WORLD, describeEdit, editRule, pageScript, parseTarget, targetText, type EditRule, type ElementInfo, type Target } from './browser-edits';
import { LONGEST_TAKE, Recorder, STEP_WAIT, TAKES, TAKE_FPS, takeFiles, takeName, writeRecord, type Box, type TakeEvent } from './browser-take';
import { log } from './log';
import { nearby } from './mcp';

/** The browser's partition: one for every project, so a sign-in made in it holds in each. */
export const PARTITION = 'persist:oms-browser';

/** The tools that drive it, offered to the built-in agent while a project is open in a window. */
export const BROWSE_TOOLS = ['browse_open', 'browse_snapshot', 'browse_act', 'browse_edit', 'browse_shot', 'browse_record'];

/** What a tool call drives the browser with: the turn's card, its stop, and what the person allowed this session. */
export interface BrowseTurn {
  dir: string;
  ask(asked: Omit<Approval, 'id'>): Promise<ApprovalAnswer>;
  signal: AbortSignal;
  /** The sites (and local hosts never) the person allowed for the project's session. */
  allowed: Set<string>;
  /** Records the files `run` writes into the project's History. */
  record(run: () => Promise<void>): Promise<unknown>;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Second-level labels under a country's domain that are not a site of their own (co.uk, com.cn). */
const SHARED = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gob', 'nic', 'mil']);

/** The site a host belongs to, as the person is asked about it: its registered domain, or the address itself. */
export function siteOf(host: string): string {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (isIP(bare) || !bare.includes('.')) return bare;
  const labels = bare.split('.');
  const [second = '', top = ''] = labels.slice(-2);
  return labels.slice(top.length === 2 && SHARED.has(second) ? -3 : -2).join('.');
}

/** An address as the person or the agent writes it, as a link: http or https only, https when it names none. */
export function addressOf(raw: unknown): URL {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('Give an address, as example.com.');
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^:/]+:\d+(\/|$)/.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error(`${text} is not an address.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`The browser opens only http and https pages, not ${url.protocol}.`);
  if (!url.hostname) throw new Error(`${text} names no site.`);
  return url;
}

/** Words on a control that may send, publish, buy or delete something: such a click is asked first. */
const GUARDED = /\b(send|post|publish|pay|buy|order|purchase|checkout|subscribe|delete|remove|submit|transfer|donate)\b|发送|发布|提交|支付|付款|购买|下单|订阅|删除|移除|转账/i;

/** Whether a click on `info` is asked of the person first: a submit, or a name that sends, pays or deletes. */
export function guarded(info: Pick<ElementInfo, 'submit' | 'name'>): boolean {
  return info.submit || GUARDED.test(info.name);
}

const INTERACTIVE = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'listbox', 'treeitem']);
const LANDMARKS = new Set(['heading', 'img', 'image', 'dialog', 'alertdialog', 'alert', 'navigation', 'main', 'form', 'region', 'banner', 'contentinfo']);
const FIELDS = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
const STATES = ['checked', 'selected', 'expanded', 'disabled', 'required', 'pressed'];
const MAX_LINES = 400;
const MAX_CHARS = 24_000;
const SHOT_WIDTH = 1280;
const LOAD_WAIT = 30_000;
/** How many of a take's frames a second the pane shows while it records. */
const SHOWN_FPS = 8;

/** Keys the agent may press, with what Chromium is told of each. */
const KEYS: Record<string, { code: string; key: number; text?: string }> = {
  Enter: { code: 'Enter', key: 13, text: '\r' },
  Tab: { code: 'Tab', key: 9 },
  Escape: { code: 'Escape', key: 27 },
  Backspace: { code: 'Backspace', key: 8 },
  Delete: { code: 'Delete', key: 46 },
  Space: { code: 'Space', key: 32, text: ' ' },
  ArrowUp: { code: 'ArrowUp', key: 38 },
  ArrowDown: { code: 'ArrowDown', key: 40 },
  ArrowLeft: { code: 'ArrowLeft', key: 37 },
  ArrowRight: { code: 'ArrowRight', key: 39 },
  Home: { code: 'Home', key: 36 },
  End: { code: 'End', key: 35 },
  PageUp: { code: 'PageUp', key: 33 },
  PageDown: { code: 'PageDown', key: 34 },
};

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const squash = (text: unknown) => String(text ?? '').replace(/\s+/g, ' ').trim();
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const text = (value: string, ok = true): ToolOutcome => ({ ok, content: value, text: value });

/** A step of a take, checked before it starts. */
type Step =
  | { go: URL }
  | { click: Target }
  | { type: Target; text: string; cps: number }
  | { press: string }
  | { hover: Target }
  | { scroll: number | Target; seconds: number }
  | { wait: number | Target }
  | { edit: Record<string, unknown> };

/** A take's steps as the agent gave them, each checked: what it does, what it points at. */
export function stepsOf(raw: unknown): Step[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error('steps is a list of what the take does, as {"go": "example.com"}, {"click": "link \\"Sign up\\""}.');
  if (raw.length > 200) throw new Error('A take has at most 200 steps.');
  return raw.map((step, index): Step => {
    const at = `Step ${index + 1}`;
    if (!step || typeof step !== 'object') throw new Error(`${at} is not a step.`);
    const s = step as Record<string, unknown>;
    const seconds = (value: unknown, otherwise: number, most: number) => {
      if (value === undefined) return otherwise;
      if (typeof value !== 'number' || !(value >= 0) || value > most) throw new Error(`${at}: seconds is a number from 0 to ${most}.`);
      return value;
    };
    if ('go' in s) return { go: addressOf(s.go) };
    if ('click' in s) return { click: parseTarget(s.click) };
    if ('hover' in s) return { hover: parseTarget(s.hover) };
    if ('type' in s) {
      if (typeof s.text !== 'string') throw new Error(`${at}: a type step gives its text.`);
      const cps = s.cps === undefined ? 14 : Number(s.cps);
      if (!(cps >= 1 && cps <= 60)) throw new Error(`${at}: cps is from 1 to 60 characters a second.`);
      return { type: parseTarget(s.type), text: s.text, cps };
    }
    if ('press' in s) {
      if (typeof s.press !== 'string' || !KEYS[s.press]) throw new Error(`${at}: press one of ${Object.keys(KEYS).join(', ')}.`);
      return { press: s.press };
    }
    if ('scroll' in s) {
      const by = typeof s.scroll === 'number' ? s.scroll : parseTarget(s.scroll);
      if (typeof by === 'number' && (!Number.isFinite(by) || Math.abs(by) > 50_000)) throw new Error(`${at}: scroll by a number of pixels, or to a target.`);
      return { scroll: by, seconds: seconds(s.seconds, 1, 10) };
    }
    if ('wait' in s) return { wait: typeof s.wait === 'number' ? seconds(s.wait, 1, 10) : parseTarget(s.wait) };
    if ('edit' in s) {
      if (!s.edit || typeof s.edit !== 'object') throw new Error(`${at}: an edit step gives the edit, as browse_edit takes it.`);
      return { edit: s.edit as Record<string, unknown> };
    }
    throw new Error(`${at} is none of go, click, type, press, hover, scroll, wait or edit.`);
  });
}

type AXNode = {
  nodeId: string;
  ignored?: boolean;
  role?: { value?: string };
  name?: { value?: string };
  value?: { value?: unknown };
  properties?: { name: string; value: { value?: unknown } }[];
  childIds?: string[];
  backendDOMNodeId?: number;
};
type Remote = { type: string; subtype?: string; objectId?: string; value?: unknown };
type Evaluated = { result: Remote; exceptionDetails?: { text: string; exception?: { description?: string } } };

/** The project's browser: made the first time it is shown or driven, closed with the project. */
export class Browser {
  private view: WebContentsView | null = null;
  private attached = false;
  private world: number | null = null;
  private mainFrame = '';
  /** A snapshot's refs, until the page changes: the backend node each names, and how. */
  private readonly refs = new Map<string, { node: number; label: string }>();
  private rules: EditRule[] = [];
  private edits = 0;
  private script: string | null = null;
  private driver: BrowserState['driver'] = 'person';
  /** The turn whose tool call runs now, and the last turn that called one. */
  private turn: BrowseTurn | null = null;
  private lastTurn: BrowseTurn | null = null;
  /** The site, or local host, the person allowed this once: until the agent leaves it or the turn ends. */
  private once: string | null = null;
  /** A navigation the page tried while the agent drove it, to a site it may not browse. */
  private blocked: string | null = null;
  /** Dialogs the page opened while the agent drove it, dismissed. */
  private dialogs: string[] = [];
  private mouse: [number, number] = [0, 0];
  private take: { recorder: Recorder; stop: AbortController; width: number; height: number } | null = null;
  /** The window the view is in, the box of it the person's pane gives (null while the pane is closed), and the page's size then. */
  private host: BaseWindow | null = null;
  private rect: Rect | null = null;
  private page = { width: 1280, height: 800 };
  /** When the pane was last given a frame of the take. */
  private shown = 0;

  constructor(
    private readonly deps: {
      /** The window the project's view is in now, or null while it is in none. */
      window(): BaseWindow | null;
      changed(state: BrowserState): void;
      /** A frame of the take being recorded, a JPEG's data URL, a few a second, for the pane to show. */
      frame(frame: string): void;
      ffmpeg(): string;
    },
  ) {}

  state(): BrowserState {
    const contents = this.view?.webContents;
    const url = contents?.getURL() ?? '';
    return {
      url: url === 'about:blank' ? '' : url,
      title: contents?.getTitle() ?? '',
      loading: !!contents?.isLoading(),
      canGoBack: !!contents?.navigationHistory.canGoBack(),
      canGoForward: !!contents?.navigationHistory.canGoForward(),
      driver: this.driver,
      ...(this.take ? { seconds: Math.floor(this.take.recorder.clock()) } : {}),
      edits: this.here().map((rule) => describeLine(rule)),
    };
  }

  /** Shows the page over `rect` of the project's window, or puts it away to its pixel (null). */
  show(rect: Rect | null): void {
    this.rect = rect && { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
    if (this.rect) this.page = { width: this.rect.width, height: this.rect.height };
    if (rect || this.view) this.place(this.ensure());
  }

  /** The project's view moved to another window, or left its window: the browser goes with it, over it. */
  moved(): void {
    if (this.view) this.place(this.view);
  }

  /** Puts the view in the project's window, over everything else in it, at the pane's box or its pixel. */
  private place(view: WebContentsView): void {
    const window = this.deps.window();
    if (this.host !== window) {
      if (this.host && !this.host.isDestroyed()) this.host.contentView.removeChildView(view);
      this.host = window && !window.isDestroyed() ? window : null;
    }
    if (!this.host) return;
    const children = this.host.contentView.children;
    if (children.at(-1) !== view) {
      if (children.includes(view)) this.host.contentView.removeChildView(view);
      this.host.contentView.addChildView(view);
    }
    view.setBounds(this.rect ?? { x: 0, y: 0, width: 1, height: 1 });
    void this.fit().catch(() => {});
  }

  /**
   * The page laid out at the pane's size: by the view itself while it shows, emulated while it is a pixel. A take lays
   * it out at the take's size; the pane shows the take's own frames meanwhile (`frame`), since the view would show only
   * the part of a larger page that fits it, and scaling it scales the frames too.
   */
  private async fit(): Promise<void> {
    if (!this.attached) return;
    if (this.take) {
      const { width, height } = this.take;
      await this.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height });
    } else if (this.rect) await this.cdp('Emulation.clearDeviceMetricsOverride');
    else await this.cdp('Emulation.setDeviceMetricsOverride', { width: this.page.width, height: this.page.height, deviceScaleFactor: 0, mobile: false });
  }

  /** What the person does from the browser's head. */
  async command(command: BrowseCommand): Promise<void> {
    if (command === 'stop') {
      this.take?.stop.abort();
      return;
    }
    const contents = this.ensure().webContents;
    if (command === 'back') contents.navigationHistory.goBack();
    else if (command === 'forward') contents.navigationHistory.goForward();
    else if (command === 'reload') contents.reload();
    else await contents.loadURL(addressOf(command.go).href).catch((error: Error) => {
      // A page the person left before it loaded is no error of theirs.
      if (!/ERR_ABORTED/.test(error.message)) throw error;
    });
  }

  close(): void {
    this.take?.stop.abort();
    const view = this.view;
    this.view = null;
    if (!view) return;
    if (this.attached) {
      try {
        view.webContents.debugger.detach();
      } catch {
        // Already gone with its page.
      }
    }
    if (this.host && !this.host.isDestroyed()) this.host.contentView.removeChildView(view);
    this.host = null;
    view.webContents.close();
  }

  /** Runs one of the browse tools in `turn`: a site allowed once is allowed for that turn only. */
  async run(turn: BrowseTurn, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
    if (turn.signal.aborted) return text('The turn was stopped.', false);
    // A window out of sight draws nothing, and its page answers nothing.
    const window = this.deps.window();
    if (!window || window.isDestroyed()) return text("The project's window is closed, and the browser draws only in it: ask the person to open the project again.", false);
    if (window.isMinimized()) return text("The Studio's window is minimized, and the browser draws nothing until it is back on screen: ask the person to bring it back.", false);
    if (this.lastTurn !== turn) this.once = null;
    this.lastTurn = turn;
    this.turn = turn;
    this.driver = 'agent';
    this.blocked = null;
    this.dialogs = [];
    this.tell();
    try {
      return await this.call(name, input, turn);
    } catch (error) {
      return text(error instanceof Error ? error.message : String(error), false);
    } finally {
      this.turn = null;
      this.driver = 'person';
      this.tell();
    }
  }

  private async call(name: string, input: Record<string, unknown>, turn: BrowseTurn): Promise<ToolOutcome> {
    switch (name) {
      case 'browse_open': {
        const url = addressOf(input.url);
        await this.admit(url, turn);
        await this.load(url.href);
        return text(`${this.where()}\n${await this.snapshot('controls', undefined)}${this.notes()}`);
      }
      case 'browse_snapshot':
        await this.onPage(turn);
        return text(`${this.where()}\n${await this.snapshot(input.mode === 'text' ? 'text' : 'controls', typeof input.query === 'string' ? input.query : undefined)}${this.notes()}`);
      case 'browse_act':
        await this.onPage(turn);
        return text(`${await this.act(input, turn)}\n${this.where()}${this.notes()}`);
      case 'browse_edit':
        await this.onPage(turn);
        return text(await this.edit(input));
      case 'browse_shot':
        await this.onPage(turn);
        return this.shot();
      case 'browse_record':
        return await this.record(input, turn);
      default:
        return text(`There is no tool named ${name}.`, false);
    }
  }

  private ensure(): WebContentsView {
    if (this.view) return this.view;
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, safeDialogs: true },
    });
    harden(view.webContents);
    const contents = view.webContents;
    // A new window opens in this view, as any other navigation.
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url) && this.permits(url)) void contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event) => this.guard(event, event.url));
    contents.on('will-redirect', (event) => this.guard(event, event.url));
    for (const change of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'] as const) contents.on(change as 'did-stop-loading', () => this.tell());
    contents.on('render-process-gone', () => {
      this.world = null;
      this.tell();
    });
    contents.debugger.on('detach', () => {
      this.attached = false;
      this.world = null;
      this.script = null;
    });
    contents.debugger.on('message', (_event, method, params) => this.event(method, params));
    this.view = view;
    this.place(view);
    return view;
  }

  private contents(): WebContents {
    return this.ensure().webContents;
  }

  /** Tells the person's workspace how the browser stands. */
  private tell(): void {
    if (this.view) this.deps.changed(this.state());
  }

  /** Whether the agent may be on `url` now, without asking: what a page's own navigation is held to. */
  private permits(raw: string): boolean {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (!this.turn) return true;
    if (nearby(url.hostname)) return this.once === url.hostname;
    const site = siteOf(url.hostname);
    return this.turn.allowed.has(site) || this.once === site;
  }

  private guard(event: Event, url: string): void {
    if (/^(https?:|about:blank)/i.test(url) && (this.driver === 'person' || this.permits(url))) return;
    event.preventDefault();
    if (this.driver !== 'person') this.blocked = url;
  }

  /** Puts `url`'s site to the person, unless they allowed it already; throws when they decline. */
  private async admit(url: URL, turn: BrowseTurn, recorder?: Recorder): Promise<void> {
    if (this.permits(url.href)) return;
    const local = nearby(url.hostname);
    const site = local ? url.hostname : siteOf(url.hostname);
    const asked: Omit<Approval, 'id'> = local
      ? {
          title: `The agent asks to browse ${site}, on this computer or its network`,
          detail: url.href,
          reason: 'A page there may be a service of your own, or a device such as a router, that no one on the web can reach.',
          choices: ['once', 'deny'],
        }
      : {
          title: `The agent asks to browse ${site}`,
          detail: url.href,
          reason: 'The browser keeps your sign-ins: where you are signed in to this site, the agent reads and acts as you. A click that may send, publish, buy or delete is asked again.',
        };
    const answer = await (recorder ? recorder.pause(() => turn.ask(asked)) : turn.ask(asked));
    if (answer === 'deny') throw new Error(`The person declined to let you browse ${site}.`);
    if (answer === 'session' && !local) turn.allowed.add(site);
    else this.once = site;
    log('browser.site-allowed', { host: url.hostname, answer });
  }

  /** The page the agent acts on is one it may browse: a page the person went to is put to them first. */
  private async onPage(turn: BrowseTurn): Promise<void> {
    const url = this.view?.webContents.getURL();
    if (!url || url === 'about:blank') throw new Error('No page is open: open one with browse_open.');
    await this.admit(new URL(url), turn);
    await this.attach();
  }

  private async load(url: string): Promise<void> {
    const contents = this.contents();
    log('browser.open', { host: new URL(url).hostname });
    let timer: NodeJS.Timeout | undefined;
    const loading = contents.loadURL(url).then(
      () => 'loaded' as const,
      (error: Error) => error,
    );
    const result = await Promise.race([loading, new Promise<'slow'>((done) => (timer = setTimeout(() => done('slow'), LOAD_WAIT)))]);
    clearTimeout(timer);
    if (result instanceof Error) {
      if (this.blocked) throw new Error(`${url} went on to ${this.blocked}, a site you may not browse yet: open it with browse_open to ask the person.`);
      if (!/ERR_ABORTED/.test(result.message)) throw new Error(`${url} did not load: ${result.message.replace(/^.*?(ERR_[A-Z_]+).*$/s, '$1')}.`);
    }
    await this.attach();
  }

  /** The debugger, attached once a page has loaded (a command sent before the first load is never answered). */
  private async attach(): Promise<void> {
    if (this.attached) return;
    const contents = this.contents();
    try {
      contents.debugger.attach('1.3');
    } catch (error) {
      throw new Error(`The Studio could not drive the browser: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.attached = true;
    for (const domain of ['Page', 'DOM', 'Runtime']) await this.cdp(`${domain}.enable`);
    this.mainFrame = (await this.cdp<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree')).frameTree.frame.id;
    await this.install();
    await this.fit();
  }

  private cdp<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T> {
    return this.contents().debugger.sendCommand(method, params) as Promise<T>;
  }

  private event(method: string, params: Record<string, unknown>): void {
    switch (method) {
      case 'Runtime.executionContextCreated': {
        const context = params.context as { id: number; name: string; auxData?: { frameId?: string } };
        if (context.name === WORLD && context.auxData?.frameId === this.mainFrame) this.world = context.id;
        break;
      }
      case 'Runtime.executionContextDestroyed':
        if (params.executionContextId === this.world) this.world = null;
        break;
      case 'Runtime.executionContextsCleared':
        this.world = null;
        break;
      case 'Page.frameNavigated': {
        const frame = params.frame as { id: string; parentId?: string };
        if (!frame.parentId) {
          this.mainFrame = frame.id;
          this.refs.clear();
        }
        break;
      }
      case 'Page.screencastFrame': {
        void this.cdp('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
        if (!this.take) break;
        this.take.recorder.frame(Buffer.from(String(params.data), 'base64'));
        const now = performance.now();
        if (now - this.shown >= 1000 / SHOWN_FPS) {
          this.shown = now;
          this.deps.frame(`data:image/jpeg;base64,${String(params.data)}`);
        }
        break;
      }
      case 'Page.javascriptDialogOpening':
        // A dialog stops the page until it is answered: while the agent drives, it is dismissed and said.
        if (this.driver !== 'person') {
          this.dialogs.push(squash(params.message).slice(0, 200));
          void this.cdp('Page.handleJavaScriptDialog', { accept: params.type === 'alert' || params.type === 'beforeunload' }).catch(() => {});
        }
        break;
    }
  }

  /** The Studio's page script, with the rules, run in every document from its start. */
  private async install(): Promise<void> {
    if (this.script) await this.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.script });
    this.script = (await this.cdp<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: pageScript(this.rules), worldName: WORLD })).identifier;
  }

  /** The Studio's isolated world in the page as it is now, made and given the rules if the page has none. */
  private async worldId(): Promise<number> {
    await this.attach();
    if (this.world !== null) return this.world;
    const { executionContextId } = await this.cdp<{ executionContextId: number }>('Page.createIsolatedWorld', { frameId: this.mainFrame, worldName: WORLD });
    this.world = executionContextId;
    await this.evaluate(pageScript(this.rules));
    return executionContextId;
  }

  private async evaluate<T>(expression: string): Promise<T> {
    const contextId = await this.worldId();
    const evaluated = await this.cdp<Evaluated>('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true });
    if (evaluated.exceptionDetails) throw new Error(`The page could not be read: ${evaluated.exceptionDetails.exception?.description ?? evaluated.exceptionDetails.text}`);
    return evaluated.result.value as T;
  }

  /** Calls `fn` on an element, in the Studio's world, with `args`. */
  private async on<T>(objectId: string, fn: string, ...args: unknown[]): Promise<T> {
    const called = await this.cdp<Evaluated>('Runtime.callFunctionOn', { objectId, functionDeclaration: fn, arguments: args.map((value) => ({ value })), returnByValue: true, awaitPromise: true });
    if (called.exceptionDetails) throw new Error(`The page refused: ${called.exceptionDetails.exception?.description ?? called.exceptionDetails.text}`);
    return called.result.value as T;
  }

  private info(objectId: string): Promise<ElementInfo> {
    return this.on<ElementInfo>(objectId, 'function () { return globalThis.__oms.info(this); }');
  }

  /** The first element `target` names, or null. */
  private async find(target: Target): Promise<string | null> {
    const contextId = await this.worldId();
    const found = await this.cdp<Evaluated>('Runtime.evaluate', { expression: `globalThis.__oms.find(${JSON.stringify(target)})[0] ?? null`, contextId });
    return found.result.objectId ?? null;
  }

  /** The element a call points at: a snapshot's ref, or a target. */
  private async element(input: Record<string, unknown>): Promise<{ objectId: string; label: string }> {
    if (typeof input.ref === 'string') {
      const ref = this.refs.get(input.ref);
      if (!ref) throw new Error(`${input.ref} is not on this page now: take a new snapshot.`);
      const { object } = await this.cdp<{ object: Remote }>('DOM.resolveNode', { backendNodeId: ref.node, executionContextId: await this.worldId() }).catch(() => {
        throw new Error(`${input.ref} is not on this page now: take a new snapshot.`);
      });
      return { objectId: object.objectId!, label: ref.label };
    }
    if (input.target === undefined) throw new Error('Give the ref a snapshot shows, as e12, or a target, as button "Start free".');
    const target = parseTarget(input.target);
    const objectId = await this.find(target);
    if (!objectId) throw new Error(`Nothing on the page is ${targetText(target)}.`);
    return { objectId, label: targetText(target) };
  }

  /** Waits up to STEP_WAIT for `target` to be on the page, as a take's step does. */
  private async waitFor(target: Target, signal: AbortSignal): Promise<string> {
    const until = Date.now() + STEP_WAIT * 1000;
    for (;;) {
      if (signal.aborted) throw new Error('The take was stopped.');
      const found = await this.find(target).catch(() => null);
      if (found) return found;
      if (Date.now() > until) throw new Error(`Nothing on the page was ${targetText(target)} within ${STEP_WAIT} s.`);
      await sleep(200);
    }
  }

  /**
   * Brings an element into view (smoothly in a take) and finds where to point at it: the middle of what shows of it.
   * Throws when it is not shown, or something else covers it there.
   */
  private async aim(objectId: string, label: string, smooth: boolean): Promise<{ info: ElementInfo; at: [number, number] }> {
    await this.on(
      objectId,
      // Scrolled only when it is out of sight, or cut off while it would fit whole.
      `function (smooth) { const r = this.getBoundingClientRect(); const whole = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; const seen = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; if (!whole && (!seen || r.height < innerHeight)) this.scrollIntoView({ block: 'center', inline: 'center', behavior: smooth ? 'smooth' : 'instant' }); }`,
      smooth,
    );
    let info = await this.info(objectId);
    for (let i = 0; i < 25; i++) {
      await sleep(smooth ? 80 : 30);
      const next = await this.info(objectId);
      const still = next.box.every((v, k) => Math.abs(v - info.box[k]!) < 0.5);
      info = next;
      if (still) break;
    }
    const [left, top, width, height] = info.box;
    const [vw, vh] = info.viewport;
    if (width < 1 || height < 1) throw new Error(`${label} is on the page but not shown.`);
    const x0 = Math.max(left, 0);
    const x1 = Math.min(left + width, vw);
    const y0 = Math.max(top, 0);
    const y1 = Math.min(top + height, vh);
    if (x1 <= x0 || y1 <= y0) throw new Error(`${label} could not be brought into view.`);
    const at: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const covered = await this.on<string | null>(objectId, 'function (x, y) { return globalThis.__oms.hit(this, x, y); }', at[0], at[1]);
    if (covered) throw new Error(`${label} is covered by ${covered}: close it or scroll past it first.`);
    return { info, at };
  }

  /** Puts a click on `label` to the person when it may send, publish, buy or delete; throws when they decline. */
  private async confirm(info: ElementInfo, label: string, turn: BrowseTurn): Promise<void> {
    if (!guarded(info)) return;
    const site = siteOf(new URL(this.contents().getURL()).hostname);
    const shown = info.name || label;
    const asked: Omit<Approval, 'id'> = {
      title: `The agent asks to click “${shown}” on ${site}`,
      detail: this.contents().getURL(),
      reason: info.submit ? 'It sends a form, as you, where you are signed in.' : 'It may send, publish, buy or delete something, as you, where you are signed in.',
      choices: ['once', 'deny'],
    };
    if ((await turn.ask(asked)) === 'deny') throw new Error(`The person declined the click on “${shown}”.`);
  }

  private async pointer(type: string, at: [number, number], extra: Record<string, unknown> = {}): Promise<void> {
    await this.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], ...extra });
  }

  /** Moves the pointer to `to`, over `seconds` (at once when 0), so the page sees it pass. */
  private async move(to: [number, number], seconds: number): Promise<void> {
    const from = this.mouse;
    const frames = Math.max(1, Math.round(seconds * 60));
    for (let i = 1; i <= frames; i++) {
      const t = ease(i / frames);
      await this.pointer('mouseMoved', [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
      if (frames > 1) await sleep(1000 / 60);
    }
    this.mouse = to;
  }

  private async click(at: [number, number]): Promise<void> {
    await this.pointer('mousePressed', at, { button: 'left', clickCount: 1 });
    await sleep(50);
    await this.pointer('mouseReleased', at, { button: 'left', clickCount: 1 });
  }

  private async press(name: string): Promise<void> {
    const key = KEYS[name]!;
    const said = name === 'Space' ? ' ' : name;
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: said, code: key.code, windowsVirtualKeyCode: key.key, ...(key.text ? { text: key.text } : {}) });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: said, code: key.code, windowsVirtualKeyCode: key.key });
  }

  /** Scrolls by `by` pixels with the wheel, over `seconds` (at once when 0). */
  private async wheel(by: number, seconds: number): Promise<void> {
    const [vw, vh] = await this.evaluate<[number, number]>('[innerWidth, innerHeight]');
    const middle: [number, number] = [vw / 2, vh / 2];
    const frames = Math.max(1, Math.round(seconds * 60));
    let done = 0;
    for (let i = 1; i <= frames; i++) {
      const next = Math.round(by * ease(i / frames));
      if (next !== done) await this.pointer('mouseWheel', middle, { deltaX: 0, deltaY: next - done });
      done = next;
      if (frames > 1) await sleep(1000 / 60);
    }
  }

  /** The focused element, when the page has one. */
  private async focused(): Promise<string | null> {
    const contextId = await this.worldId();
    const found = await this.cdp<Evaluated>('Runtime.evaluate', { expression: 'document.activeElement && document.activeElement !== document.body ? document.activeElement : null', contextId });
    return found.result.objectId ?? null;
  }

  /** Waits for a navigation the last action started, if it started one. */
  private async settle(): Promise<void> {
    await sleep(250);
    const contents = this.contents();
    if (!contents.isLoading()) return;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 10_000);
      contents.once('did-stop-loading', () => {
        clearTimeout(timer);
        done();
      });
    });
  }

  private async act(input: Record<string, unknown>, turn: BrowseTurn): Promise<string> {
    const action = input.action;
    if (action === 'press') {
      const name = input.key;
      if (typeof name !== 'string' || !KEYS[name]) throw new Error(`key is one of ${Object.keys(KEYS).join(', ')}.`);
      const objectId = input.ref !== undefined || input.target !== undefined ? (await this.element(input)).objectId : await this.focused();
      if (objectId) {
        const info = await this.info(objectId);
        if (info.secret) throw new Error('That field takes a password, a card or a one-time code: the agent never types into it. Ask the person to.');
        if (name === 'Enter' && info.form) await this.confirm({ ...info, submit: true }, info.name || 'the form', turn);
        await this.on(objectId, 'function () { this.focus(); }');
      }
      await this.press(name);
      await this.settle();
      return `Pressed ${name}.`;
    }
    if (action === 'scroll' && input.ref === undefined && input.target === undefined) {
      const by = input.by === undefined ? 600 : Number(input.by);
      if (!Number.isFinite(by)) throw new Error('by is a number of pixels, down when above 0.');
      await this.wheel(by, 0);
      await sleep(300);
      return `Scrolled ${by > 0 ? 'down' : 'up'} ${Math.abs(by)} px.`;
    }
    const { objectId, label } = await this.element(input);
    const { info, at } = await this.aim(objectId, label, false);
    switch (action) {
      case 'click':
        if (info.file) throw new Error('That picks a file from this computer: the agent never does. Ask the person to.');
        await this.confirm(info, label, turn);
        await this.move(at, 0);
        await this.click(at);
        await this.settle();
        return `Clicked ${label}.`;
      case 'hover':
        await this.move(at, 0);
        await sleep(300);
        return `The pointer is over ${label}.`;
      case 'scroll':
        return `Scrolled ${label} into view.`;
      case 'type': {
        if (typeof input.text !== 'string') throw new Error('Give the text to type.');
        if (info.secret) throw new Error('That field takes a password, a card or a one-time code: the agent never types into it. Ask the person to.');
        await this.move(at, 0);
        await this.click(at);
        if (input.append !== true) await this.on(objectId, 'function () { this.focus(); if (typeof this.select === "function") this.select(); else document.execCommand("selectAll"); }');
        await this.cdp('Input.insertText', { text: input.text });
        return `Typed into ${label}.`;
      }
      case 'select': {
        if (!info.select) throw new Error(`${label} is not a list to choose from: click it, and then the option.`);
        if (typeof input.value !== 'string') throw new Error('Give the option to choose, by its words or its value.');
        const chosen = await this.on<string | null>(
          objectId,
          'function (want) { const option = [...this.options].find((o) => o.value === want || o.label.trim() === want || o.text.trim() === want); if (!option) return null; this.value = option.value; this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })); return option.label.trim() || option.value; }',
          input.value,
        );
        if (chosen === null) throw new Error(`${label} has no option ${input.value}.`);
        await this.settle();
        return `Chose ${chosen} in ${label}.`;
      }
      default:
        throw new Error('action is one of click, type, press, hover, scroll and select.');
    }
  }

  /** The page as a list of what it holds: its controls (and its words, in text mode), each named and given a ref. */
  private async snapshot(mode: 'controls' | 'text', query: string | undefined): Promise<string> {
    await this.attach();
    const { nodes } = await this.cdp<{ nodes: AXNode[] }>('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    this.refs.clear();
    const lines: { line: string; node?: AXNode; ref?: string }[] = [];
    const words = query?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    const seen = new Set<string>();
    // A closed list's options are left out: select chooses one by its words.
    const walk = (node: AXNode | undefined, owner: string, closed: boolean) => {
      if (!node || seen.has(node.nodeId)) return;
      seen.add(node.nodeId);
      const role = node.role?.value ?? '';
      const name = squash(node.name?.value);
      let named = owner;
      const shut = closed || (role === 'combobox' && !node.properties?.some((p) => p.name === 'expanded' && p.value.value === true));
      if (!node.ignored && !(closed && role === 'option')) {
        if ((INTERACTIVE.has(role) || (LANDMARKS.has(role) && name)) && node.backendDOMNodeId) {
          const ref = `e${this.refs.size + 1}`;
          const label = `${role}${name ? ` ${JSON.stringify(name.slice(0, 150))}` : ''}`;
          this.refs.set(ref, { node: node.backendDOMNodeId, label });
          const states = (node.properties ?? []).filter((p) => STATES.includes(p.name) && p.value.value === true).map((p) => p.name);
          const level = node.properties?.find((p) => p.name === 'level')?.value.value;
          lines.push({ line: `[${ref}] ${label}${role === 'heading' && level ? ` (level ${String(level)})` : ''}${states.length ? ` [${states.join(', ')}]` : ''}`, node, ref });
          named = name;
        } else if (mode === 'text' && role === 'StaticText' && name && !owner.includes(name)) {
          lines.push({ line: name.slice(0, 500) });
        }
      }
      for (const child of node.childIds ?? []) walk(byId.get(child), named, shut);
    };
    walk(nodes[0], '', false);
    // A field's value is shown, but never a password's, a card's or a one-time code's.
    let fields = 0;
    for (const entry of lines) {
      const node = entry.node;
      const value = squash(node?.value?.value);
      if (!node || !value || !FIELDS.has(node.role?.value ?? '') || fields++ > 60) continue;
      const { object } = await this.cdp<{ object: Remote }>('DOM.resolveNode', { backendNodeId: node.backendDOMNodeId, executionContextId: await this.worldId() });
      const secret = object.objectId ? (await this.info(object.objectId)).secret : true;
      entry.line += secret ? ' = (secret, not read)' : ` = ${JSON.stringify(value.slice(0, 200))}`;
    }
    const kept = words.length ? lines.filter(({ line }) => words.some((word) => line.toLowerCase().includes(word))) : lines;
    const out: string[] = [];
    let size = 0;
    for (const { line } of kept) {
      if (out.length >= MAX_LINES || size + line.length > MAX_CHARS) {
        out.push(`… ${kept.length - out.length} more lines: narrow with query${mode === 'text' ? '' : ', or read the words with mode text'}.`);
        break;
      }
      out.push(line);
      size += line.length + 1;
    }
    const [vw, vh, y, height] = await this.evaluate<number[]>('[innerWidth, innerHeight, Math.round(scrollY), document.documentElement.scrollHeight]');
    const head = `Viewport ${vw}×${vh}, scrolled to ${y} of ${height} px.`;
    if (!out.length) return `${head}\n${words.length ? `Nothing on the page has ${query}.` : 'The page shows no controls.'}`;
    return `${head}\n${out.join('\n')}`;
  }

  private async edit(input: Record<string, unknown>): Promise<string> {
    if (typeof input.undo === 'string') {
      const before = this.rules.length;
      this.rules = input.undo === 'all' ? [] : this.rules.filter((rule) => rule.id !== input.undo);
      if (this.rules.length === before) throw new Error(`There is no edit ${input.undo}.`);
      await this.apply();
      return input.undo === 'all' ? 'Took back every edit: pages show as they are once loaded again.' : `Took back ${input.undo}: the page shows it as it is once loaded again.`;
    }
    const url = new URL(this.contents().getURL());
    const given = { ...input };
    if (typeof input.ref === 'string') {
      const { objectId } = await this.element({ ref: input.ref });
      given.target = { kind: 'css', selector: await this.on<string>(objectId, 'function () { return globalThis.__oms.selectorOf(this); }') };
    }
    const rule = editRule(given, `edit-${++this.edits}`, { page: url.origin + url.pathname, site: siteOf(url.hostname) });
    this.rules = [...this.rules, rule];
    await this.apply();
    const count = await this.evaluate<number>(`globalThis.__oms.count(${JSON.stringify(rule.id)})`);
    const holds = rule.scope === 'page' ? 'this page' : `every page of ${rule.where}`;
    return `${describeLine(rule)}: ${rule.op === 'css' ? 'added' : count ? `${count} element${count === 1 ? '' : 's'} on this page` : 'nothing on this page yet; it applies when one appears'}. It holds on ${holds} while the project is open, and a take records it. Take it back with {"undo": "${rule.id}"}.`;
  }

  /** The rules, given to the page now and to every page from its start. */
  private async apply(): Promise<void> {
    await this.install();
    await this.evaluate(pageScript(this.rules));
    this.tell();
  }

  /** The rules in force on the page shown. */
  private here(): EditRule[] {
    const url = this.view?.webContents.getURL();
    if (!url || !/^https?:/.test(url)) return [];
    const { origin, pathname, hostname } = new URL(url);
    return this.rules.filter((rule) => (rule.scope === 'page' ? rule.where === origin + pathname : hostname === rule.where || hostname.endsWith(`.${rule.where}`)));
  }

  private async shot(): Promise<ToolOutcome> {
    const { data } = await this.cdp<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    let image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
    if (image.getSize().width > SHOT_WIDTH) image = image.resize({ width: SHOT_WIDTH });
    const jpeg = image.toJPEG(80).toString('base64');
    const caption = `${this.where()} (shown at ${image.getSize().width} wide).`;
    return {
      ok: true,
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } },
        { type: 'text', text: caption },
      ],
      text: caption,
      image: `data:image/jpeg;base64,${jpeg}`,
    };
  }

  private where(): string {
    const contents = this.contents();
    return `${contents.getTitle() || '(untitled)'} — ${contents.getURL()}`;
  }

  /** What the page did meanwhile that the agent should know. */
  private notes(): string {
    const said: string[] = [];
    if (this.blocked) said.push(`The page tried to go to ${this.blocked}, a site you may not browse yet: open it with browse_open to ask the person.`);
    for (const dialog of this.dialogs) said.push(`The page showed a dialog, dismissed: “${dialog}”.`);
    return said.length ? `\n${said.join('\n')}` : '';
  }

  private async record(input: Record<string, unknown>, turn: BrowseTurn): Promise<ToolOutcome> {
    const name = takeName(input.name);
    const width = input.width === undefined ? 1920 : Number(input.width);
    const height = input.height === undefined ? 1080 : Number(input.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 320 || width > 3840 || height > 2160) throw new Error('width and height are whole pixels, from 320 to 3840 wide and 2160 high.');
    const steps = stepsOf(input.steps);
    if (!('go' in steps[0]!)) await this.onPage(turn);
    // Every site the steps go to is put to the person before the take starts.
    for (const step of steps) if ('go' in step) await this.admit(step.go, turn);
    const stop = new AbortController();
    const abort = () => stop.abort();
    turn.signal.addEventListener('abort', abort, { once: true });
    let outcome: ToolOutcome | undefined;
    try {
      await turn.record(async () => {
        outcome = await this.recordInto(name, width, height, steps, turn, stop);
      });
    } finally {
      turn.signal.removeEventListener('abort', abort);
    }
    return outcome ?? text('The take was not recorded.', false);
  }

  private async recordInto(wanted: string, width: number, height: number, steps: Step[], turn: BrowseTurn, stop: AbortController): Promise<ToolOutcome> {
    const files = await takeFiles(turn.dir, wanted);
    if ('go' in steps[0]!) {
      // The take opens on its first page already loaded.
      await this.load(steps[0].go.href);
      steps = steps.slice(1);
    }
    await this.attach();
    const recorder = new Recorder(this.deps.ffmpeg(), files.part, width, height);
    const timer = setInterval(() => this.tell(), 500);
    this.take = { recorder, stop, width, height };
    await this.fit();
    this.driver = 'recording';
    this.tell();
    const events: TakeEvent[] = [];
    let ended: string | undefined;
    let failed = false;
    const url = this.contents().getURL();
    this.mouse = [width / 2, height / 2];
    try {
      await this.pointer('mouseMoved', this.mouse);
      await this.cdp('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
      for (let i = 0; i < 60 && !recorder.running; i++) await sleep(50);
      if (!recorder.running) throw new Error('The page drew nothing to record.');
      // The page as it opens, held a moment before the first step.
      await sleep(500);
      for (const step of steps) {
        if (turn.signal.aborted) throw new Error('The turn was stopped.');
        if (stop.signal.aborted) {
          ended = 'The person stopped the take.';
          break;
        }
        if (this.deps.window()?.isMinimized()) {
          ended = "The Studio's window was minimized, and the browser draws nothing while it is.";
          failed = true;
          break;
        }
        if (recorder.clock() >= LONGEST_TAKE) {
          ended = `The take reached ${LONGEST_TAKE} s, the longest a take may be for now: record the rest as a take of its own.`;
          break;
        }
        try {
          await this.step(step, events, recorder, turn, stop.signal);
        } catch (error) {
          if (turn.signal.aborted) throw error;
          ended = error instanceof Error ? error.message : String(error);
          failed = !stop.signal.aborted;
          if (stop.signal.aborted) ended = 'The person stopped the take.';
          break;
        }
      }
      // The last picture, held a second.
      if (!turn.signal.aborted) await sleep(1000);
      await this.cdp('Page.stopScreencast').catch(() => {});
      const seconds = await recorder.finish(files.clip);
      const edits = this.here().map(describeEdit);
      await writeRecord(files.record, { take: 1, width, height, fps: TAKE_FPS, seconds, url, edits, events, ...(ended ? { ended } : {}) });
      log('browser.take', { host: new URL(url).hostname, seconds, steps: steps.length, ended: !!ended });
      const clip = `${TAKES}/${files.name}.mp4`;
      const kept = `${clip}, ${seconds.toFixed(1)} s at ${width}×${height}, ${TAKE_FPS} fps, with what each step did in ${TAKES}/${files.name}.json (${events.length} events${edits.length ? `, ${edits.length} page edits` : ''})`;
      const said = ended
        ? [`The take ended early: ${ended}`, `What it recorded up to then is kept as ${kept}: record it again, or use it if it shows enough.`]
        : [`Recorded ${kept}.`, 'Draw it with <Video> and the pointer from its events, as the film skill says under "Screen takes".'];
      return text(said.join('\n'), !failed);
    } catch (error) {
      await this.cdp('Page.stopScreencast').catch(() => {});
      await recorder.discard();
      throw error;
    } finally {
      clearInterval(timer);
      this.take = null;
      await this.fit().catch(() => {});
    }
  }

  /** Plays one step of a take, keeping what it did. */
  private async step(step: Step, events: TakeEvent[], recorder: Recorder, turn: BrowseTurn, signal: AbortSignal): Promise<void> {
    const now = () => recorder.clock();
    const box = (info: ElementInfo): Box => info.box.map((v) => Math.round(v)) as Box;
    const reach = async (target: Target) => {
      const objectId = await this.waitFor(target, signal);
      const label = targetText(target);
      const aimed = await this.aim(objectId, label, true);
      return { objectId, label, ...aimed };
    };
    const glide = async (to: [number, number]) => {
      const from = this.mouse;
      const seconds = Math.min(0.9, Math.max(0.35, Math.hypot(to[0] - from[0], to[1] - from[1]) / 1400));
      events.push({ t: now(), kind: 'move', from: [Math.round(from[0]), Math.round(from[1])], to: [Math.round(to[0]), Math.round(to[1])], seconds });
      await this.move(to, seconds);
    };
    if ('go' in step) {
      await this.admit(step.go, turn, recorder);
      events.push({ t: now(), kind: 'go', url: step.go.href });
      await this.load(step.go.href);
    } else if ('click' in step) {
      const { info, at, label } = await reach(step.click);
      if (info.file) throw new Error('That picks a file from this computer: a take never does.');
      await recorder.pause(() => this.confirm(info, label, turn));
      await glide(at);
      events.push({ t: now(), kind: 'click', at: [Math.round(at[0]), Math.round(at[1])], box: box(info), target: label });
      await this.click(at);
      await this.settle();
    } else if ('hover' in step) {
      const { at } = await reach(step.hover);
      await glide(at);
      await sleep(400);
    } else if ('type' in step) {
      const { info, at, label, objectId } = await reach(step.type);
      if (info.secret) throw new Error(`${label} takes a password, a card or a one-time code: a take never types into it.`);
      await glide(at);
      await this.click(at);
      await this.on(objectId, 'function () { this.focus(); if (typeof this.select === "function") this.select(); }');
      const seconds = [...step.text].length / step.cps;
      events.push({ t: now(), kind: 'type', box: box(info), target: label, text: step.text, seconds });
      for (const character of step.text) {
        if (signal.aborted) throw new Error('The take was stopped.');
        await this.cdp('Input.insertText', { text: character });
        await sleep(1000 / step.cps);
      }
    } else if ('press' in step) {
      if (step.press === 'Enter') {
        const objectId = await this.focused();
        const info = objectId ? await this.info(objectId) : null;
        if (info?.secret) throw new Error('The focused field takes a password, a card or a one-time code: a take never types into it.');
        if (info?.form) await recorder.pause(() => this.confirm({ ...info, submit: true }, info.name || 'the form', turn));
      }
      events.push({ t: now(), kind: 'press', key: step.press });
      await this.press(step.press);
      await this.settle();
    } else if ('scroll' in step) {
      let by: number;
      if (typeof step.scroll === 'number') by = step.scroll;
      else {
        const objectId = await this.waitFor(step.scroll, signal);
        const info = await this.info(objectId);
        by = Math.round(info.box[1] + info.box[3] / 2 - info.viewport[1] / 2);
      }
      events.push({ t: now(), kind: 'scroll', by, seconds: step.seconds });
      await this.wheel(by, step.seconds);
      await sleep(150);
    } else if ('wait' in step) {
      if (typeof step.wait === 'number') await sleep(step.wait * 1000);
      else await this.waitFor(step.wait, signal);
    } else {
      const url = new URL(this.contents().getURL());
      const rule = editRule(step.edit, `edit-${++this.edits}`, { page: url.origin + url.pathname, site: siteOf(url.hostname) });
      this.rules = [...this.rules, rule];
      await this.apply();
      events.push({ t: now(), kind: 'edit', edit: describeEdit(rule) });
    }
  }
}

/** An edit, said in a line: what it does, and to what. */
function describeLine(rule: EditRule): string {
  const target = rule.target ? ` ${targetText(rule.target)}` : '';
  const value = rule.value === undefined ? '' : ` → ${JSON.stringify(rule.value.length > 60 ? `${rule.value.slice(0, 60)}…` : rule.value)}`;
  return `${rule.id}: ${rule.op}${rule.name ? ` ${rule.name}` : ''}${target}${value}`;
}

const hardened = new WeakSet<object>();

/** What no page in the browser gets: a permission, a download, the camera or the screen. */
function harden(contents: WebContents): void {
  const session = contents.session;
  if (hardened.has(session)) return;
  hardened.add(session);
  session.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.setDisplayMediaRequestHandler((_request, done) => done({}));
  session.on('will-download', (event, item) => {
    event.preventDefault();
    log('browser.download-refused', { host: (() => { try { return new URL(item.getURL()).hostname; } catch { return ''; } })() });
  });
}

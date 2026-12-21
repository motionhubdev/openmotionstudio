// The built-in browser (docs/tech/built-in-browser.md, ADR 0051): a view of the Studio's own, the top view of the
// project's window, in one partition every project shares, with no preload. Chromium draws nothing for a view out of
// sight (hidden, covered by another view, or nested in one), and then never answers its input, so while the person's
// browser pane is closed the view stays on screen as one pixel in the window's corner, its page laid out at the size
// the pane last had. The agent drives it over its debugger: it reads a
// page as a list of named controls, acts on them by pointing and typing as a person does, edits a page by declaring an
// edit, and records a take of scripted steps into media/takes/. A site is browsed once the person says so; a click that
// may send, publish, buy or delete is asked first; a password, a card's number or a one-time code is never typed or read.

import { WebContentsView, nativeImage, type BaseWindow, type Event, type WebContents } from 'electron';
import type { ToolOutcome } from './agent/tools';
import type { Approval, ApprovalAnswer, BrowseCommand, BrowserState } from '../shared/api';
import { WORLD, describeEdit, editRule, pageScript, parseTarget, targetText, type EditRule, type ElementInfo, type Target } from './browser-edits';
import { LONGEST_TAKE, Recorder, STEP_WAIT, TAKES, TAKE_FPS, takeFiles, takeName, writeRecord, type Box, type TakeEvent } from './browser-take';
import { log } from './log';
import { forAgent } from './pictures';
import { NOT_STATED, howToUse } from './media';
import { credit, intoMedia, mediaTypeOf, nearby, sizeOf } from './mcp';
import { BROWSE_LABEL, browseScope, forSession, siteOf } from './approvals';

/** The browser's partition: one for every project, so a sign-in made in it holds in each. */
export const PARTITION = 'persist:oms-browser';

/** What a tool call drives the browser with: the turn's card, its stop, and what the person allowed this session. */
export interface BrowseTurn {
  dir: string;
  ask(asked: Omit<Approval, 'id'>): Promise<ApprovalAnswer>;
  signal: AbortSignal;
  /** What the person allowed for the project's session (ADR 0062): a site as browseScope, a local host never. */
  allowed: ReadonlySet<string>;
  /** Records the files `run` writes into the project's History. */
  record(run: () => Promise<void>): Promise<unknown>;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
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
const LOAD_WAIT = 30_000;
/** The most tabs the browser keeps open. */
const MAX_TABS = 10;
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
/** A tab's address as the person is shown it: nothing for a blank one. */
const pageAddress = (url: string | undefined) => (!url || url === 'about:blank' ? '' : url);

/** A point in the page, in its CSS pixels (a take's in the take's pixels): for what has no element, as a canvas or a map. */
export type Point = [number, number];
/** Where an action points: an element, by its target, or a point. */
type Spot = Target | Point;

/** A point as the agent gave it: two numbers, x then y, from the top left. */
export function pointOf(raw: unknown, name: string): Point {
  if (!Array.isArray(raw) || raw.length !== 2 || !raw.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20_000))
    throw new Error(`${name} is a point, [x, y] in pixels from the page's top left.`);
  return [raw[0], raw[1]];
}

const spotOf = (raw: unknown, name: string): Spot => (Array.isArray(raw) ? pointOf(raw, name) : parseTarget(raw));
const isPoint = (spot: Spot): spot is Point => Array.isArray(spot);
const spotText = (spot: Spot): string => (isPoint(spot) ? `the point (${spot[0]}, ${spot[1]})` : targetText(spot));

/** A step of a take, checked before it starts. */
type Step =
  | { go: URL }
  | { click: Spot }
  | { type: Target; text: string; cps: number }
  | { press: string }
  | { hover: Spot }
  | { drag: Spot; to: Spot; seconds: number }
  | { scroll: number | Target; seconds: number }
  | { wait: number | Target }
  | { tab: string }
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
    if ('click' in s) return { click: spotOf(s.click, `${at}: click`) };
    if ('hover' in s) return { hover: spotOf(s.hover, `${at}: hover`) };
    if ('drag' in s) {
      if (s.to === undefined) throw new Error(`${at}: a drag step gives where it ends, to.`);
      return { drag: spotOf(s.drag, `${at}: drag`), to: spotOf(s.to, `${at}: to`), seconds: seconds(s.seconds, 0.8, 10) };
    }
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
    if ('tab' in s) {
      if (typeof s.tab !== 'string' || !/^t\d+$/.test(s.tab)) throw new Error(`${at}: tab is a tab's id, as t2.`);
      return { tab: s.tab };
    }
    if ('wait' in s) return { wait: typeof s.wait === 'number' ? seconds(s.wait, 1, 10) : parseTarget(s.wait) };
    if ('edit' in s) {
      if (!s.edit || typeof s.edit !== 'object') throw new Error(`${at}: an edit step gives the edit, as browse_edit takes it.`);
      return { edit: s.edit as Record<string, unknown> };
    }
    throw new Error(`${at} is none of go, click, type, press, hover, drag, scroll, wait, tab or edit.`);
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

/** A screen a page is laid out for: its size in CSS pixels, and whether it is a phone's or a tablet's (touch, mobile layout). */
export interface Device {
  width: number;
  height: number;
  mobile: boolean;
}

/** The largest picture browse_take fetches. */
const PICTURE_MOST = 50 * 1024 * 1024;

/** The phone a page is shown on when mobile is asked without a size. */
const PHONE = { width: 390, height: 844 };

/** browse_open's width, height and mobile, checked: a device, null for the pane's own size, or undefined when none was given. */
export function deviceOf(input: Record<string, unknown>): Device | null | undefined {
  const { width, height, mobile } = input;
  if (width === undefined && height === undefined && mobile === undefined) return undefined;
  if (mobile !== undefined && typeof mobile !== 'boolean') throw new Error('mobile is true or false.');
  if (width === undefined && height === undefined) return mobile ? { ...PHONE, mobile: true } : null;
  if (!Number.isInteger(width) || !Number.isInteger(height) || (width as number) < 240 || (height as number) < 240 || (width as number) > 3840 || (height as number) > 2160)
    throw new Error('width and height are given together, whole CSS pixels from 240 to 3840 wide and 2160 high.');
  return { width: width as number, height: height as number, mobile: mobile === true };
}

/** A phone's browser, as a page sees it: Chrome on Android, at the version the Studio's Chromium is. */
const MOBILE_AGENT = `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome?.split('.')[0] ?? '140'}.0.0.0 Mobile Safari/537.36`;

/** One tab: a page of its own in the browser's partition, and the Studio's hold on it over its debugger. */
class Tab {
  attached = false;
  world: number | null = null;
  mainFrame = '';
  script: string | null = null;
  /** The size and kind of screen the agent asked to see this tab's page on; null: the pane's. */
  device: Device | null = null;
  /** A snapshot's refs, until the page changes: the backend node each names, and how. */
  readonly refs = new Map<string, { node: number; label: string }>();

  constructor(
    readonly id: string,
    readonly view: WebContentsView,
  ) {}

  get contents(): WebContents {
    return this.view.webContents;
  }
}

/** What every tab's view is made with: the browser's partition, sandboxed, with no preload. */
const PREFERENCES = { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, safeDialogs: true };

/**
 * The project's browser: its tabs, made the first time one is shown or driven, closed with the project. Only the tab
 * shown is in the window (a view out of sight is not drawn, and answers no input); the agent acts on that tab.
 */
export class Browser {
  private tabs: Tab[] = [];
  private tab: Tab | null = null;
  private made = 0;
  private rules: EditRule[] = [];
  private edits = 0;
  private driver: BrowserState['driver'] = 'person';
  /** The turn whose tool call runs now, and the last turn that called one. */
  private turn: BrowseTurn | null = null;
  private lastTurn: BrowseTurn | null = null;
  /** The site, or local host, the person allowed this once: until the agent leaves it or the turn ends. */
  private once: string | null = null;
  /** A navigation the page tried while the agent drove it, to a site it may not browse. */
  private blocked: string | null = null;
  /** Dialogs the page opened while the agent drove it, dismissed, and tabs it opened. */
  private dialogs: string[] = [];
  private opened: Tab[] = [];
  private refused: string | null = null;
  /** A tab being brought forward, which a step's settling waits for. */
  private switching: Promise<void> = Promise.resolve();
  private mouse: [number, number] = [0, 0];
  /** What a drag the page started carries, while a drag is held (Input.setInterceptDrags). */
  private dragged: unknown = null;
  /** The take recording, the tab it records now, what it did, and why it cannot go on, once it cannot. */
  private take: { recorder: Recorder; stop: AbortController; width: number; height: number; tab: Tab; events: TakeEvent[]; broken?: string; page: Device; scale: number } | null = null;
  /** The window the view is in, the box of it the person's pane gives (null while the pane is closed), and the page's size then. */
  private host: BaseWindow | null = null;
  private readonly windowWaiters = new Set<(closing?: boolean) => void>();
  private rect: Rect | null = null;
  private page = { width: 1280, height: 800 };
  /** When the pane was last given a frame of the take. */
  private shown = 0;

  constructor(
    private readonly deps: {
      /** The window the project's view is in now, or null while it is in none. */
      window(): BaseWindow | null;
      waitingForWindow?(waiting: boolean): void;
      changed(state: BrowserState): void;
      /** A frame of the take being recorded, a JPEG's data URL, a few a second, for the pane to show. */
      frame(frame: string): void;
      ffmpeg(): string;
    },
  ) {}

  state(): BrowserState {
    const contents = this.tab?.contents;
    return {
      url: pageAddress(contents?.getURL()),
      title: contents?.getTitle() ?? '',
      loading: !!contents?.isLoading(),
      canGoBack: !!contents?.navigationHistory.canGoBack(),
      canGoForward: !!contents?.navigationHistory.canGoForward(),
      driver: this.driver,
      ...(this.take ? { seconds: Math.floor(this.take.recorder.clock()) } : {}),
      edits: this.here().map((rule) => describeLine(rule)),
      tabs: this.tabs.map((tab) => ({ id: tab.id, title: tab.contents.getTitle(), url: pageAddress(tab.contents.getURL()), loading: tab.contents.isLoading() })),
      active: this.tab?.id ?? null,
    };
  }

  /** Shows the page over `rect` of the project's window, or puts it away to its pixel (null). */
  show(rect: Rect | null): void {
    this.rect = rect && { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
    if (this.rect) this.page = { width: this.rect.width, height: this.rect.height };
    if (rect && !this.tab) this.ensure();
    this.place();
  }

  /** The project's view moved to another window, or left its window: the browser goes with it, over it. */
  moved(): void {
    this.place();
    for (const check of this.windowWaiters) check();
  }

  private visible(): boolean {
    const window = this.deps.window();
    return !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized();
  }

  /** An editor can be detached, or reattached before its new window is shown. Never open a window or grant consent here. */
  private waitForWindow(signal: AbortSignal): Promise<boolean> {
    return new Promise(resolve => {
      let watching: BaseWindow | null = null;
      const resume = () => check();
      const cancel = () => check(true);
      const check = (closing = false) => {
        watching?.off('show', resume);
        watching?.off('restore', resume);
        const stopped = closing || signal.aborted;
        if (!stopped && !this.visible()) {
          watching = this.deps.window();
          if (watching && !watching.isDestroyed()) {
            watching.on('show', resume);
            watching.on('restore', resume);
          }
          return;
        }
        signal.removeEventListener('abort', cancel);
        this.windowWaiters.delete(check);
        if (!this.windowWaiters.size) this.deps.waitingForWindow?.(false);
        resolve(!stopped);
      };
      this.windowWaiters.add(check);
      signal.addEventListener('abort', cancel, { once: true });
      if (this.windowWaiters.size === 1) this.deps.waitingForWindow?.(true);
      check();
    });
  }

  /** Puts the tab shown in the project's window, over everything else in it, at the pane's box or its pixel; the others out of it. */
  private place(): void {
    const window = this.deps.window();
    if (this.host !== window) {
      this.unhost();
      this.host = window && !window.isDestroyed() ? window : null;
    }
    if (!this.host) return;
    const content = this.host.contentView;
    // The others stay in the window under it, drawn at no size: a view taken out of the window and put back while the
    // pane is closed draws nothing once it opens.
    for (const tab of this.tabs) {
      if (tab === this.tab) continue;
      if (!content.children.includes(tab.view)) content.addChildView(tab.view, 0);
      tab.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }
    const tab = this.tab;
    if (!tab) return;
    if (content.children.at(-1) !== tab.view) {
      if (content.children.includes(tab.view)) content.removeChildView(tab.view);
      content.addChildView(tab.view);
    }
    const rect = this.rect && this.box(tab, this.rect);
    // Shown again at the size its page was emulated at while hidden, a page sees no change and draws nothing more: it
    // is shown a pixel shorter until its emulation is cleared, then at its size.
    const hidden = tab.view.getBounds().width <= 1;
    tab.view.setBounds(rect ? { ...rect, height: rect.height - (hidden ? 1 : 0) } : { x: 0, y: 0, width: 1, height: 1 });
    void this.fit(tab)
      .catch(() => {})
      .then(() => {
        if (hidden && rect && this.tab === tab && this.rect && this.box(tab, this.rect).width === rect.width) tab.view.setBounds(rect);
      });
  }

  /** How much a tab's screen is shrunk to fit the pane: 1 but for a screen larger than it. */
  private scaleOf(device: Device): number {
    return this.rect ? Math.min(1, this.rect.width / device.width, this.rect.height / device.height) : 1;
  }

  /** Where in the pane `tab` shows: all of it, or a screen it was laid out for centred across it, as a phone held up to it. */
  private box(tab: Tab, rect: Rect): Rect {
    const device = this.take?.tab === tab ? null : tab.device;
    if (!device) return rect;
    const scale = this.scaleOf(device);
    const width = Math.min(rect.width, Math.round(device.width * scale));
    return { x: rect.x + Math.floor((rect.width - width) / 2), y: rect.y, width, height: Math.min(rect.height, Math.round(device.height * scale)) };
  }

  private unhost(): void {
    if (!this.host || this.host.isDestroyed()) return;
    const content = this.host.contentView;
    for (const tab of this.tabs) if (content.children.includes(tab.view)) content.removeChildView(tab.view);
  }

  /**
   * The page laid out at the pane's size: by the view itself while it shows, emulated while it is a pixel. A take lays
   * it out at the take's size; the pane shows the take's own frames meanwhile (`frame`), since the view would show only
   * the part of a larger page that fits it, and scaling it scales the frames too.
   */
  private async fit(tab: Tab): Promise<void> {
    if (!tab.attached) return;
    // A take lays its page out at its own size (a device's, drawn at the take's pixels); a device keeps its size, the
    // pane fitting it in; otherwise the pane's size.
    const take = this.take?.tab === tab ? this.take : null;
    const device = take ? take.page : tab.device;
    if (take) {
      const { width, height, mobile } = take.page;
      await this.send(tab, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: take.scale, mobile, screenWidth: width, screenHeight: height });
    } else if (device) {
      // Fitted into the pane, which scales what shows, not the size the page is laid out at.
      await this.send(tab, 'Emulation.setDeviceMetricsOverride', { width: device.width, height: device.height, deviceScaleFactor: device.mobile ? 2 : 0, mobile: device.mobile, scale: this.scaleOf(device), screenWidth: device.width, screenHeight: device.height });
    } else if (this.rect) await this.send(tab, 'Emulation.clearDeviceMetricsOverride');
    else await this.send(tab, 'Emulation.setDeviceMetricsOverride', { width: this.page.width, height: this.page.height, deviceScaleFactor: 0, mobile: false });
    const touch = !!device?.mobile;
    await this.send(tab, 'Emulation.setTouchEmulationEnabled', { enabled: touch, ...(touch ? { maxTouchPoints: 5 } : {}) });
  }

  /** Whether the page shown is a phone's: it is touched, never pointed at (a mouse event sent to it is never answered). */
  private get touch(): boolean {
    return !!(this.take && this.take.tab === this.tab ? this.take.page.mobile : this.tab?.device?.mobile);
  }

  private async finger(type: 'touchStart' | 'touchMove' | 'touchEnd', at?: [number, number]): Promise<void> {
    await this.cdp('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  }

  /** Lays `tab`'s pages out for `device` (null: the pane's size), as a phone's browser when it is mobile, from its next page on. */
  private async lay(tab: Tab, device: Device | null): Promise<void> {
    tab.device = device;
    // Its first page loaded blank, so the debugger answers and the page that follows loads as the device's.
    if (!tab.attached) {
      await tab.contents.loadURL('about:blank');
      await this.attach(tab);
    }
    await this.send(tab, 'Emulation.setUserAgentOverride', device?.mobile ? { userAgent: MOBILE_AGENT, platform: 'Linux armv8l', userAgentMetadata: { platform: 'Android', platformVersion: '10', architecture: '', model: 'K', mobile: true } } : { userAgent: tab.contents.getUserAgent() });
    if (tab === this.tab) this.place();
    await this.fit(tab);
  }

  /** What the person does from the browser's head. */
  async command(command: BrowseCommand): Promise<void> {
    if (command === 'stop') {
      this.take?.stop.abort();
      return;
    }
    // The agent acts on the tab shown: while it drives, the person leaves the tabs as they are.
    if ((command === 'new' || (typeof command === 'object' && !('go' in command))) && this.driver !== 'person') throw new Error('The agent is using the browser: wait for its turn to end, or stop it.');
    if (command === 'new') return this.activate(this.open());
    if (typeof command === 'object' && 'tab' in command) return this.activate(this.tabOf(command.tab));
    if (typeof command === 'object' && 'close' in command) return this.closeTab(this.tabOf(command.close));
    const contents = this.ensure().contents;
    if (command === 'back') contents.navigationHistory.goBack();
    else if (command === 'forward') contents.navigationHistory.goForward();
    else if (command === 'reload') contents.reload();
    else await contents.loadURL(addressOf(command.go).href).catch((error: Error) => {
      // A page the person left before it loaded is no error of theirs.
      if (!/ERR_ABORTED/.test(error.message)) throw error;
    });
  }

  close(): void {
    for (const check of this.windowWaiters) check(true);
    this.take?.stop.abort();
    this.take = null;
    for (const tab of [...this.tabs]) this.closeTab(tab, false);
    this.host = null;
  }

  private tabOf(id: string): Tab {
    const tab = this.tabs.find((each) => each.id === id);
    if (!tab) throw new Error(`There is no tab ${id}: ${this.tabs.map((each) => each.id).join(', ') || 'none is open'}.`);
    return tab;
  }

  /** Closes a tab; the one beside it is shown when it was. */
  private closeTab(tab: Tab, tell = true): void {
    if (this.take?.tab === tab) throw new Error('A take is recording this tab: stop the take first.');
    if (tab.attached && !tab.contents.isDestroyed()) {
      try {
        tab.contents.debugger.detach();
      } catch {
        // Already gone with its page.
      }
    }
    this.drop(tab, tell);
    if (!tab.contents.isDestroyed()) tab.contents.close();
  }

  /** Takes a tab out of the browser, its view out of the window; the one beside it is shown when it was. */
  private drop(tab: Tab, tell = true): void {
    const at = this.tabs.indexOf(tab);
    if (at < 0) return;
    this.tabs.splice(at, 1);
    if (this.host && !this.host.isDestroyed() && this.host.contentView.children.includes(tab.view)) this.host.contentView.removeChildView(tab.view);
    if (this.tab === tab) {
      this.tab = this.tabs[Math.min(at, this.tabs.length - 1)] ?? null;
      this.place();
    }
    if (tell) this.tell(true);
  }

  /** Shows `tab`: the one the person sees and the agent acts on. A take that records goes on recording it. */
  private activate(tab: Tab): Promise<void> {
    this.tab = tab;
    this.place();
    this.tell(true);
    const take = this.take;
    if (take && take.tab !== tab)
      this.switching = this.switching
        .then(() => this.capture(take, tab))
        .catch((error: unknown) => {
          // The take stops at its next step and says why.
          take.broken = `The take could not go on in ${tab.id}: ${error instanceof Error ? error.message : String(error)}`;
        });
    return this.switching;
  }

  /** Moves a take's capture to `tab`, once its page has loaded, and says so in its events. */
  private async capture(take: NonNullable<Browser['take']>, tab: Tab): Promise<void> {
    if (this.take !== take || take.tab === tab) return;
    const from = take.tab;
    take.tab = tab;
    if (from.attached && !from.contents.isDestroyed()) {
      await this.send(from, 'Page.stopScreencast').catch(() => {});
      await this.fit(from).catch(() => {});
    }
    await this.attach(tab);
    await this.fit(tab);
    take.events.push({ t: take.recorder.clock(), kind: 'tab', tab: tab.id, url: tab.contents.getURL() });
    await this.send(tab, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: this.mouse[0], y: this.mouse[1] });
    await this.send(tab, 'Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: take.width, maxHeight: take.height, everyNthFrame: 1 });
  }

  /** Runs one of the browse tools in `turn`: a site allowed once is allowed for that turn only. */
  async run(turn: BrowseTurn, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
    // Wait before resolving the current page, its targets or any permissions, never replay a partially performed action.
    while (!turn.signal.aborted && !this.visible()) {
      if (!await this.waitForWindow(turn.signal)) return text('The browser was stopped.', false);
    }
    if (turn.signal.aborted) return text('The turn was stopped.', false);
    if (this.lastTurn !== turn) this.once = null;
    this.lastTurn = turn;
    this.turn = turn;
    this.driver = 'agent';
    this.blocked = null;
    this.refused = null;
    this.dialogs = [];
    this.opened = [];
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
        const device = deviceOf(input);
        if (input.new_tab === true && this.tabs.length >= MAX_TABS) throw new Error(`${MAX_TABS} tabs are open, the most the browser keeps: close one with browse_tab.`);
        await this.admit(url, turn);
        if (input.new_tab === true || !this.tab) await this.activate(this.open());
        if (device !== undefined) await this.lay(this.current(), device);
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
      case 'browse_take':
        await this.onPage(turn);
        return text(await this.keep(input, turn));
      case 'browse_tab':
        return text(await this.tabCall(input, turn));
      case 'browse_record':
        return await this.record(input, turn);
      default:
        return text(`There is no tool named ${name}.`, false);
    }
  }

  /** browse_tab: the tabs listed, one shown, or one closed. */
  private async tabCall(input: Record<string, unknown>, turn: BrowseTurn): Promise<string> {
    const action = input.action ?? 'list';
    if (action === 'list') return this.list();
    if (typeof input.tab !== 'string') throw new Error('Give the tab, as t2: browse_tab lists them.');
    const tab = this.tabOf(input.tab);
    if (action === 'switch') {
      await this.activate(tab);
      await this.onPage(turn);
      return `${this.where()}\n${await this.snapshot('controls', undefined)}${this.notes()}`;
    }
    if (action === 'close') {
      this.closeTab(tab);
      return `Closed ${tab.id}.\n${this.list()}`;
    }
    throw new Error('action is list, switch or close.');
  }

  /** The tabs, a line each: a page on a site the agent may not browse yet is named by its site alone. */
  private list(): string {
    if (!this.tabs.length) return 'No tab is open: open a page with browse_open.';
    return this.tabs
      .map((tab) => {
        const url = tab.contents.getURL();
        let page = '(empty)';
        if (/^https?:/.test(url)) page = this.permits(url) ? `${tab.contents.getTitle() || '(untitled)'} — ${url}` : `a page on ${siteOf(new URL(url).hostname)}, which you may not browse yet`;
        return `${tab.id}: ${page}${tab === this.tab ? ' (shown)' : ''}`;
      })
      .join('\n');
  }

  /** The tab shown, made the first time it is needed. */
  private ensure(): Tab {
    if (!this.tab) {
      this.tab = this.open();
      this.place();
    }
    return this.tab;
  }

  /** A new tab, not yet shown; `given` is the page a window.open made for it. */
  private open(given?: { webContents?: WebContents; webPreferences?: Record<string, unknown> }): Tab {
    const view = new WebContentsView({
      webPreferences: { ...given?.webPreferences, ...PREFERENCES },
      ...(given?.webContents ? { webContents: given.webContents } : {}),
    });
    const tab = new Tab(`t${++this.made}`, view);
    const contents = view.webContents;
    harden(contents);
    // A new window is a new tab, shown unless the page asked for it behind; it keeps its opener (a sign-in's popup).
    contents.setWindowOpenHandler(({ url, disposition }) => {
      const person = this.driver === 'person';
      if (!(/^https?:\/\//i.test(url) || (person && url === 'about:blank')) || !this.permits(url)) {
        if (!person) this.blocked = url;
        return { action: 'deny' };
      }
      if (this.tabs.length >= MAX_TABS) {
        if (!person) this.refused = url;
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        createWindow: (options) => {
          const opened = this.open(options as { webContents?: WebContents; webPreferences?: Record<string, unknown> });
          if (!person) this.opened.push(opened);
          if (disposition !== 'background-tab' || !person) void this.activate(opened);
          else this.tell(true);
          return opened.contents;
        },
      };
    });
    contents.on('will-navigate', (event) => this.guard(event, event.url));
    contents.on('will-redirect', (event) => this.guard(event, event.url));
    for (const change of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'] as const) contents.on(change as 'did-stop-loading', () => this.tell(true));
    contents.on('render-process-gone', () => {
      tab.world = null;
      this.tell(true);
    });
    // A page that closes itself takes its tab with it, and ends a take that records it.
    contents.once('destroyed', () => {
      if (this.take?.tab === tab) this.take.broken = `The page closed its tab, ${tab.id}.`;
      this.drop(tab);
    });
    contents.debugger.on('detach', () => {
      tab.attached = false;
      tab.world = null;
      tab.script = null;
    });
    contents.debugger.on('message', (_event, method, params) => this.event(tab, method, params));
    this.tabs.push(tab);
    return tab;
  }

  /** The tab the agent acts on. */
  private current(): Tab {
    return this.ensure();
  }

  private contents(): WebContents {
    return this.current().contents;
  }

  /** Tells the person's workspace how the browser stands; `always` even before a page is open. */
  private tell(always = false): void {
    if (this.tabs.length || always) this.deps.changed(this.state());
  }

  /** Whether the agent may be on `url` now, without asking: what a page's own navigation is held to. */
  private permits(raw: string): boolean {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    if (url.protocol === 'about:' && url.href === 'about:blank') return !this.turn;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (!this.turn) return true;
    if (nearby(url.hostname)) return this.once === url.hostname;
    const site = siteOf(url.hostname);
    return this.turn.allowed.has(browseScope(site)) || this.once === site;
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
          ...forSession(browseScope(site), BROWSE_LABEL),
        };
    const answer = await (recorder ? recorder.pause(() => turn.ask(asked)) : turn.ask(asked));
    if (answer === 'deny') throw new Error(`The person declined to let you browse ${site}.`);
    if (turn.signal.aborted || !this.visible()) throw new Error('The browser is no longer active. Open the editor before browsing.');
    // Allowed for the session, the turn's asker keeps it; once, it holds until the agent goes to another site.
    if (answer !== 'session') this.once = site;
    log('browser.site-allowed', { host: url.hostname, answer });
  }

  /** The page the agent acts on is one it may browse: a page the person went to is put to them first. */
  private async onPage(turn: BrowseTurn, recorder?: Recorder): Promise<void> {
    const url = this.tab?.contents.getURL();
    if (!url || url === 'about:blank') throw new Error('No page is open in the tab shown: open one with browse_open.');
    await this.admit(new URL(url), turn, recorder);
    await this.attach(this.current());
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
    await this.attach(this.current());
  }

  /** Waits, at most LOAD_WAIT, for a tab still loading its page. */
  private async loaded(tab: Tab): Promise<void> {
    if (!tab.contents.isLoading()) return;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, LOAD_WAIT);
      tab.contents.once('did-stop-loading', () => {
        clearTimeout(timer);
        done();
      });
    });
  }

  /** The debugger, attached once a page has loaded (a command sent before the first load is never answered). */
  private async attach(tab: Tab): Promise<void> {
    if (tab.attached) return;
    await this.loaded(tab);
    try {
      tab.contents.debugger.attach('1.3');
    } catch (error) {
      throw new Error(`The Studio could not drive the browser: ${error instanceof Error ? error.message : String(error)}`);
    }
    tab.attached = true;
    for (const domain of ['Page', 'DOM', 'Runtime']) await this.send(tab, `${domain}.enable`);
    tab.mainFrame = (await this.send<{ frameTree: { frame: { id: string } } }>(tab, 'Page.getFrameTree')).frameTree.frame.id;
    await this.install(tab);
    await this.fit(tab);
  }

  /** A command to `tab`'s page: async, so a page already gone is a rejection, not a throw. */
  private async send<T = Record<string, unknown>>(tab: Tab, method: string, params?: Record<string, unknown>): Promise<T> {
    // A gesture can span a window close. Never queue a stale coordinate or keystroke for the next visible page.
    if (method.startsWith('Input.') && !this.visible()) throw new Error('The editor is no longer visible. Inspect the page again before acting.');
    return (await tab.contents.debugger.sendCommand(method, params)) as T;
  }

  /** A command to the tab shown. */
  private cdp<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T> {
    return this.send<T>(this.current(), method, params);
  }

  private event(tab: Tab, method: string, params: Record<string, unknown>): void {
    switch (method) {
      case 'Runtime.executionContextCreated': {
        const context = params.context as { id: number; name: string; auxData?: { frameId?: string } };
        if (context.name === WORLD && context.auxData?.frameId === tab.mainFrame) tab.world = context.id;
        break;
      }
      case 'Runtime.executionContextDestroyed':
        if (params.executionContextId === tab.world) tab.world = null;
        break;
      case 'Runtime.executionContextsCleared':
        tab.world = null;
        break;
      case 'Page.frameNavigated': {
        const frame = params.frame as { id: string; parentId?: string };
        if (!frame.parentId) {
          tab.mainFrame = frame.id;
          tab.refs.clear();
        }
        break;
      }
      case 'Page.screencastFrame': {
        void this.send(tab, 'Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
        if (this.take?.tab !== tab) break;
        this.take.recorder.frame(Buffer.from(String(params.data), 'base64'));
        const now = performance.now();
        if (now - this.shown >= 1000 / SHOWN_FPS) {
          this.shown = now;
          this.deps.frame(`data:image/jpeg;base64,${String(params.data)}`);
        }
        break;
      }
      case 'Input.dragIntercepted':
        this.dragged = params.data;
        break;
      case 'Page.javascriptDialogOpening':
        // A dialog stops the page until it is answered: while the agent drives, it is dismissed and said.
        if (this.driver !== 'person') {
          this.dialogs.push(squash(params.message).slice(0, 200));
          void this.send(tab, 'Page.handleJavaScriptDialog', { accept: params.type === 'alert' || params.type === 'beforeunload' }).catch(() => {});
        }
        break;
    }
  }

  /** The Studio's page script, with the rules, run in every document of `tab` from its start. */
  private async install(tab: Tab): Promise<void> {
    if (tab.script) await this.send(tab, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.script });
    tab.script = (await this.send<{ identifier: string }>(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: pageScript(this.rules), worldName: WORLD })).identifier;
  }

  /** The Studio's isolated world in the tab's page as it is now, made and given the rules if the page has none. */
  private async worldId(tab = this.current()): Promise<number> {
    await this.attach(tab);
    if (tab.world !== null) return tab.world;
    const { executionContextId } = await this.send<{ executionContextId: number }>(tab, 'Page.createIsolatedWorld', { frameId: tab.mainFrame, worldName: WORLD });
    tab.world = executionContextId;
    await this.evaluate(pageScript(this.rules), tab);
    return executionContextId;
  }

  private async evaluate<T>(expression: string, tab = this.current()): Promise<T> {
    const contextId = await this.worldId(tab);
    const evaluated = await this.send<Evaluated>(tab, 'Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true });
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
      const ref = this.current().refs.get(input.ref);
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

  /** The element at a point of the viewport, if any, and what it is. */
  private async at(point: Point): Promise<{ objectId: string | null; info: ElementInfo | null }> {
    const [vw, vh] = await this.evaluate<[number, number]>('[innerWidth, innerHeight]');
    if (point[0] >= vw || point[1] >= vh) throw new Error(`(${point[0]}, ${point[1]}) is outside the page's viewport, ${vw}×${vh}: scroll first, or give a point inside it.`);
    const contextId = await this.worldId();
    const found = await this.cdp<Evaluated>('Runtime.evaluate', { expression: `document.elementFromPoint(${point[0]}, ${point[1]})`, contextId });
    const objectId = found.result.objectId ?? null;
    return { objectId, info: objectId ? await this.info(objectId) : null };
  }

  /** What an action points at, from a ref, a target or a point `at`, brought into view, with where to point. */
  private async reach(input: Record<string, unknown>, smooth = false): Promise<{ objectId: string | null; label: string; info: ElementInfo | null; at: [number, number] }> {
    if (input.at !== undefined) {
      const point = pointOf(input.at, 'at');
      return { ...(await this.at(point)), label: spotText(point), at: point };
    }
    const { objectId, label } = await this.element(input);
    return { objectId, label, ...(await this.aim(objectId, label, smooth)) };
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
    // A phone has no pointer to move: the move is kept (a take draws it), not sent.
    if (this.touch && type === 'mouseMoved') return;
    await this.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], ...extra });
  }

  /** Moves the pointer to `to`, over `seconds` (at once when 0), so the page sees it pass. */
  private async move(to: [number, number], seconds: number, held: Record<string, unknown> = {}): Promise<void> {
    const from = this.mouse;
    const frames = Math.max(1, Math.round(seconds * 60));
    for (let i = 1; i <= frames; i++) {
      const t = ease(i / frames);
      const at: [number, number] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      if (this.touch && Object.keys(held).length) await this.finger('touchMove', at);
      else await this.pointer('mouseMoved', at, held);
      if (frames > 1) await sleep(1000 / 60);
    }
    this.mouse = to;
  }

  private async click(at: [number, number]): Promise<void> {
    if (this.touch) {
      await this.finger('touchStart', at);
      await sleep(50);
      await this.finger('touchEnd');
      return;
    }
    await this.pointer('mousePressed', at, { button: 'left', clickCount: 1 });
    await sleep(50);
    await this.pointer('mouseReleased', at, { button: 'left', clickCount: 1 });
  }

  /**
   * Drags from `from` to `to` over `seconds`, the button held: a pointer drag (a slider, a sorted list) as the page sees
   * the moves, and a drag the page starts itself (draggable, a file onto a canvas) dropped where it ends.
   */
  private async drag(from: [number, number], to: [number, number], seconds: number): Promise<void> {
    if (this.touch) {
      await this.move(from, 0);
      await this.finger('touchStart', from);
      await sleep(80);
      await this.move(to, Math.max(seconds, 0.2), { touch: true });
      await this.finger('touchEnd');
      return;
    }
    await this.cdp('Input.setInterceptDrags', { enabled: true });
    this.dragged = null;
    try {
      await this.move(from, 0);
      await this.pointer('mousePressed', from, { button: 'left', buttons: 1, clickCount: 1 });
      await sleep(80);
      await this.move(to, Math.max(seconds, 0.2), { button: 'left', buttons: 1 });
      if (this.dragged) for (const type of ['dragEnter', 'dragOver', 'drop']) await this.cdp('Input.dispatchDragEvent', { type, x: to[0], y: to[1], data: this.dragged });
      await this.pointer('mouseReleased', to, { button: 'left', buttons: 0, clickCount: 1 });
    } finally {
      this.dragged = null;
      await this.cdp('Input.setInterceptDrags', { enabled: false }).catch(() => {});
    }
  }

  private async press(name: string): Promise<void> {
    const key = KEYS[name]!;
    const said = name === 'Space' ? ' ' : name;
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: said, code: key.code, windowsVirtualKeyCode: key.key, ...(key.text ? { text: key.text } : {}) });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: said, code: key.code, windowsVirtualKeyCode: key.key });
  }

  /** Scrolls by `by` pixels with the wheel, over `seconds` (at once when 0). */
  private async wheel(by: number, seconds: number, over?: [number, number]): Promise<void> {
    const [vw, vh] = await this.evaluate<[number, number]>('[innerWidth, innerHeight]');
    const middle: [number, number] = over ?? [vw / 2, vh / 2];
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
    await this.switching;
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
    if (action === 'back' || action === 'forward' || action === 'reload') {
      const history = this.contents().navigationHistory;
      if (action === 'back' && !history.canGoBack()) throw new Error('There is no page before this one in this tab.');
      if (action === 'forward' && !history.canGoForward()) throw new Error('There is no page after this one in this tab.');
      if (action === 'back') history.goBack();
      else if (action === 'forward') history.goForward();
      else this.contents().reload();
      await this.settle();
      return action === 'reload' ? 'Reloaded the page.' : `Went ${action}.`;
    }
    if (action === 'wait') return await this.wait(input, turn);
    if (action === 'drag') {
      const from = await this.reach(input);
      if (from.info?.file) throw new Error('That picks a file from this computer: the agent never does. Ask the person to.');
      let to: [number, number];
      let where: string;
      if (input.to !== undefined && typeof input.to !== 'string') {
        to = pointOf(input.to, 'to');
        where = spotText(to);
      } else if (typeof input.to === 'string') {
        // Not scrolled to: that would move what is dragged. Where it ends is in view already.
        const target = parseTarget(input.to);
        const objectId = await this.find(target);
        if (!objectId) throw new Error(`Nothing on the page is ${targetText(target)}.`);
        const { box, viewport } = await this.info(objectId);
        to = [box[0] + box[2] / 2, box[1] + box[3] / 2];
        if (to[0] < 0 || to[1] < 0 || to[0] > viewport[0] || to[1] > viewport[1]) throw new Error(`${targetText(target)} is out of view: scroll so both ends of the drag show.`);
        where = targetText(target);
      } else throw new Error('Give where the drag ends, to: a target, or a point [x, y].');
      await this.drag(from.at, to, 0.4);
      await this.settle();
      return `Dragged ${from.label} to ${where}.`;
    }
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
    if (action === 'scroll' && input.ref === undefined && input.target === undefined && input.at === undefined) {
      const by = input.by === undefined ? 600 : Number(input.by);
      if (!Number.isFinite(by)) throw new Error('by is a number of pixels, down when above 0.');
      await this.wheel(by, 0);
      await sleep(300);
      return `Scrolled ${by > 0 ? 'down' : 'up'} ${Math.abs(by)} px.`;
    }
    const { objectId, label, info, at } = await this.reach(input);
    switch (action) {
      case 'click':
        if (info?.file) throw new Error('That picks a file from this computer: the agent never does. Ask the person to.');
        if (info) await this.confirm(info, label, turn);
        await this.move(at, 0);
        await this.click(at);
        await this.settle();
        return `Clicked ${label}.`;
      case 'hover':
        if (this.touch) throw new Error('This tab shows its page as a phone, where nothing hovers: tap it with click, or browse_open it without mobile.');
        await this.move(at, 0);
        await sleep(300);
        return `The pointer is over ${label}.`;
      case 'scroll':
        if (input.at !== undefined) {
          await this.wheel(input.by === undefined ? 600 : Number(input.by) || 0, 0, at);
          await sleep(300);
          return `Scrolled at ${label}.`;
        }
        return `Scrolled ${label} into view.`;
      case 'type': {
        if (typeof input.text !== 'string') throw new Error('Give the text to type.');
        if (info?.secret) throw new Error('That field takes a password, a card or a one-time code: the agent never types into it. Ask the person to.');
        await this.move(at, 0);
        await this.click(at);
        if (input.append !== true && objectId) await this.on(objectId, 'function () { this.focus(); if (typeof this.select === "function") this.select(); else document.execCommand("selectAll"); }');
        await this.cdp('Input.insertText', { text: input.text });
        return `Typed into ${label}.`;
      }
      case 'select': {
        if (!info?.select || !objectId) throw new Error(`${label} is not a list to choose from: click it, and then the option.`);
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
        throw new Error('action is one of click, type, press, hover, scroll, select, drag, wait, back, forward and reload.');
    }
  }

  /** browse_act's wait: a few seconds, or until a target shows (or, with gone, no longer shows), at most `seconds`. */
  private async wait(input: Record<string, unknown>, turn: BrowseTurn): Promise<string> {
    const most = input.seconds === undefined ? (input.target === undefined ? 1 : 10) : Number(input.seconds);
    if (!(most >= 0 && most <= 30)) throw new Error('seconds is from 0 to 30.');
    if (input.target === undefined) {
      await sleep(most * 1000);
      return `Waited ${most} s.`;
    }
    const target = parseTarget(input.target);
    const gone = input.gone === true;
    const until = Date.now() + most * 1000;
    for (;;) {
      const objectId = await this.find(target).catch(() => null);
      const box = objectId ? (await this.info(objectId).catch(() => null))?.box : undefined;
      const shown = !!box && box[2] > 0 && box[3] > 0;
      if (shown !== gone) return `${targetText(target)} ${gone ? 'no longer shows' : 'shows'}.`;
      if (turn.signal.aborted) throw new Error('The turn was stopped.');
      if (Date.now() > until) throw new Error(`${targetText(target)} ${gone ? 'still shows' : 'did not show'} after ${most} s.`);
      await sleep(250);
    }
  }

  /** The page as a list of what it holds: its controls (and its words, in text mode), each named and given a ref. */
  private async snapshot(mode: 'controls' | 'text', query: string | undefined): Promise<string> {
    await this.attach(this.current());
    const { nodes } = await this.cdp<{ nodes: AXNode[] }>('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const refs = this.current().refs;
    refs.clear();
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
          const ref = `e${refs.size + 1}`;
          const label = `${role}${name ? ` ${JSON.stringify(name.slice(0, 150))}` : ''}`;
          refs.set(ref, { node: node.backendDOMNodeId, label });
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
    const head = `Viewport ${vw}×${vh}${this.current().device?.mobile ? ' (a phone: touch, mobile layout)' : ''}, scrolled to ${y} of ${height} px.`;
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
    const shown = this.current();
    await this.install(shown);
    await this.evaluate(pageScript(this.rules), shown);
    // The other tabs take the rules too; one that cannot is given them as its next page loads.
    for (const tab of this.tabs) {
      if (tab === shown || !tab.attached) continue;
      await this.install(tab).catch(() => {});
      await this.evaluate(pageScript(this.rules), tab).catch(() => {});
    }
    this.tell();
  }

  /** The rules in force on the page shown. */
  private here(): EditRule[] {
    const url = this.tab?.contents.getURL();
    if (!url || !/^https?:/.test(url)) return [];
    const { origin, pathname, hostname } = new URL(url);
    return this.rules.filter((rule) => (rule.scope === 'page' ? rule.where === origin + pathname : hostname === rule.where || hostname.endsWith(`.${rule.where}`)));
  }

  private async shot(): Promise<ToolOutcome> {
    const { data } = await this.cdp<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    // Sent fitted (ADR 0066); the panel keeps the screenshot as the page gave it.
    const bytes = Buffer.from(data, 'base64');
    const { data: jpeg, width: shown } = forAgent(nativeImage.createFromBuffer(bytes), { bytes, ext: 'jpg' });
    const [vw, vh] = await this.evaluate<[number, number]>('[innerWidth, innerHeight]');
    const scale = vw / shown;
    const caption = `${this.where()}\nViewport ${vw}×${vh} px${Math.abs(scale - 1) > 0.01 ? `, shown at ${shown} wide: a point [x, y] in this picture is [x × ${scale.toFixed(3)}, y × ${scale.toFixed(3)}] in the page` : ', shown at that size'}.`;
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

  /**
   * browse_take: a picture from the page into the project's media/, never over a file: an image element's own picture
   * (fetched with the browser's sign-ins, as the page got it), an SVG drawn in the page as an .svg, or a PNG of any other
   * element, of what shows of the page, or of the whole page. Its credit names the page, its licence not stated.
   */
  private async keep(input: Record<string, unknown>, turn: BrowseTurn): Promise<string> {
    const name = input.name;
    if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(name)) throw new Error("name is the file's name in media/, lower case with digits and hyphens, as pricing-table.");
    const url = this.contents().getURL();
    let bytes: Buffer | null = null;
    let ext = 'png';
    let what: string;
    let note = '';
    if (input.ref !== undefined || input.target !== undefined) {
      const { objectId, label } = await this.element(input);
      const own =
        input.shot === true
          ? null
          : await this.on<{ src?: string; svg?: string } | null>(
              objectId,
              `function () {
                const picture = this instanceof HTMLImageElement ? this : this.querySelector?.(':scope > img, :scope > picture > img');
                if (picture && (picture.currentSrc || picture.src)) return { src: picture.currentSrc || picture.src };
                const svg = this instanceof SVGSVGElement ? this : this instanceof SVGElement ? this.ownerSVGElement : this.querySelector?.(':scope > svg');
                if (!svg) return null;
                const copy = svg.cloneNode(true);
                copy.querySelectorAll('script, foreignObject').forEach((e) => e.remove());
                for (const e of [copy, ...copy.querySelectorAll('*')]) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) e.removeAttribute(a.name);
                copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
                const box = svg.getBoundingClientRect();
                if (!copy.getAttribute('width')) copy.setAttribute('width', String(Math.round(box.width)));
                if (!copy.getAttribute('height')) copy.setAttribute('height', String(Math.round(box.height)));
                if (!copy.getAttribute('color')) copy.setAttribute('color', getComputedStyle(svg).color);
                return { svg: new XMLSerializer().serializeToString(copy) };
              }`,
            );
      if (own?.svg) {
        bytes = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${own.svg}`);
        ext = 'svg';
        what = `the SVG ${label} draws`;
        note = ' Styles the page gives it from its style sheets are not in the file: look at it, or keep a shot of it with shot: true.';
      } else if (own?.src) {
        const picture = await this.picture(own.src).catch((error: Error) => {
          note = ` Its own picture could not be kept (${error.message}), so this is a shot of it as it shows.`;
          return null;
        });
        if (picture) {
          ({ bytes, ext } = picture);
          what = `the picture ${label} shows, as the page has it`;
        } else what = `a shot of ${label}`;
      } else what = `a shot of ${label}`;
      if (!bytes) {
        const { info } = await this.aim(objectId, label, false);
        const [x, y, width, height] = info.box;
        const [sx, sy] = await this.evaluate<[number, number]>('[scrollX, scrollY]');
        bytes = await this.png({ clip: { x: x + sx, y: y + sy, width, height, scale: 1 } });
      }
    } else if (input.full === true) {
      const [width, height] = await this.evaluate<[number, number]>('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
      const tall = Math.min(height, 16_000);
      bytes = await this.png({ captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: tall, scale: 1 } });
      what = 'a shot of the whole page';
      if (tall < height) note = ` The page is ${height} px long: the shot keeps its first ${tall}.`;
    } else {
      bytes = await this.png({});
      what = 'a shot of the page as it shows';
    }
    let file = '';
    await turn.record(async () => {
      file = await intoMedia(turn.dir, name, bytes!, ext, true);
      await credit(turn.dir, file, { title: this.contents().getTitle() || name, author: 'not given', licence: NOT_STATED, source: new URL(url).hostname, page: url, changes: what });
    });
    const size = ext === 'svg' ? '' : (() => {
      const { width, height } = nativeImage.createFromBuffer(bytes!).getSize();
      return width ? `${width}×${height}, ` : '';
    })();
    log('browser.kept', { host: new URL(url).hostname, ext, bytes: bytes.length });
    return [
      `Saved ${file} (${size}${sizeOf(bytes.length)}): ${what}, from ${url}.${note}`,
      'Its credit is in media/credits.json, its licence not stated: whether the film may show it is the person\'s to confirm in the check, and a product\'s own pages are usually theirs to show.',
      'Use it as:',
      ...howToUse(file, 'image'),
    ].join('\n');
  }

  /** A PNG of the tab's page: what shows, or `params`' clip of it. */
  private async png(params: Record<string, unknown>): Promise<Buffer> {
    const { data } = await this.cdp<{ data: string }>('Page.captureScreenshot', { format: 'png', ...params });
    return Buffer.from(data, 'base64');
  }

  /** A picture the page shows, by its address, fetched as the page got it (with the browser's sign-ins). */
  private async picture(src: string): Promise<{ bytes: Buffer; ext: string }> {
    let bytes: Buffer;
    if (src.startsWith('data:')) {
      const comma = src.indexOf(',');
      bytes = /;base64$/i.test(src.slice(0, comma)) ? Buffer.from(src.slice(comma + 1), 'base64') : Buffer.from(decodeURIComponent(src.slice(comma + 1)));
    } else if (/^https?:/i.test(src)) {
      const response = await this.contents().session.fetch(src, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`its address answered ${response.status}`);
      if (Number(response.headers.get('content-length') ?? 0) > PICTURE_MOST) throw new Error('it is over 50 MB');
      bytes = Buffer.from(await response.arrayBuffer());
    } else throw new Error('the page made it itself');
    if (bytes.length > PICTURE_MOST) throw new Error('it is over 50 MB');
    const type = mediaTypeOf(bytes);
    if (type?.kind === 'image') return { bytes, ext: type.ext };
    if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(bytes.subarray(0, 4096).toString('utf8'))) throw new Error('it is an SVG file, which may hold scripts');
    throw new Error('it is not a JPEG, PNG, WebP or GIF');
  }

  private where(): string {
    const tab = this.current();
    const url = tab.contents.getURL();
    // A page the agent may not browse yet (one back or forward led to) is named by its site alone.
    const line = /^https?:/.test(url) && !this.permits(url) ? `a page on ${siteOf(new URL(url).hostname)}, which you may not browse yet: act on it to ask the person` : `${tab.contents.getTitle() || '(untitled)'} — ${url}`;
    return this.tabs.length > 1 ? `Tab ${tab.id} of ${this.tabs.length} (${this.tabs.map((each) => each.id).join(', ')}): ${line}` : line;
  }

  /** What the page did meanwhile that the agent should know. */
  private notes(): string {
    const said: string[] = [];
    if (this.blocked) said.push(`The page tried to go to ${this.blocked}, a site you may not browse yet: open it with browse_open to ask the person.`);
    for (const dialog of this.dialogs) said.push(`The page showed a dialog, dismissed: “${dialog}”.`);
    for (const tab of this.opened) said.push(`The page opened ${tab.contents.getURL() || 'a page'} in a new tab, ${tab.id}${tab === this.tab ? ', shown now: browse_tab switches back' : ''}.`);
    if (this.refused) said.push(`The page tried to open ${this.refused} in a new tab, but ${MAX_TABS} are open, the most the browser keeps: close one with browse_tab.`);
    return said.length ? `\n${said.join('\n')}` : '';
  }

  private async record(input: Record<string, unknown>, turn: BrowseTurn): Promise<ToolOutcome> {
    const name = takeName(input.name);
    // A tab shown as a device is recorded as one: its page at the device's size, drawn at the take's pixels.
    const device = this.tab?.device;
    let width: number;
    let height: number;
    let page: Device;
    if (device) {
      width = input.width === undefined ? device.width * (device.mobile ? 2 : 1) : Number(input.width);
      height = Math.round((device.height * width) / device.width);
      if (input.height !== undefined && Math.abs(Number(input.height) - height) > 1)
        throw new Error(`This tab shows its page on a ${device.width}×${device.height} screen, and a take keeps that shape: give width alone (${width} wide is ${height} high).`);
      page = device;
    } else {
      width = input.width === undefined ? 1920 : Number(input.width);
      height = input.height === undefined ? 1080 : Number(input.height);
      page = { width, height, mobile: false };
    }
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
        outcome = await this.recordInto(name, width, height, page, steps, turn, stop);
      });
    } finally {
      turn.signal.removeEventListener('abort', abort);
    }
    return outcome ?? text('The take was not recorded.', false);
  }

  private async recordInto(wanted: string, width: number, height: number, page: Device, steps: Step[], turn: BrowseTurn, stop: AbortController): Promise<ToolOutcome> {
    const files = await takeFiles(turn.dir, wanted);
    if ('go' in steps[0]!) {
      // The take opens on its first page already loaded.
      await this.load(steps[0].go.href);
      steps = steps.slice(1);
    }
    const first = this.current();
    await this.attach(first);
    const recorder = new Recorder(this.deps.ffmpeg(), files.part, width, height);
    const timer = setInterval(() => this.tell(), 500);
    const events: TakeEvent[] = [];
    const take: NonNullable<Browser['take']> = { recorder, stop, width, height, tab: first, events, page, scale: width / page.width };
    this.take = take;
    await this.fit(first);
    this.driver = 'recording';
    this.tell();
    let ended: string | undefined;
    let failed = false;
    const url = this.contents().getURL();
    this.mouse = [page.width / 2, page.height / 2];
    try {
      await this.pointer('mouseMoved', this.mouse);
      await this.send(first, 'Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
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
        // Pause only between complete steps. The next step must still resolve its targets and ask for approval.
        if (!this.visible() && !await recorder.pause(() => this.waitForWindow(stop.signal))) {
          if (turn.signal.aborted) throw new Error('The turn was stopped.');
          ended = 'The person stopped the take.';
          break;
        }
        if (take.broken) {
          ended = take.broken;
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
      await this.switching;
      await this.send(take.tab, 'Page.stopScreencast').catch(() => {});
      const seconds = await recorder.finish(files.clip);
      const edits = this.here().map(describeEdit);
      await writeRecord(files.record, { take: 1, width, height, fps: TAKE_FPS, seconds, url, edits, events, ...(ended ? { ended } : {}) });
      log('browser.take', { host: new URL(url).hostname, seconds, steps: steps.length, ended: !!ended });
      const clip = `${TAKES}/${files.name}.mp4`;
      const kept = `${clip}, ${seconds.toFixed(1)} s at ${width}×${height}, ${TAKE_FPS} fps, with what each step did in ${TAKES}/${files.name}.json (${events.length} events${edits.length ? `, ${edits.length} page edits` : ''})`;
      const said = ended
        ? [`The take ended early: ${ended}`, `What it recorded up to then is kept as ${kept}: record it again, or use it if it shows enough.`]
        : [`Recorded ${kept}.`, 'Draw it with <Video> and the pointer from its events, as the film skill says under "Screen takes".'];
      return text(`${said.join('\n')}${this.notes()}`, !failed);
    } catch (error) {
      await this.send(take.tab, 'Page.stopScreencast').catch(() => {});
      await recorder.discard();
      throw error;
    } finally {
      clearInterval(timer);
      if (this.take === take) this.take = null;
      if (!take.tab.contents.isDestroyed()) {
        if (take.tab === this.tab) this.place();
        await this.fit(take.tab).catch(() => {});
      }
    }
  }

  /** Plays one step of a take, keeping what it did. */
  private async step(step: Step, events: TakeEvent[], recorder: Recorder, turn: BrowseTurn, signal: AbortSignal): Promise<void> {
    const now = () => recorder.clock();
    // The page moves in its CSS pixels; the take's events, and the points its steps give, are in the take's.
    const k = this.take?.scale ?? 1;
    const px = (point: [number, number]): [number, number] => [Math.round(point[0] * k), Math.round(point[1] * k)];
    const box = (info: ElementInfo): Box => info.box.map((v) => Math.round(v * k)) as Box;
    const css = (point: Point): Point => [point[0] / k, point[1] / k];
    const reach = async (target: Target) => {
      const objectId = await this.waitFor(target, signal);
      const label = targetText(target);
      const aimed = await this.aim(objectId, label, true);
      return { objectId, label, ...aimed };
    };
    // An element is found as a person would, waiting for it; a point is where it is now.
    const spot = async (where: Spot): Promise<{ label: string; info: ElementInfo | null; at: [number, number] }> => {
      if (!isPoint(where)) return await reach(where);
      return { ...(await this.at(css(where))), label: spotText(where), at: css(where) };
    };
    const glide = async (to: [number, number]) => {
      const from = this.mouse;
      const seconds = Math.min(0.9, Math.max(0.35, Math.hypot(to[0] - from[0], to[1] - from[1]) / 1400));
      events.push({ t: now(), kind: 'move', from: px(from), to: px(to), seconds });
      await this.move(to, seconds);
    };
    if ('go' in step) {
      await this.admit(step.go, turn, recorder);
      events.push({ t: now(), kind: 'go', url: step.go.href });
      await this.load(step.go.href);
    } else if ('click' in step) {
      const { info, at, label } = await spot(step.click);
      if (info?.file) throw new Error('That picks a file from this computer: a take never does.');
      if (info) await recorder.pause(() => this.confirm(info, label, turn));
      await glide(at);
      events.push({ t: now(), kind: 'click', at: px(at), box: info ? box(info) : [...px(at), 0, 0], target: label });
      await this.click(at);
      await this.settle();
    } else if ('hover' in step) {
      const { at } = await spot(step.hover);
      await glide(at);
      await sleep(400);
    } else if ('drag' in step) {
      const from = await spot(step.drag);
      if (from.info?.file) throw new Error('That picks a file from this computer: a take never does.');
      // Where it ends is found without scrolling, which would move what is dragged.
      let to: [number, number];
      if (isPoint(step.to)) to = css(step.to);
      else {
        const { box: [x, y, w, h], viewport } = await this.info(await this.waitFor(step.to, signal));
        to = [x + w / 2, y + h / 2];
        if (to[0] < 0 || to[1] < 0 || to[0] > viewport[0] || to[1] > viewport[1]) throw new Error(`${targetText(step.to)} is out of view: scroll so both ends of the drag show.`);
      }
      await glide(from.at);
      events.push({ t: now(), kind: 'drag', from: px(from.at), to: px(to), seconds: step.seconds, target: from.label });
      await this.drag(from.at, to, step.seconds);
      this.mouse = to;
      await this.settle();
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
      if (typeof step.scroll === 'number') by = step.scroll / k;
      else {
        const objectId = await this.waitFor(step.scroll, signal);
        const info = await this.info(objectId);
        by = Math.round(info.box[1] + info.box[3] / 2 - info.viewport[1] / 2);
      }
      events.push({ t: now(), kind: 'scroll', by: Math.round(by * k), seconds: step.seconds });
      await this.wheel(by, step.seconds);
      await sleep(150);
    } else if ('tab' in step) {
      // Put to the person before the take shows it.
      const tab = this.tabOf(step.tab);
      const url = tab.contents.getURL();
      if (!/^https?:/.test(url)) throw new Error(`${tab.id} has no page open.`);
      await this.admit(new URL(url), turn, recorder);
      await this.activate(tab);
      await this.switching;
      if (this.take?.broken) throw new Error(this.take.broken);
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

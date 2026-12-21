import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { BaseWindow } from 'electron';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attributeRefusal, cleanCss, editRule, parseTarget, targetText } from '../browser-edits';
import { freeName, takeName } from '../browser-take';
import { siteOf } from '../approvals';
import { addressOf, Browser, type BrowseTurn, deviceOf, guarded, pointOf, stepsOf } from '../browser';
import { nearby } from '../mcp';

vi.mock('electron', () => ({}));

describe('browser calls while the project has no visible editor', () => {
  function setup() {
    let host: BaseWindow | null = null;
    const waiting: boolean[] = [];
    const controller = new AbortController();
    const ask = vi.fn<BrowseTurn['ask']>().mockResolvedValue('deny');
    const turn: BrowseTurn = { dir: '', signal: controller.signal, allowed: new Set(), ask, record: run => run() };
    const browser = new Browser({ window: () => host, changed() {}, frame() {}, ffmpeg: () => '', waitingForWindow: value => waiting.push(value) });
    const attach = (minimized = false) => {
      const window = Object.assign(new EventEmitter(), {
        contentView: { children: [] }, visible: false, minimized,
        isDestroyed: () => false, isVisible() { return this.visible; }, isMinimized() { return this.minimized; },
      });
      host = window as unknown as BaseWindow;
      browser.moved();
      return window;
    };
    const detach = () => { host = null; browser.moved(); };
    const open = () => browser.run(turn, 'browse_open', { url: 'https://example.com' });
    return { browser, turn, waiting, controller, ask, attach, detach, open };
  }

  it('waits for the replacement window to show and still requires approval', async () => {
    const { open, ask, waiting, attach } = setup();
    const result = open();
    const editor = attach();
    expect(waiting).toEqual([true]);
    expect(ask).not.toHaveBeenCalled();
    editor.visible = true;
    editor.emit('show');
    expect(await result).toMatchObject({ ok: false, text: expect.stringContaining('declined') });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(waiting).toEqual([true, false]);
    expect(editor.eventNames()).toEqual([]);
  });

  it('ignores a former window and resumes once the current editor is restored', async () => {
    const { browser, turn, waiting, attach, detach } = setup();
    const old = attach(true);
    const result = browser.run(turn, 'browse_tab', {});
    detach();
    expect(old.eventNames()).toEqual([]);
    const editor = attach(true);
    editor.visible = true;
    editor.emit('show');
    expect(waiting).toEqual([true]);
    editor.minimized = false;
    editor.emit('restore');
    expect(await result).toMatchObject({ ok: true });
    expect(waiting).toEqual([true, false]);
    expect(editor.eventNames()).toEqual([]);
  });

  it.each(['abort', 'dispose'])('does not run pending calls after %s', async mode => {
    const { browser, controller, waiting, ask, open, attach } = setup();
    const editor = attach();
    const calls = [open(), open()];
    if (mode === 'abort') controller.abort(); else browser.close();
    editor.visible = true;
    editor.emit('show');
    expect((await Promise.all(calls)).map(call => call.ok)).toEqual([false, false]);
    expect(ask).not.toHaveBeenCalled();
    expect(waiting).toEqual([true, false]);
    expect(editor.eventNames()).toEqual([]);
  });
});

describe('the sites the person is asked about', () => {
  it.each([
    ['www.example.com', 'example.com'],
    ['app.stripe.com', 'stripe.com'],
    ['news.bbc.co.uk', 'bbc.co.uk'],
    ['www.gov.cn', 'www.gov.cn'],
    ['shop.example.com.cn', 'example.com.cn'],
    ['EXAMPLE.COM.', 'example.com'],
    ['localhost', 'localhost'],
    ['192.168.1.20', '192.168.1.20'],
    ['[::1]', '::1'],
  ])('%s is %s', (host, site) => expect(siteOf(host)).toBe(site));

  it('reads an address as a link on the web, https when it names no scheme', () => {
    expect(addressOf('example.com/pricing').href).toBe('https://example.com/pricing');
    expect(addressOf('localhost:3000').href).toBe('https://localhost:3000/');
    expect(addressOf('http://127.0.0.1:8080/a').href).toBe('http://127.0.0.1:8080/a');
  });

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'oms-preview://film/index.html', 'chrome://settings', 'devtools://devtools'])(
    'opens no %s',
    (raw) => expect(() => addressOf(raw)).toThrow(/only http and https/),
  );

  it('asks of this computer and its network as save_media refuses them', () => {
    for (const host of ['localhost', '127.0.0.1', '10.0.0.4', '192.168.1.20', '169.254.169.254', 'printer.local', '[::1]']) expect(nearby(new URL(`http://${host}/`).hostname)).toBe(true);
    expect(nearby('example.com')).toBe(false);
  });
});

describe('the clicks the person is asked about', () => {
  it.each(['Send', 'Publish now', 'Buy', 'Place order', 'Delete account', 'Remove', 'Subscribe', 'Checkout', '提交', '立即购买', '删除'])('asks before %s', (name) =>
    expect(guarded({ submit: false, name })).toBe(true),
  );
  it.each(['Learn more', 'Pricing', 'Search', 'Next', 'Posters', 'Orderly', 'Sign up'])('clicks %s without asking', (name) => expect(guarded({ submit: false, name })).toBe(false));
  it('asks before a submit whatever it says', () => expect(guarded({ submit: true, name: 'Go' })).toBe(true));
});

describe('targets', () => {
  it('reads a role and a name, words, or a selector, and writes them back', () => {
    expect(parseTarget('button "Start free"')).toEqual({ kind: 'role', role: 'button', name: 'Start free' });
    expect(parseTarget('text "Hello, \\"you\\""')).toEqual({ kind: 'text', text: 'Hello, "you"' });
    expect(parseTarget('css ".account > span"')).toEqual({ kind: 'css', selector: '.account > span' });
    for (const raw of ['button "Start free"', 'text "a \\"b\\""', 'css "#x"']) expect(targetText(parseTarget(raw))).toBe(raw);
  });
  it.each(['', 'button', '"Start"', 'button Start', 'link ""'])('refuses %j', (raw) => expect(() => parseTarget(raw)).toThrow());
});

describe('page edits', () => {
  const where = { page: 'https://example.com/a', site: 'example.com' };

  it('keeps a style sheet from reaching beyond the page', () => {
    const css = cleanCss('@import url(https://evil.test/x.css); .a { background: url("https://evil.test/p.png"); width: expression(alert(1)) } /* x */ </style><script>');
    expect(css).not.toMatch(/@import|url\(|expression|<\/?style|evil\.test\/x/);
    expect(css).toContain('.a { background: none;');
  });

  it.each([
    ['onclick', 'alert(1)'],
    ['ONLOAD', 'x'],
    ['srcdoc', '<p>'],
    ['href', 'javascript:alert(1)'],
    ['src', 'data:image/png;base64,AAAA'],
    ['action', 'file:///etc'],
    ['srcset', 'a.png 1x, javascript:x 2x'],
    ['bad name', 'x'],
  ])('refuses %s=%s', (name, value) => expect(attributeRefusal(name, value)).not.toBeNull());

  it.each([
    ['href', 'https://example.com/'],
    ['href', '/pricing'],
    ['src', 'http://example.com/a.png'],
    ['srcset', 'a.png 1x, https://cdn.test/b.png 2x'],
    ['placeholder', 'javascript: not a link here'],
    ['value', 'Northwind Traders'],
  ])('allows %s=%s', (name, value) => expect(attributeRefusal(name, value)).toBeNull());

  it('makes a rule for the page or the site', () => {
    expect(editRule({ op: 'text', target: 'css ".name"', value: 'Northwind' }, 'e1', where)).toEqual({
      id: 'e1',
      op: 'text',
      scope: 'page',
      where: 'https://example.com/a',
      target: { kind: 'css', selector: '.name' },
      value: 'Northwind',
    });
    expect(editRule({ op: 'hide', target: 'region "Cookie consent"', scope: 'site' }, 'e2', where)).toMatchObject({ scope: 'site', where: 'example.com' });
    expect(editRule({ op: 'attr', target: 'textbox "Email"', name: 'Value', value: 'ada@example.com' }, 'e3', where)).toMatchObject({ name: 'value' });
    expect(editRule({ op: 'css', value: 'body { color: red }' }, 'e4', where)).not.toHaveProperty('target');
  });

  it.each([
    [{ op: 'html', target: 'css "a"', value: '<b>' }, /op is one of/],
    [{ op: 'text', target: 'css "a"' }, /new words/],
    [{ op: 'attr', target: 'css "a"', value: 'x' }, /attribute's name/],
    [{ op: 'attr', target: 'css "a"', name: 'onclick', value: 'x' }, /run code/],
    [{ op: 'css', value: ' ' }, /style sheet/],
    [{ op: 'hide', target: 'css "a"', scope: 'everywhere' }, /scope/],
    [{ op: 'text', target: 'css "a"', value: 'x'.repeat(20_001) }, /at most/],
  ])('refuses %j', (input, message) => expect(() => editRule(input, 'e', where)).toThrow(message));
});

describe('points and screens', () => {
  it('reads a point as two numbers on the page', () => {
    expect(pointOf([12.5, 40], 'at')).toEqual([12.5, 40]);
    for (const bad of [[1], [1, 2, 3], ['1', 2], [Number.NaN, 2], [-1, 2], [1, 20_001], '1,2', null]) expect(() => pointOf(bad, 'at')).toThrow(/at is a point/);
  });

  it("lays a page out for a phone, a size, or the pane's own", () => {
    expect(deviceOf({ url: 'x' })).toBeUndefined();
    expect(deviceOf({ mobile: true })).toEqual({ width: 390, height: 844, mobile: true });
    expect(deviceOf({ mobile: false })).toBeNull();
    expect(deviceOf({ width: 1440, height: 900 })).toEqual({ width: 1440, height: 900, mobile: false });
    expect(deviceOf({ width: 820, height: 1180, mobile: true })).toEqual({ width: 820, height: 1180, mobile: true });
    for (const bad of [{ width: 1440 }, { width: 100, height: 900 }, { width: 1440.5, height: 900 }, { width: 5000, height: 900 }]) expect(() => deviceOf(bad)).toThrow(/width and height/);
    expect(() => deviceOf({ mobile: 'yes' })).toThrow(/mobile is true or false/);
  });
});

describe('a take', () => {
  it('checks its steps before it starts', () => {
    expect(stepsOf([{ go: 'example.com' }, { click: 'link "Sign up"' }, { type: 'textbox "Email"', text: 'ada@example.com' }, { press: 'Enter' }, { scroll: 600 }, { wait: 1 }, { tab: 't2' }, { click: [120, 80] }, { drag: 'css ".card"', to: [900, 400] }, { drag: [10, 20], to: 'text "Done"', seconds: 2 }])).toMatchObject([
      { go: new URL('https://example.com/') },
      { click: { kind: 'role', role: 'link', name: 'Sign up' } },
      { type: { kind: 'role', role: 'textbox', name: 'Email' }, text: 'ada@example.com', cps: 14 },
      { press: 'Enter' },
      { scroll: 600, seconds: 1 },
      { wait: 1 },
      { tab: 't2' },
      { click: [120, 80] },
      { drag: { kind: 'css', selector: '.card' }, to: [900, 400], seconds: 0.8 },
      { drag: [10, 20], to: { kind: 'text', text: 'Done' }, seconds: 2 },
    ]);
  });

  it.each([
    [[], /list of what the take does/],
    [[{ go: 'file:///x' }], /only http and https/],
    [[{ press: 'F12' }], /press one of/],
    [[{ type: 'textbox "a"' }], /gives its text/],
    [[{ type: 'textbox "a"', text: 'x', cps: 500 }], /cps/],
    [[{ wait: 60 }], /seconds/],
    [[{ tab: 2 }], /tab's id/],
    [[{ tab: 'second' }], /tab's id/],
    [[{ drag: 'css ".a"' }], /drag/],
    [[{ drag: 'css ".a"', to: [1, 2], seconds: 30 }], /seconds/],
    [[{ click: [1] }], /a point/],
    [[{ dance: true }], /none of/],
    [Array.from({ length: 201 }, () => ({ wait: 0 })), /at most 200/],
  ])('refuses %j', (steps, message) => expect(() => stepsOf(steps)).toThrow(message));

  it('names its files plainly', () => {
    expect(takeName('sign-up-2')).toBe('sign-up-2');
    for (const bad of ['Sign Up', '../x', '-x', 'a'.repeat(49), '', 3]) expect(() => takeName(bad)).toThrow();
  });

  describe('never replaces a file', () => {
    let folder: string;
    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'oms-takes-'));
    });
    afterEach(() => rm(folder, { recursive: true, force: true }));

    it('takes the first name with neither a clip nor a record', async () => {
      expect(await freeName(folder, 'demo')).toBe('demo');
      await writeFile(join(folder, 'demo.mp4'), '');
      await writeFile(join(folder, 'demo-2.json'), '');
      expect(await freeName(folder, 'demo')).toBe('demo-3');
      expect(await freeName(join(folder, 'missing'), 'demo')).toBe('demo');
    });
  });
});

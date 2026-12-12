// @ts-expect-error jsdom ships no types; the two things used of it are typed below.
import { JSDOM as Page } from 'jsdom';
import { beforeEach, describe, expect, it } from 'vitest';
import { type EditRule, editRule, pageScript } from '../browser-edits';

// The script runs as Chromium runs it in the page's isolated world: a string evaluated in the page's window.

/** The little of the DOM these tests touch: the main process's programs are typed without the DOM's library. */
type El = {
  id: string;
  textContent: string | null;
  innerHTML: string;
  value?: string;
  style: { display: string; getPropertyValue(name: string): string; getPropertyPriority(name: string): string };
  getAttribute(name: string): string | null;
  insertAdjacentHTML(where: string, html: string): void;
};
type Doc = {
  body: El;
  getElementById(id: string): El | null;
  querySelector(selector: string): El | null;
  querySelectorAll(selector: string): ArrayLike<El> & Iterable<El>;
};
type Element = El;

/** What the Studio's page script leaves in the page's world. */
type Oms = {
  find(target: unknown, all?: boolean): Element[];
  info(el: Element): { name: string; secret: boolean; submit: boolean; form: boolean };
  count(id: string): number;
  selectorOf(el: Element): string;
};
const ADDRESS = 'https://app.example.com/settings?tab=1#top';
const page = { page: 'https://app.example.com/settings', site: 'example.com' };
type Window = { document: unknown; eval(code: string): unknown };
const JSDOM = Page as new (html: string, options: { url: string; runScripts: 'outside-only' }) => { window: Window };
let dom: { window: Window };
let document: Doc;
const oms = () => (dom.window as unknown as { __oms: Oms }).__oms;
const run = (rules: EditRule[]) => dom.window.eval(pageScript(rules));
const settle = () => new Promise((done) => setTimeout(done, 0));

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: ADDRESS, runScripts: 'outside-only' });
  // jsdom has no CSS.escape; Chromium does.
  dom.window.eval(`globalThis.CSS = { escape: (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\\\' + c) }`);
  document = dom.window.document as unknown as Doc;
  document.body.innerHTML = `
    <header><span class="account">Acme Corp</span></header>
    <form>
      <label for="email">Email</label><input id="email" type="email">
      <label for="pw">Password</label><input id="pw" type="password">
      <input id="card" autocomplete="cc-number" aria-label="Card number">
      <button>Create account</button>
      <button type="button">Show password</button>
    </form>
    <a href="/pricing">Pricing</a>
    <div role="region" aria-label="Cookie consent">We use cookies</div>
    <ul><li>One</li><li>Two</li></ul>`;
});

describe("the Studio's page script", () => {
  it('finds an element by role and name, by its words, or by a selector', () => {
    run([]);
    expect(oms().find({ kind: 'role', role: 'button', name: 'Create account' })[0]?.textContent).toBe('Create account');
    expect(oms().find({ kind: 'role', role: 'textbox', name: 'email' })[0]?.id).toBe('email');
    expect(oms().find({ kind: 'role', role: 'link', name: 'Pricing' })).toHaveLength(1);
    expect(oms().find({ kind: 'text', text: 'We use cookies' })[0]?.getAttribute('role')).toBe('region');
    expect(oms().find({ kind: 'css', selector: 'li' }, true)).toHaveLength(2);
    expect(oms().find({ kind: 'css', selector: '<<not css' })).toEqual([]);
  });

  it('tells a secret field and a submit from the rest', () => {
    run([]);
    const info = (id: string) => oms().info(document.getElementById(id) ?? document.querySelector(id)!);
    expect(info('pw').secret).toBe(true);
    expect(info('card').secret).toBe(true);
    expect(info('email')).toMatchObject({ secret: false, form: true, name: 'Email' });
    const [create, show] = [...document.querySelectorAll('button')];
    expect(oms().info(create!).submit).toBe(true);
    expect(oms().info(show!).submit).toBe(false);
  });

  it('applies edits and keeps them when the page renders the element again', async () => {
    run([
      editRule({ op: 'text', target: 'css ".account"', value: 'Northwind Traders' }, 'e1', page),
      editRule({ op: 'hide', target: 'region "Cookie consent"' }, 'e2', page),
      editRule({ op: 'remove', target: 'css "li"' }, 'e3', page),
      editRule({ op: 'attr', target: 'textbox "Email"', name: 'value', value: 'ada@example.com' }, 'e4', page),
      editRule({ op: 'css', value: 'body { color: rgb(1, 2, 3) }' }, 'e5', page),
    ]);
    expect(document.querySelector('.account')?.textContent).toBe('Northwind Traders');
    expect(document.querySelector('[role=region]')!.style.getPropertyValue('visibility')).toBe('hidden');
    expect(document.querySelector('[role=region]')!.style.getPropertyPriority('visibility')).toBe('important');
    expect([...document.querySelectorAll('li')].every((li) => li.style.display === 'none')).toBe(true);
    expect(document.getElementById('email')!.value).toBe('ada@example.com');
    expect(document.querySelector('style[data-oms-edit="e5"]')?.textContent).toBe('body { color: rgb(1, 2, 3) }');
    expect(oms().count('e3')).toBe(2);

    // A framework renders the header again with its own data.
    document.querySelector('header')!.innerHTML = '<span class="account">Acme Corp</span>';
    document.querySelector('ul')!.insertAdjacentHTML('beforeend', '<li>Three</li>');
    await settle();
    expect(document.querySelector('.account')?.textContent).toBe('Northwind Traders');
    expect(document.querySelectorAll('li')[2]!.style.display).toBe('none');
  });

  it('replaces its rules when run again, and takes a sheet away with its rule', () => {
    run([editRule({ op: 'css', value: 'p { margin: 0 }' }, 'e1', page)]);
    expect(document.querySelectorAll('style[data-oms-edit]')).toHaveLength(1);
    run([]);
    expect(document.querySelectorAll('style[data-oms-edit]')).toHaveLength(0);
  });

  it("leaves a page alone that another page's or site's rule names", () => {
    run([
      editRule({ op: 'text', target: 'css ".account"', value: 'X' }, 'e1', { page: 'https://other.test/', site: 'other.test' }),
      editRule({ op: 'text', target: 'css ".account"', value: 'Y', scope: 'site' }, 'e2', { page: 'https://other.test/', site: 'other.test' }),
    ]);
    expect(document.querySelector('.account')?.textContent).toBe('Acme Corp');
    expect(oms().count('e1')).toBe(0);
  });

  it("applies a site's rule on every page of the site and its hosts", () => {
    run([editRule({ op: 'text', target: 'css ".account"', value: 'Northwind', scope: 'site' }, 'e1', { page: 'https://example.com/', site: 'example.com' })]);
    expect(document.querySelector('.account')?.textContent).toBe('Northwind');
  });

  it('writes a selector that finds the element again', () => {
    run([]);
    const second = document.querySelectorAll('li')[1]!;
    expect(document.querySelector(oms().selectorOf(second))).toBe(second);
  });
});

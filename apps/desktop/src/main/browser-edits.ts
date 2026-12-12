// A page edited before it is recorded (docs/tech/built-in-browser.md, "Page edits"): the agent declares an edit, never
// code, and the Studio applies it as a rule for its page or its site. One script of the Studio's own, run in an isolated
// world of every document the browser loads, holds the rules as data, applies them as the page loads and again whenever
// the page renders a matching element anew, and finds what a take's steps and the agent's refs point at. The page's own
// scripts cannot see that world.

/** The isolated world the Studio's script runs in. */
export const WORLD = 'oms';

/** What an edit does. Pictures and whole blocks of HTML are a later slice's. */
export const EDIT_OPS = ['text', 'attr', 'hide', 'remove', 'css'] as const;
export type EditOp = (typeof EDIT_OPS)[number];

/**
 * What an element is called in a rule, a step or a target: a CSS selector, an element's own words, or a role and an
 * accessible name, as a snapshot names it.
 */
export type Target = { kind: 'css'; selector: string } | { kind: 'text'; text: string } | { kind: 'role'; role: string; name: string };

/** An edit as the Studio keeps it: for one page (its origin and path) or a whole site, while the project is open. */
export interface EditRule {
  id: string;
  op: EditOp;
  /** Every op but css. */
  target?: Target;
  /** The attribute's name, for attr. */
  name?: string;
  value?: string;
  scope: 'page' | 'site';
  /** For a page: its origin and path. For a site: the site, matched by the host and every host under it. */
  where: string;
}

const MAX_VALUE = 20_000;
/** Attributes whose value is a link: only a link on the web, or one relative to the page. */
const LINKS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'srcset', 'background', 'ping', 'cite', 'longdesc', 'manifest', 'codebase']);

/** A target as written: `css "…"`, `text "…"`, or `<role> "<name>"` as a snapshot line names an element. */
export function parseTarget(raw: unknown): Target {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('A target is css "selector", text "words", or a role and a name as a snapshot shows it, as button "Start free".');
  const match = /^\s*([a-z][a-z-]*)\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(raw);
  if (!match) throw new Error(`${raw} is not a target: write css "selector", text "words", or a role and a name, as button "Start free".`);
  const kind = match[1]!.toLowerCase();
  const value = match[2]!.replace(/\\(.)/g, '$1');
  if (!value.trim()) throw new Error(`${raw} names nothing.`);
  if (kind === 'css') return { kind: 'css', selector: value };
  if (kind === 'text') return { kind: 'text', text: value };
  return { kind: 'role', role: kind, name: value };
}

/** A target as it is written back to the agent and into a take's files. */
export const targetText = (target: Target): string =>
  target.kind === 'css' ? `css ${JSON.stringify(target.selector)}` : target.kind === 'text' ? `text ${JSON.stringify(target.text)}` : `${target.role} ${JSON.stringify(target.name)}`;

/** A style sheet an edit may add: no @import and no url(), so it reaches nothing beyond the page. */
export function cleanCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/expression\s*\(/gi, '(')
    .replace(/<\/?style/gi, '')
    .trim();
}

/** Why an attribute edit is refused, or null: never a handler, never a link off the web. */
export function attributeRefusal(name: string, value: string): string | null {
  const lower = name.toLowerCase();
  if (!/^[a-z][a-z0-9:_.-]*$/.test(lower)) return `${name} is not an attribute's name.`;
  if (lower.startsWith('on')) return `An edit never sets ${name}: it would run code in the page.`;
  if (lower === 'srcdoc') return 'An edit never sets srcdoc: it would load a page of its own.';
  if (LINKS.has(lower)) {
    for (const part of lower === 'srcset' ? value.split(',').map((p) => p.trim().split(/\s+/)[0] ?? '') : [value]) {
      const scheme = /^\s*([a-z][a-z0-9+.-]*):/i.exec(part)?.[1]?.toLowerCase();
      if (scheme && scheme !== 'https' && scheme !== 'http') return `An edit sets ${name} only to a link on the web or one relative to the page, never ${scheme}:.`;
    }
  }
  return null;
}

/**
 * An edit as the agent gave it, checked: its op, its target (none for css), its value. `where` is the page's or the
 * site's, decided by the caller from the page it is on.
 */
export function editRule(input: Record<string, unknown>, id: string, where: { page: string; site: string }): EditRule {
  const op = input.op;
  if (!EDIT_OPS.includes(op as EditOp)) throw new Error(`op is one of ${EDIT_OPS.join(', ')}.`);
  const scope = input.scope === undefined ? 'page' : input.scope;
  if (scope !== 'page' && scope !== 'site') throw new Error('scope is page or site.');
  const value = input.value === undefined ? undefined : input.value;
  if (value !== undefined && typeof value !== 'string') throw new Error('value must be text.');
  if (value && value.length > MAX_VALUE) throw new Error(`value is at most ${MAX_VALUE} characters.`);
  const rule: EditRule = { id, op: op as EditOp, scope, where: scope === 'page' ? where.page : where.site };
  if (op === 'css') {
    if (!value?.trim()) throw new Error('A css edit gives its style sheet as value.');
    rule.value = cleanCss(value);
    return rule;
  }
  rule.target = typeof input.target === 'object' && input.target !== null ? (input.target as Target) : parseTarget(input.target);
  if (op === 'text') {
    if (value === undefined) throw new Error('A text edit gives the new words as value.');
    rule.value = value;
  } else if (op === 'attr') {
    if (typeof input.name !== 'string') throw new Error("An attr edit gives the attribute's name.");
    if (value === undefined) throw new Error("An attr edit gives the attribute's value.");
    const refused = attributeRefusal(input.name, value);
    if (refused) throw new Error(refused);
    rule.name = input.name.toLowerCase();
    rule.value = value;
  }
  return rule;
}

/** What the Studio's page script says of an element it is about to point at. */
export interface ElementInfo {
  tag: string;
  type: string;
  name: string;
  /** A password, a card's number or a one-time code: never typed into, never read. */
  secret: boolean;
  file: boolean;
  submit: boolean;
  /** Inside a form, where Enter sends it. */
  form: boolean;
  select: boolean;
  /** Where it is in the viewport, in CSS pixels. */
  box: [number, number, number, number];
  viewport: [number, number];
}

/** What an edit says of itself, for the agent and a take's files. */
export function describeEdit(rule: EditRule): Record<string, unknown> {
  return {
    id: rule.id,
    op: rule.op,
    ...(rule.target ? { target: targetText(rule.target) } : {}),
    ...(rule.name ? { name: rule.name } : {}),
    ...(rule.value !== undefined ? { value: rule.value } : {}),
    scope: rule.scope,
  };
}

/**
 * The script the Studio runs in the isolated world of every document, given the rules as data. Run again with new rules,
 * it replaces them and applies them; the observer it starts is started once.
 */
export function pageScript(rules: EditRule[]): string {
  return `(${PAGE})(${JSON.stringify(rules)});`;
}

/**
 * The script itself, plain browser JavaScript run in the page's isolated world: `__oms` there holds the rules, applies
 * them, finds what a target names, and describes an element the agent points at.
 */
const PAGE = String.raw`function (rules) {
  if (globalThis.__oms) {
    globalThis.__oms.rules = rules;
    globalThis.__oms.apply();
    return;
  }
  const squash = (text) => (text || '').replace(/\s+/g, ' ').trim();
  const ROLES = {
    button: 'button,input[type=button],input[type=submit],input[type=reset],input[type=image],summary,[role=button]',
    link: 'a[href],area[href],[role=link]',
    textbox: 'input:not([type]),input[type=text],input[type=email],input[type=password],input[type=tel],input[type=url],input[type=number],textarea,[contenteditable=""],[contenteditable=true],[role=textbox]',
    searchbox: 'input[type=search],[role=searchbox]',
    heading: 'h1,h2,h3,h4,h5,h6,[role=heading]',
    img: 'img,svg[aria-label],[role=img]',
    image: 'img,svg[aria-label],[role=img]',
    checkbox: 'input[type=checkbox],[role=checkbox]',
    radio: 'input[type=radio],[role=radio]',
    combobox: 'select,[role=combobox]',
    listbox: 'select[multiple],[role=listbox]',
    option: 'option,[role=option]',
    tab: '[role=tab]',
    menuitem: '[role=menuitem]',
    listitem: 'li,[role=listitem]',
    list: 'ul,ol,[role=list]',
    row: 'tr,[role=row]',
    cell: 'td,[role=cell],[role=gridcell]',
    table: 'table,[role=table],[role=grid]',
    region: 'section[aria-label],section[aria-labelledby],[role=region]',
    dialog: 'dialog,[role=dialog],[role=alertdialog]',
    navigation: 'nav,[role=navigation]',
    banner: 'body>header,[role=banner]',
    main: 'main,[role=main]',
    form: 'form[aria-label],form[name],[role=form]',
    paragraph: 'p',
  };
  const nameOf = (el) => {
    const label = el.getAttribute('aria-label');
    if (label && label.trim()) return squash(label);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const words = by.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || '').join(' ');
      if (words.trim()) return squash(words);
    }
    if (el.labels && el.labels.length) return squash([...el.labels].map((l) => l.textContent).join(' '));
    for (const attribute of ['alt', 'title']) {
      const value = el.getAttribute(attribute);
      if (value && value.trim()) return squash(value);
    }
    if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(el.type)) return squash(el.value);
    return squash(el.textContent) || squash(el.getAttribute('placeholder'));
  };
  const deepest = (found) => found.filter((el) => !found.some((other) => other !== el && el.contains(other)));
  const find = (target, all) => {
    let found = [];
    try {
      if (target.kind === 'css') found = [...document.querySelectorAll(target.selector)];
      else if (target.kind === 'text') {
        const want = squash(target.text);
        const every = [...document.querySelectorAll('body *')];
        found = deepest(every.filter((el) => squash(el.textContent) === want));
        if (!found.length) found = deepest(every.filter((el) => squash(el.textContent).toLowerCase() === want.toLowerCase()));
      } else {
        const candidates = [...document.querySelectorAll(ROLES[target.role] || '[role="' + CSS.escape(target.role) + '"]')];
        const want = squash(target.name).toLowerCase();
        found = candidates.filter((el) => nameOf(el) === squash(target.name));
        if (!found.length) found = candidates.filter((el) => nameOf(el).toLowerCase() === want);
        if (!found.length) found = candidates.filter((el) => nameOf(el).toLowerCase().startsWith(want));
      }
    } catch (error) {
      return [];
    }
    return all ? found : found.slice(0, 1);
  };
  const selectorOf = (element) => {
    const parts = [];
    let el = element;
    while (el && el !== document.documentElement) {
      if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) {
        parts.unshift('#' + CSS.escape(el.id));
        break;
      }
      const parent = el.parentElement;
      const tag = el.tagName.toLowerCase();
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const same = [...parent.children].filter((child) => child.tagName === el.tagName);
      parts.unshift(same.length > 1 ? tag + ':nth-of-type(' + (same.indexOf(el) + 1) + ')' : tag);
      el = parent;
    }
    return parts.join(' > ');
  };
  const here = (rule) =>
    rule.scope === 'page' ? location.origin + location.pathname === rule.where : location.hostname === rule.where || location.hostname.endsWith('.' + rule.where);
  const STYLE = 'data-oms-edit';
  let applying = false;
  const apply = () => {
    if (applying) return;
    applying = true;
    try {
      const sheets = new Set();
      for (const rule of state.rules) {
        if (!here(rule)) continue;
        if (rule.op === 'css') {
          sheets.add(rule.id);
          const root = document.head || document.documentElement;
          if (!root) continue;
          let style = document.querySelector('style[' + STYLE + '="' + rule.id + '"]');
          if (!style) {
            style = document.createElement('style');
            style.setAttribute(STYLE, rule.id);
            root.appendChild(style);
          }
          if (style.textContent !== rule.value) style.textContent = rule.value || '';
          continue;
        }
        if (!rule.target || !document.body) continue;
        for (const el of find(rule.target, true)) {
          if (rule.op === 'text') {
            if (el.textContent !== rule.value) el.textContent = rule.value || '';
          } else if (rule.op === 'attr' && rule.name) {
            if (el.getAttribute(rule.name) !== rule.value) el.setAttribute(rule.name, rule.value || '');
            if (rule.name === 'value' && 'value' in el && el.value !== rule.value) el.value = rule.value || '';
          } else if (rule.op === 'hide' || rule.op === 'remove') {
            const [property, value] = rule.op === 'hide' ? ['visibility', 'hidden'] : ['display', 'none'];
            if (el.style && (el.style.getPropertyValue(property) !== value || el.style.getPropertyPriority(property) !== 'important')) el.style.setProperty(property, value, 'important');
          }
        }
      }
      for (const style of document.querySelectorAll('style[' + STYLE + ']')) if (!sheets.has(style.getAttribute(STYLE))) style.remove();
    } finally {
      applying = false;
    }
  };
  const SECRET = /^(cc-|current-password|new-password|one-time-code)/;
  const info = (el) => {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).filter(Boolean);
    const form = el.form || el.closest('form');
    const box = el.getBoundingClientRect();
    return {
      tag,
      type,
      name: nameOf(el).slice(0, 120),
      secret: type === 'password' || autocomplete.some((token) => SECRET.test(token)),
      file: tag === 'input' && type === 'file',
      submit: (tag === 'button' && (type === 'submit' || (!type && !!form))) || (tag === 'input' && (type === 'submit' || type === 'image')),
      form: !!form,
      select: tag === 'select',
      box: [box.left, box.top, box.width, box.height],
      viewport: [innerWidth, innerHeight],
    };
  };
  const hit = (el, x, y) => {
    const top = document.elementFromPoint(x, y);
    if (!top || el.contains(top) || top.contains(el)) return null;
    const name = nameOf(top).slice(0, 60);
    return top.tagName.toLowerCase() + (name ? ' "' + name + '"' : '');
  };
  const state = {
    rules,
    apply,
    find,
    selectorOf,
    info,
    hit,
    count: (id) => {
      const rule = state.rules.find((r) => r.id === id);
      if (!rule || !here(rule)) return 0;
      if (rule.op === 'css') return 1;
      return rule.target ? find(rule.target, true).length : 0;
    },
  };
  globalThis.__oms = state;
  // Applied as the document is written and again whenever the page changes what a rule covers; a change the rules make
  // themselves converges, since an element already as a rule wants it is left alone.
  new MutationObserver(apply).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  apply();
}`;

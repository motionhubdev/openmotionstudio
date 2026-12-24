// Pointing at the picture: loaded on the preview page after the core, which sets
// window.__omsFrame. The page shows its frame whole and centred in the window (scaled down in
// the Studio's preview, at its own size in a render), so a point given as fractions of the
// frame is found on the page the same way in both.
//
//   oms:pick {x, y, depth}  -> oms:picked {element, box, levels}: the visible element drawn there,
//                              or the one `depth` steps out from it, described
//   oms:solo {layer}  -> every <Layer> but that one hidden, until oms:solo {layer: null}
//   oms:tweak {styles, text}  -> the element last picked tried with that look (and words), until the next tweak or pick
//   window.__omsMark(box | null)  outlines a box (fractions of the frame) for a still of a mark

import { type FilmInfo, type FromPreview, type PickedElement, TWEAKABLE, type ToPreview, declaredWeights } from '../shared/preview';
import { drawnMedia } from './drawn-media';

declare global {
  interface Window {
    __omsFrame?: FilmInfo;
    __omsMark?: (box: Box | null) => void;
  }
}

type Box = { x: number; y: number; w: number; h: number };

/** Where the frame is drawn in the window: the film's size, contained and centred. */
function frameRect(): DOMRect {
  const film = window.__omsFrame ?? { width: innerWidth, height: innerHeight };
  const scale = Math.min(innerWidth / film.width, innerHeight / film.height);
  const width = film.width * scale;
  const height = film.height * scale;
  return new DOMRect((innerWidth - width) / 2, (innerHeight - height) / 2, width, height);
}

function visible(element: Element): boolean {
  for (let e: Element | null = element; e && e !== document.documentElement; e = e.parentElement) {
    const style = getComputedStyle(e);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
  }
  const r = element.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function name(element: Element): string {
  const id = element.id ? `#${element.id}` : '';
  const classes = [...element.classList]
    .slice(0, 2)
    .map((c) => `.${c}`)
    .join('');
  return `${element.tagName.toLowerCase()}${id}${classes}`;
}

/** The computed styles a picked element reports: how it looks, in the words a film's code uses. */
const STYLES = ['font-family', 'font-size', 'font-weight', 'color', 'background-color', 'opacity', 'transform'];

/** Values not worth reporting, because they are what an element has unless told otherwise. */
const DEFAULTS: Record<string, string> = { 'background-color': 'rgba(0, 0, 0, 0)', opacity: '1', transform: 'none' };

function describe(element: Element, frame: DOMRect): PickedElement & { box: Box } {
  const path: string[] = [];
  for (let e: Element | null = element; e && e !== document.body && path.length < 5; e = e.parentElement) path.unshift(name(e));
  const attributes = Object.fromEntries(
    [...element.attributes]
      .filter((a) => a.name.startsWith('data-') || ['src', 'href', 'alt', 'aria-label'].includes(a.name))
      .slice(0, 8)
      .map((a) => [a.name, a.value.slice(0, 120)]),
  );
  const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const r = element.getBoundingClientRect();
  const computed = getComputedStyle(element);
  const styles = Object.fromEntries(
    STYLES.map((property) => [property, computed.getPropertyValue(property).trim()] as const).filter(
      ([property, value]) => value && value !== DEFAULTS[property],
    ),
  );
  const left = Math.max(0, Math.min(1, (r.left - frame.left) / frame.width));
  const top = Math.max(0, Math.min(1, (r.top - frame.top) / frame.height));
  const box = {
    x: left,
    y: top,
    w: Math.max(0, Math.min(1, (r.right - frame.left) / frame.width) - left),
    h: Math.max(0, Math.min(1, (r.bottom - frame.top) / frame.height) - top),
  };
  // In a film of scenes, the <Scene> and <Layer> it is drawn in (the runtime marks their boxes).
  const scene = element.closest('[data-scene]')?.getAttribute('data-scene');
  const layer = element.closest('[data-layer]')?.getAttribute('data-layer');
  // Words can be tried only on an element of text alone: replacing its text then loses nothing drawn inside it.
  const ownText = element.childElementCount === 0 && element.textContent?.trim() ? element.textContent.slice(0, 500) : undefined;
  // The weights its face has, so a weight is tried only in one it draws in.
  const weights = text ? declaredWeights(computed.fontFamily, document.fonts) : undefined;
  return { path: path.join(' > '), text, attributes, styles, ...(scene ? { scene } : {}), ...(layer ? { layer } : {}), ...(ownText !== undefined ? { ownText } : {}), ...(weights ? { weights } : {}), box };
}

/** The element last picked, which a tweak tries a look on. */
let picked: Element | null = null;
/** The look tried on it: its rule, and its words as the film drew them, to put back. */
let tweak: { element: Element; rule: HTMLStyleElement; words: string | null } | null = null;

/** Puts the picked element back as the film draws it. */
function untweak(): void {
  if (!tweak) return;
  tweak.rule.remove();
  tweak.element.removeAttribute('data-oms-tweak');
  if (tweak.words !== null && tweak.element.isConnected) tweak.element.textContent = tweak.words;
  tweak = null;
}

/** A value fit to stand in a rule: no character that could end the declaration or the rule. */
const safe = (value: unknown): string | null => (typeof value === 'string' && value.length <= 60 && !/[;{}<>\\]/.test(value) ? value.trim() : null);

addEventListener('message', (event: MessageEvent<ToPreview>) => {
  if (event.source !== parent || event.data?.type !== 'oms:tweak') return;
  untweak();
  const element = picked;
  if (!element?.isConnected) return;
  const { styles, text } = event.data;
  // !important over the film's own inline styles, which it may write again on every frame.
  const declarations = TWEAKABLE.map((property) => [property, safe(styles?.[property])] as const)
    .filter(([, value]) => value)
    .map(([property, value]) => `${property}: ${value} !important;`);
  const words = typeof text === 'string' && element.childElementCount === 0 ? text.slice(0, 500) : null;
  if (!declarations.length && words === null) return;
  const rule = document.createElement('style');
  rule.textContent = `[data-oms-tweak] { ${declarations.join(' ')} }`;
  document.head.appendChild(rule);
  element.setAttribute('data-oms-tweak', '');
  tweak = { element, rule, words: words === null ? null : (element.textContent ?? '') };
  if (words !== null) element.textContent = words;
});

let solo: HTMLStyleElement | null = null;
addEventListener('message', (event: MessageEvent<ToPreview>) => {
  if (event.source !== parent || event.data?.type !== 'oms:solo') return;
  solo?.remove();
  solo = null;
  const layer = event.data.layer;
  if (typeof layer !== 'string') return;
  solo = document.createElement('style');
  solo.textContent = `[data-layer]:not([data-layer="${CSS.escape(layer)}"]) { visibility: hidden !important; }`;
  document.head.appendChild(solo);
});

addEventListener('message', (event: MessageEvent<ToPreview>) => {
  if (event.source !== parent || event.data?.type !== 'oms:pick') return;
  const frame = frameRect();
  const x = frame.left + event.data.x * frame.width;
  const y = frame.top + event.data.y * frame.height;
  const innermost = document
    .elementsFromPoint(x, y)
    .find((e) => e !== document.body && e !== document.documentElement && !e.hasAttribute('data-oms-mark') && visible(e));
  // The innermost element and those around it, up to the film's own root, which a pick can step out through.
  const chain: Element[] = [];
  for (let e: Element | null = innermost ?? null; e && e !== document.body && e.id !== 'root'; e = e.parentElement)
    if (visible(e)) chain.push(e);
  const element = chain[Math.max(0, Math.min(chain.length - 1, Math.floor(event.data.depth ?? 0)))];
  // A new pick ends the look tried on the last one.
  untweak();
  picked = element ?? null;
  let message: FromPreview;
  if (element) {
    const { box, ...picked } = describe(element, frame);
    message = { type: 'oms:picked', element: picked, box, levels: chain.length };
  } else {
    message = { type: 'oms:picked', element: null, box: null, levels: 0 };
  }
  parent.postMessage({ ...message, request: event.data.request, media: element && drawnMedia(element) } satisfies FromPreview, '*');
});

let outline: HTMLDivElement | null = null;
window.__omsMark = (box) => {
  outline?.remove();
  outline = null;
  if (!box) return;
  const frame = frameRect();
  outline = document.createElement('div');
  outline.setAttribute('data-oms-mark', '');
  Object.assign(outline.style, {
    position: 'fixed',
    left: `${frame.left + box.x * frame.width}px`,
    top: `${frame.top + box.y * frame.height}px`,
    width: `${box.w * frame.width}px`,
    height: `${box.h * frame.height}px`,
    border: `${Math.max(4, Math.round(frame.width / 320))}px solid #ff1744`,
    boxSizing: 'border-box',
    zIndex: '2147483647',
    pointerEvents: 'none',
  });
  document.documentElement.appendChild(outline);
};

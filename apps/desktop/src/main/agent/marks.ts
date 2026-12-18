// The places a person marked on the picture, and the stretches of time they marked on the
// timeline, as the agent reads them: a description of each (its moment, its box, the element
// picked there, where film.tsx writes it, what the person says should change there) and the
// frame at that moment with the box outlined in red, and a small box's place up close: every model
// the agent runs on reads images (ADR 0031), sent fitted (ADR 0066). They go with
// the person's words as one message; the assistant panel shows the words, and each mark by its
// moment, its note and the frame the model saw.

import type Anthropic from '@anthropic-ai/sdk';
import type { NativeImage } from 'electron';
import { MARK_NOTE, MAX_MARKS, type Mark, type MarkChange, type SentMark } from '../../shared/api';
import { TWEAKABLE, type Box, type Tweakable } from '../../shared/preview';
import { forAgent } from '../pictures';
import type { Stage } from '../film/capture';
import type { Locate } from '../../shared/spans';

type Block = Anthropic.Beta.BetaContentBlockParam;

/** The share of the frame from which a box is not sent up close as well: the fitted frame shows it well enough. */
const CLOSE_UP_LARGEST = 0.25;

/** The first line of the text that describes a message's marks. */
export const MARKS_TAG = '<marks>';

const fraction = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
const moment = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The marks the renderer sent, checked; anything else is refused. */
export function readMarks(value: unknown): Mark[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_MARKS) throw new Error(`A message carries at most ${MAX_MARKS} marks.`);
  return value.map((raw) => {
    const mark = raw as Mark;
    const box = mark?.box;
    if (!moment(mark?.t) || !box || ![box.x, box.y, box.w, box.h].every(fraction)) throw new Error('Not a mark.');
    if (mark.end !== undefined && (!moment(mark.end) || mark.end <= mark.t)) throw new Error('Not a stretch of the film.');
    if (mark.note !== undefined && typeof mark.note !== 'string') throw new Error('A mark’s note must be text.');
    const element = mark.element
      ? {
          path: String(mark.element.path ?? '').slice(0, 300),
          text: String(mark.element.text ?? '').slice(0, 200),
          attributes: strings(mark.element.attributes),
          styles: strings(mark.element.styles),
          ...(typeof mark.element.scene === 'string' ? { scene: mark.element.scene.slice(0, 60) } : {}),
          ...(typeof mark.element.layer === 'string' ? { layer: mark.element.layer.slice(0, 60) } : {}),
        }
      : null;
    return {
      t: mark.t,
      ...(mark.end !== undefined ? { end: mark.end } : {}),
      box: { x: box.x, y: box.y, w: box.w, h: box.h },
      element: mark.end !== undefined ? null : element,
      note: (mark.note ?? '').trim().slice(0, MARK_NOTE),
      ...(element && mark.end === undefined ? changesOf(mark.changes) : {}),
    };
  });
}

/** A picked element's changes from the renderer: known properties only, each value cut short, at most eight. */
function changesOf(value: unknown): { changes?: MarkChange[] } {
  if (value === undefined) return {};
  if (!Array.isArray(value)) throw new Error('A mark’s changes must be a list.');
  const changes = value.slice(0, 8).map((raw) => {
    const change = raw as Partial<MarkChange>;
    if (change?.property !== 'text' && !TWEAKABLE.includes(change?.property as Tweakable)) throw new Error('Not a property a mark can change.');
    if (typeof change.from !== 'string' || typeof change.to !== 'string') throw new Error('A change says what it was and what it becomes.');
    const cut = change.property === 'text' ? 500 : 60;
    return { property: change.property, from: change.from.slice(0, cut), to: change.to.slice(0, cut) } as MarkChange;
  });
  return changes.length ? { changes } : {};
}

/** A record of strings from the renderer, at most eight entries, each cut short. */
const strings = (value: unknown): Record<string, string> =>
  value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).slice(0, 8).map(([k, v]) => [String(k).slice(0, 60), String(v).slice(0, 120)]))
    : {};

const percent = (value: number) => `${Math.round(value * 100)}%`;


/** What the agent reads of the marks. */
export function describeMarks(marks: Mark[], locate: Locate = () => null): string {
  const lines = marks.map((mark, i) => {
    const asked = mark.note ? ` The person asks: ${JSON.stringify(mark.note)}` : '';
    if (mark.end !== undefined) return `${i + 1}. From ${mark.t.toFixed(2)} s to ${mark.end.toFixed(2)} s, this stretch of the film.${asked}`;
    const where = `left ${percent(mark.box.x)}, top ${percent(mark.box.y)}, ${percent(mark.box.w)} wide, ${percent(mark.box.h)} high`;
    if (!mark.element) return `${i + 1}. At ${mark.t.toFixed(2)} s, a region of the frame (${where}).${asked}`;
    const attributes = Object.entries(mark.element.attributes).map(([k, v]) => `${k}="${v}"`).join(' ');
    const words = mark.element.text ? ` showing "${mark.element.text}"` : '';
    const styles = Object.entries(mark.element.styles).map(([k, v]) => `${k}: ${v}`).join('; ');
    const { scene, layer } = mark.element;
    const within = layer ? ` in layer \`${layer}\`${scene ? ` of scene \`${scene}\`` : ''}` : scene ? ` in scene \`${scene}\`` : '';
    const source = layer || scene ? locate({ scene, layer }) : null;
    // What the person tried on the picture, to be made so in the film where the element's look and words come from.
    const changes = mark.changes?.length
      ? ` The person changed it on the picture and asks for exactly this in the film, at the source of the element's look and words, keeping its motion: ${mark.changes.map((c) => `${c.property} ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`).join('; ')}.`
      : '';
    return `${i + 1}. At ${mark.t.toFixed(2)} s, the element \`${mark.element.path}\`${within}${source ? ` (written at ${source})` : ''}${attributes ? ` (${attributes})` : ''}${words}, drawn at ${where}${styles ? `, styled ${styles}` : ''}.${changes}${asked}`;
  });
  return [
    MARKS_TAG,
    'The person marked these places on the film. Their message may refer to them by number.',
    ...lines,
    'Change what is asked at these places; keep the rest of the film, its timing included, as it is unless asked.',
    'The frame at each moment follows, the marked place outlined in red; a small marked place also follows up close.',
    '</marks>',
  ]
    .filter(Boolean)
    .join('\n');
}

/** The marks as the conversation shows them: each one's moment and note, and the frame the model was sent after its caption. */
export function sentMarks(marks: Mark[], content: readonly Block[]): SentMark[] {
  return marks.map(({ t, end, note }, i) => {
    const caption = content.findIndex((b) => b.type === 'text' && b.text === `Mark ${i + 1}:`);
    const frame = caption < 0 ? undefined : content[caption + 1];
    const image = frame?.type === 'image' && frame.source.type === 'base64' ? `data:${frame.source.media_type};base64,${frame.source.data}` : undefined;
    return { t, ...(end !== undefined ? { end } : {}), note, ...(image ? { image } : {}) };
  });
}

/** The part of `image` around `box` with a margin, where the box is small enough that a fitted frame loses detail. */
export function closeUp(image: NativeImage, box: Box): NativeImage | undefined {
  if (box.w * box.h >= CLOSE_UP_LARGEST) return undefined;
  const { width, height } = image.getSize();
  const margin = 0.15;
  const x0 = Math.max(0, box.x - box.w * margin), y0 = Math.max(0, box.y - box.h * margin);
  const x1 = Math.min(1, box.x + box.w * (1 + margin)), y1 = Math.min(1, box.y + box.h * (1 + margin));
  const rect = { x: Math.round(x0 * width), y: Math.round(y0 * height), width: Math.round((x1 - x0) * width), height: Math.round((y1 - y0) * height) };
  return rect.width >= 16 && rect.height >= 16 ? image.crop(rect) : undefined;
}

/** The person's message as the agent receives it: their words, the marks described, and each marked frame. */
export async function markedMessage(
  text: string,
  marks: Mark[],
  stage: () => Promise<Stage>,
  locate?: Locate,
): Promise<Block[]> {
  const blocks: Block[] = [];
  if (text) blocks.push({ type: 'text', text });
  if (!marks.length) return blocks;
  blocks.push({ type: 'text', text: describeMarks(marks, locate) });
  const open = await stage();
  try {
    const last = open.film.seconds - 1 / open.film.fps;
    for (const [i, mark] of marks.entries()) {
      // A stretch of time is shown by its middle, the whole frame and nothing outlined.
      const image =
        mark.end !== undefined ? await open.frame(Math.min((mark.t + mark.end) / 2, last)) : await open.frame(Math.min(mark.t, last), mark.box);
      // Sent fitted (ADR 0066), the panel keeping the frame whole; a small marked place also up close, at the film's size.
      const { media_type, data } = forAgent(image);
      blocks.push({ type: 'text', text: `Mark ${i + 1}:` });
      blocks.push({ type: 'image', source: { type: 'base64', media_type, data } });
      const near = mark.end === undefined && mark.box ? closeUp(image, mark.box) : undefined;
      if (near) {
        const sent = forAgent(near);
        blocks.push({ type: 'text', text: `Mark ${i + 1}, the marked place up close:` });
        blocks.push({ type: 'image', source: { type: 'base64', media_type: sent.media_type, data: sent.data } });
      }
    }
  } finally {
    open.close();
  }
  return blocks;
}

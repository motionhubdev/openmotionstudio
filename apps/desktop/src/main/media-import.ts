import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import type { WebContents } from 'electron';
import { EVENTS, type MediaChoice, type MediaImportEvent } from '../shared/api';
import { checkReferenceFiles, MAX_REFERENCE_SECONDS } from './references';
import { trimMedia } from './trim-media';

type Checked = Awaited<ReturnType<typeof checkReferenceFiles>>;
const pending = new Map<WebContents, { id: string; answer: (choices: MediaChoice[]) => void }>();

/** Replies carry only decisions, never paths. Only the initiating view can answer. */
export function respondMediaImport(sender: WebContents, id: unknown, choices: unknown) {
  const request = pending.get(sender);
  if (!request || request.id !== id) return;
  if (!Array.isArray(choices) || !choices.every(value => ['full', 'trim', 'skip'].includes(value)))
    throw new Error('Invalid media selection.');
  request.answer(choices);
}

/** Keep temporary cuts alive only until the destination has copied the selected files. */
export async function withMediaChoices<T>(sender: WebContents, ffmpeg: string, checked: Checked, install: (files: Checked) => Promise<T>): Promise<T> {
  const long = checked.filter(item => (item.kind === 'clip' || item.kind === 'audio') &&
    (!item.probed.seconds || item.probed.seconds > MAX_REFERENCE_SECONDS));
  if (!long.length) return install(checked);
  if (pending.has(sender)) throw new Error('Wait for the current task to finish.');
  const request = { id: '', answer: (_choices: MediaChoice[]) => {} };
  const send = (event: MediaImportEvent) => {
    if (!sender.isDestroyed()) sender.send(EVENTS.mediaImport, event);
  };
  let closed = false;
  const close = () => { closed = true; request.answer([]); };
  const folders: string[] = [];
  const ask = (items: Checked, error?: string) => new Promise<MediaChoice[]>((resolve) => {
    request.id = randomUUID();
    request.answer = choices => {
      if (choices.length && (choices.length !== items.length || choices.some((choice, i) => choice === 'trim' && !items[i]!.probed.seconds)))
        throw new Error('Invalid media selection.');
      request.answer = () => {};
      resolve(choices);
    };
    send({ id: request.id, type: 'choose', files: items.map(({ name, bytes, probed }) => ({ name, bytes, seconds: probed.seconds })), error });
  });
  sender.once('destroyed', close);
  sender.once('did-start-loading', close);
  pending.set(sender, request);
  try {
    if (sender.isDestroyed()) throw new Error('The window was closed.');
    const choices = await ask(long);
    const selected: Checked = [];
    for (const item of checked) {
      if (closed) throw new Error('The window was closed.');
      const index = long.indexOf(item);
      if (index < 0) { selected.push(item); continue; }
      let choice = choices[index];
      while (choice === 'trim') {
        request.id = randomUUID();
        const controller = new AbortController();
        request.answer = values => { if (!values.length) controller.abort(); };
        const progress = (percent: number) => send({ id: request.id, type: 'progress', name: item.name, percent, trimming: true });
        progress(0);
        try {
          const folder = await mkdtemp(join(tmpdir(), 'oms-cut-'));
          folders.push(folder);
          const ext = extname(item.name);
          const stem = basename(item.name, ext).slice(0, 50).replace(/[\uD800-\uDBFF]$/, '');
          const output = join(folder, `${stem}_0-10min${ext}`);
          const cut = await trimMedia(ffmpeg, item.path as string, output, controller.signal, progress);
          if (!controller.signal.aborted) selected.push(cut);
          break;
        } catch (error) {
          if (controller.signal.aborted) break;
          choice = (await ask([item], error instanceof Error ? error.message : String(error)))[0];
        }
      }
      if (choice === 'full') selected.push(item);
    }
    if (closed) throw new Error('The window was closed.');
    request.answer = () => {};
    const first = selected.find(file => file.kind === 'clip' || file.kind === 'audio');
    if (first) send({ id: request.id, type: 'progress', name: first.name, percent: 0, trimming: false });
    return await install(selected);
  } finally {
    pending.delete(sender);
    sender.off('destroyed', close);
    sender.off('did-start-loading', close);
    if (!closed) send({ id: request.id, type: 'done' });
    await Promise.all(folders.map(folder => rm(folder, { recursive: true, force: true, maxRetries: 3 })));
  }
}

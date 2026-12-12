// A playbook the agent drafted from the film (`draft_playbook`): a card in the conversation, and the panel it opens,
// where the person reads and changes the draft in plain words (its name, what it says each film settles and keeps,
// what it needs, the files it keeps) and saves it. Nothing is saved until they do (savePlaybookDraft).

import { BookOpen, Check, X } from 'lucide-react';
import { useState } from 'react';
import type { ChatItem, PlaybookDraft, PlaybookDraftView, PlaybookNeed } from '../../shared/api';
import { Dialog } from './dialog';
import { usePreferences } from './preferences';

type DraftItem = Extract<ChatItem, { kind: 'playbook-draft' }>;

/** A chapter of a PLAYBOOK.md: its heading and the text under it. */
interface Chapter {
  heading: string;
  text: string;
}

/** A PLAYBOOK.md taken apart at its `## ` headings, outside code fences: what comes before the first, and each chapter. */
export function chaptersOf(markdown: string): { intro: string; chapters: Chapter[] } {
  const intro: string[] = [];
  const chapters: Chapter[] = [];
  let fence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = !fence && /^## (.+)$/.exec(line);
    if (heading) chapters.push({ heading: heading[1]!.trim(), text: '' });
    else if (chapters.length) chapters[chapters.length - 1]!.text += `${line}\n`;
    else if (!/^# /.test(line) || intro.some((had) => had.trim())) intro.push(line);
  }
  return { intro: intro.join('\n').trim(), chapters: chapters.map((chapter) => ({ ...chapter, text: chapter.text.trim() })) };
}

/** A PLAYBOOK.md put back together under the playbook's name. */
export function markdownOf(name: string, intro: string, chapters: Chapter[]): string {
  return [`# ${name}`, intro.trim(), ...chapters.map((chapter) => `## ${chapter.heading}\n\n${chapter.text.trim()}`)].filter(Boolean).join('\n\n') + '\n';
}

const needName = (need: PlaybookNeed) => [need.provider, need.id].filter(Boolean).join(' · ') || need.kind;
const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The draft's card in the conversation: what it is, and the button that opens it, or the name it was saved as. */
export function DraftCard({ item }: { item: DraftItem }) {
  const { t: tr } = usePreferences();
  const [open, setOpen] = useState(false);
  /** The media its code names that the saved playbook does not keep, which each new film brings. */
  const [unmet, setUnmet] = useState<string[]>([]);
  const { draft } = item.view;
  return (
    <div className="ask-card playbook-draft-card" role="group" aria-label={tr('A playbook drafted from this film')}>
      <span className="eyebrow">{tr('A playbook drafted from this film')}</span>
      <p>
        <strong>{draft.name}</strong>
        {draft.summary && ` · ${draft.summary}`}
      </p>
      {item.saved ? (
        <small>
          <Check size={12} /> {tr('Saved as the playbook “{0}”.', { 0: item.saved })}
          {unmet.length > 0 && ` ${tr('Its code names {0} media files it leaves to each film: a new film replaces them first.', { 0: unmet.length })}`}
        </small>
      ) : (
        <div className="ask-options">
          <button type="button" className="button primary" onClick={() => setOpen(true)}>
            <BookOpen size={14} />
            {tr('Review and save…')}
          </button>
        </div>
      )}
      {open && !item.saved && <DraftPanel view={item.view} onClose={() => setOpen(false)} onSaved={setUnmet} />}
    </div>
  );
}

/** The draft, to read, change and save. */
export function DraftPanel({ view, onClose, onSaved }: { view: PlaybookDraftView; onClose(): void; onSaved(unmet: string[]): void }) {
  const { t: tr } = usePreferences();
  const parsed = chaptersOf(view.draft.markdown);
  const [name, setName] = useState(view.draft.name);
  const [summary, setSummary] = useState(view.draft.summary);
  const [chapters, setChapters] = useState(parsed.chapters);
  const [needs, setNeeds] = useState(() => new Set(view.draft.needs.map((_, i) => i)));
  const [keep, setKeep] = useState(() => new Set(view.draft.keep));
  const [stay, setStay] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const toggle = <T,>(set: Set<T>, value: T) => {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
  };
  const save = async () => {
    setSaving(true);
    setError('');
    const draft: PlaybookDraft = {
      name: name.trim(),
      summary: summary.trim(),
      markdown: markdownOf(name.trim(), parsed.intro, chapters),
      needs: view.draft.needs.filter((_, i) => needs.has(i)),
      keep: [...keep],
      leave: view.draft.leave,
    };
    try {
      const { unmet } = await window.studio.savePlaybookDraft(view.id, draft, stay);
      onSaved(unmet);
      onClose();
    } catch (failed) {
      setError(failed instanceof Error ? failed.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(failed));
    } finally {
      setSaving(false);
    }
  };
  const left = view.files.length - keep.size;
  return (
    <Dialog label={tr('Save as a playbook')} onClose={onClose}>
      <div className="panel-head">
        <h2>{tr('Save as a playbook')}</h2>
        <button type="button" className="icon-button" aria-label={tr('Close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="fields playbook-draft">
        <label>
          {tr('Name')}
          <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          {tr('The films it makes')}
          <input value={summary} maxLength={300} onChange={(event) => setSummary(event.target.value)} />
        </label>
        {chapters.map((chapter, i) => (
          <label key={i} className="wide">
            {chapter.heading}
            <textarea
              rows={Math.min(12, Math.max(3, chapter.text.split('\n').length + 1))}
              value={chapter.text}
              onChange={(event) => setChapters(chapters.map((had, j) => (j === i ? { ...had, text: event.target.value } : had)))}
            />
          </label>
        ))}
        {view.draft.needs.length > 0 && (
          <fieldset className="wide">
            <legend>{tr('Its films need')}</legend>
            {view.draft.needs.map((need, i) => (
              <label key={i} className="check">
                <input type="checkbox" checked={needs.has(i)} onChange={() => setNeeds(toggle(needs, i))} />
                <span>
                  <strong>{needName(need)}</strong> {need.why}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <details className="wide">
          <summary>
            {left > 0 ? tr('Keeps {0} of the film’s {1} files', { 0: keep.size, 1: view.files.length }) : tr('Keeps all {0} of the film’s files', { 0: view.files.length })}
          </summary>
          {view.files.map((file) => (
            <label key={file.path} className="check">
              <input type="checkbox" checked={keep.has(file.path)} disabled={file.path === 'film.tsx'} onChange={() => setKeep(toggle(keep, file.path))} />
              <span className="mono">{file.path}</span> <span className="hint">{sizeOf(file.bytes)}</span>
            </label>
          ))}
        </details>
        {view.draft.leave.length > 0 && <p className="wide hint">{tr('Each film fills these folders with its own: {0}', { 0: view.draft.leave.join(', ') })}</p>}
        {view.tooLarge.length > 0 && <p className="wide hint">{tr('Too large for a playbook, so each film brings its own: {0}', { 0: view.tooLarge.join(', ') })}</p>}
        {view.from && (
          <label className="check wide">
            <input type="checkbox" checked={stay} onChange={(event) => setStay(event.target.checked)} />
            <span>{tr('Keep this film with {0}', { 0: view.from })}</span>
          </label>
        )}
        {error && (
          <p className="error wide" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          {tr('Cancel')}
        </button>
        <button type="button" className="button primary" disabled={saving || !name.trim()} onClick={() => void save()}>
          {saving ? tr('Saving…') : tr('Save the playbook')}
        </button>
      </div>
    </Dialog>
  );
}

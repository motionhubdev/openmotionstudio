// A playbook the agent drafted from the film (`draft_playbook`): a card in the conversation that saves it in one click
// under the name it shows, and the panel it opens to read it first (each chapter folded, as the page shows it, and
// editable on demand, what it needs, the files it keeps). Nothing is saved until they save (savePlaybookDraft), which
// builds its files as a new film first and refuses a playbook whose films would not build.

import { BookOpen, Check, ChevronRight, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import type { ChatItem, PlaybookDraft, PlaybookDraftView, PlaybookNeed } from '../../shared/api';
import { Dialog } from './dialog';
import { Markdown } from './markdown';
import { SystemMessage, usePreferences } from './preferences';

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

/** The chapters' fixed English headings (ADR 0050), shown translated; another keeps its own words. */
const CHAPTERS = new Set(['Brief', 'Inputs', 'Structure', 'Craft', 'Checklist', 'House rules', 'Lessons']);

/** The bullets of a chapter: its rules, its checks. */
const bullets = (text: string) => text.split('\n').filter((line) => /^\s*[-*]\s+\S/.test(line)).length;

/** A save's refusal as the main process said it, without Electron's wrapper. */
const refusal = (failed: unknown) => (failed instanceof Error ? failed.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(failed));

/**
 * The draft in one line of plain words: its rules, its checks, what it needs and how many of the film's files it
 * keeps; what each chapter says waits in the panel.
 */
function factsOf(view: PlaybookDraftView, tr: ReturnType<typeof usePreferences>['t']): string {
  const { chapters } = chaptersOf(view.draft.markdown);
  const count = (heading: string) => bullets(chapters.find((chapter) => chapter.heading === heading)?.text ?? '');
  const rules = count('House rules');
  const checks = count('Checklist');
  return [
    rules ? tr(rules === 1 ? '{0} rule' : '{0} rules', { 0: rules }) : '',
    checks ? tr(checks === 1 ? '{0} check' : '{0} checks', { 0: checks }) : '',
    view.draft.needs.length ? tr('needs {0}', { 0: view.draft.needs.map(needName).join(', ') }) : '',
    tr('keeps {0} of {1} files', { 0: view.draft.keep.length, 1: view.files.length }),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The draft's card in the conversation: its name to change, what it holds in a line, and Save; or the name it was saved as. */
export function DraftCard({ item }: { item: DraftItem }) {
  const { t: tr } = usePreferences();
  const { view } = item;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(view.draft.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /** The media its code names that the saved playbook does not keep, which each new film brings. */
  const [unmet, setUnmet] = useState<string[]>([]);
  // Saved as the agent drafted it, under the name the card shows: the panel is for reading it first, not a step.
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const { intro, chapters } = chaptersOf(view.draft.markdown);
      const { unmet } = await window.studio.savePlaybookDraft(view.id, { ...view.draft, name: name.trim(), markdown: markdownOf(name.trim(), intro, chapters) }, false);
      setUnmet(unmet);
    } catch (failed) {
      setError(refusal(failed));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="ask-card playbook-draft-card" role="group" aria-label={tr('A playbook drafted from this film')}>
      <span className="eyebrow">{tr('A playbook drafted from this film')}</span>
      {item.saved ? (
        <>
          <p>
            <strong>{item.saved}</strong>
          </p>
          <small>
            <Check size={12} /> {tr('Saved as the playbook “{0}”.', { 0: item.saved })}
            {unmet.length > 0 && ` ${tr('Replace {0} media files in each new film. Placeholder clips and silence stand in for omitted footage and sound.', { 0: unmet.length })}`}
          </small>
        </>
      ) : (
        <>
          <input className="playbook-draft-name" data-update-draft={saving || name !== view.draft.name} aria-label={tr('Name')} value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
          {view.draft.summary && <p>{view.draft.summary}</p>}
          <small>{factsOf(view, tr)}</small>
          {error && (
            <p className="error" role="alert">
              <SystemMessage text={error} error />
            </p>
          )}
          <div className="ask-options">
            <button type="button" className="button primary" disabled={saving || !name.trim()} onClick={() => void save()}>
              <BookOpen size={14} />
              {saving ? tr('Saving…') : tr('Save the playbook')}
            </button>
            <button type="button" className="button quiet" disabled={saving} onClick={() => setOpen(true)}>
              {tr('Read it first…')}
            </button>
          </div>
          <small>{tr('To change it, tell the agent. You can change its rules later on its page.')}</small>
        </>
      )}
      {open && !item.saved && <DraftPanel view={view} name={name} onClose={() => setOpen(false)} onSaved={setUnmet} />}
    </div>
  );
}

/** One chapter of the draft: its words as the page shows them, folded; Edit turns them into a field. */
function ChapterView({ chapter, onChange }: { chapter: Chapter; onChange(text: string): void }) {
  const { t: tr } = usePreferences();
  const [editing, setEditing] = useState(false);
  return (
    <details className="playbook-draft-chapter">
      <summary>
        <ChevronRight size={12} />
        <strong>{CHAPTERS.has(chapter.heading) ? tr(chapter.heading) : chapter.heading}</strong>
        <span className="hint">{chapter.text.split('\n').find((line) => line.trim())?.replace(/^\s*[-*\d.]+\s*(\[[ xX]\]\s*)?/, '')}</span>
      </summary>
      {editing ? (
        <textarea rows={Math.min(14, Math.max(4, chapter.text.split('\n').length + 1))} value={chapter.text} autoFocus onChange={(event) => onChange(event.target.value)} />
      ) : (
        <div className="playbook-draft-text">
          <Markdown source={chapter.text} />
        </div>
      )}
      <button type="button" className="button quiet" onClick={() => setEditing(!editing)}>
        {editing ? <Check size={12} /> : <Pencil size={12} />}
        {editing ? tr('Done') : tr('Edit')}
      </button>
    </details>
  );
}

/** The draft, to read through, change where needed and save; Save stays in reach at the foot. */
export function DraftPanel({ view, name: named, onClose, onSaved }: { view: PlaybookDraftView; name: string; onClose(): void; onSaved(unmet: string[]): void }) {
  const { t: tr } = usePreferences();
  const parsed = chaptersOf(view.draft.markdown);
  const [name, setName] = useState(named);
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
      setError(refusal(failed));
    } finally {
      setSaving(false);
    }
  };
  const left = view.files.length - keep.size;
  const edited = name !== named || summary !== view.draft.summary || chapters.some((chapter, i) => chapter.text !== parsed.chapters[i]?.text)
    || needs.size !== view.draft.needs.length || keep.size !== view.draft.keep.length || view.draft.keep.some(file => !keep.has(file));
  return (
    <Dialog label={tr('Save as a playbook')} onClose={onClose}>
      <div className="panel-head">
        <h2>{tr('Save as a playbook')}</h2>
        <button type="button" className="icon-button" aria-label={tr('Close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <p className="hint">{tr('What the agent wrote for the next films. To change it, tell the agent, or edit a chapter here.')}</p>
      <div className="fields playbook-draft" data-update-draft={saving || edited}>
        <label>
          {tr('Name')}
          <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          {tr('The films it makes')}
          <input value={summary} maxLength={300} onChange={(event) => setSummary(event.target.value)} />
        </label>
        <div className="wide playbook-draft-chapters">
          {chapters.map((chapter, i) => (
            <ChapterView key={i} chapter={chapter} onChange={(text) => setChapters(chapters.map((had, j) => (j === i ? { ...had, text } : had)))} />
          ))}
        </div>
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
      </div>
      <div className="dialog-actions playbook-draft-actions">
        {error && (
          <p className="error" role="alert">
            <SystemMessage text={error} error />
          </p>
        )}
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

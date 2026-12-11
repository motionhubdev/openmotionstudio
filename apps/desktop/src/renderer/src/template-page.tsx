// One of My templates on a page of its own (ADR 0047): the method its films follow (SERIES.md), the lessons they left
// (LESSONS.md), the films made from it and its versions. A template of the person's own is a series: each film made
// from it is an episode, which starts where the last one left the template.

import { ArrowLeft, ArrowRight, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LibraryProject, TemplateEntry } from '../../shared/api';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';

/** SERIES.md or LESSONS.md, read, and written when the person may: the text as it is, edited in place. */
function TemplateText({ title, note, text, empty, editable, onSave }: {
  title: string;
  note: string;
  text: string;
  empty: string;
  editable: boolean;
  onSave(text: string): Promise<void>;
}) {
  const { t } = usePreferences();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  async function save() {
    setSaving(true);
    setProblem('');
    try {
      await onSave(draft ?? '');
      setDraft(null);
    } catch (e) {
      setProblem(reason(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="template-text">
      <div className="template-text-head">
        <div>
          <h2>{title}</h2>
          <p className="note">{note}</p>
        </div>
        {editable && draft === null && (
          <button className="quiet" onClick={() => setDraft(text)}>
            <Pencil size={14} />
            {t('Edit')}
          </button>
        )}
      </div>
      {draft === null ? (
        text.trim() ? <pre className="template-text-body">{text}</pre> : <p className="note template-text-empty">{empty}</p>
      ) : (
        <>
          <textarea className="template-text-edit" aria-label={title} value={draft} spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
          <div className="template-text-actions">
            <button className="quiet" disabled={saving} onClick={() => setDraft(null)}>
              {t('Cancel')}
            </button>
            <button className="button primary" disabled={saving} onClick={() => void save()}>
              {t('Save')}
            </button>
          </div>
        </>
      )}
      {problem && (
        <p className="error" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
    </section>
  );
}

export function TemplatePage({ template, films, disabled, onBack, onNewFilm, onOpenFilm, onShare, onUpdate, onChanged }: {
  template: TemplateEntry;
  /** The films in the library made from it, most recently opened first. */
  films: LibraryProject[];
  disabled: boolean;
  onBack(): void;
  onNewFilm(): void;
  onOpenFilm(path: string): void;
  onShare(): void;
  onUpdate(): void;
  /** Its lessons were written: what lists them is read again. */
  onChanged(): void;
}) {
  const { t, chinese } = usePreferences();
  const [texts, setTexts] = useState<{ series: string; lessons: string } | null>(null);
  const [problem, setProblem] = useState('');
  const read = () => window.studio.templateTexts({ folder: template.folder }).then(setTexts, (e) => setProblem(reason(e)));
  useEffect(() => void read(), [template.folder, template.version]);
  const own = template.origin.from === 'mine';
  const name = (chinese && template.name_zh) || template.name;
  const summary = (chinese && template.summary_zh) || template.summary;
  const write = (file: 'SERIES.md' | 'LESSONS.md') => async (text: string) => {
    await window.studio.writeTemplateText(template.folder, file, text);
    await read();
    onChanged();
  };
  const date = (ms: number) => new Date(ms).toLocaleDateString(chinese ? 'zh-CN' : 'en', { month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <div className="template-page">
      <button className="quiet template-back" onClick={onBack}>
        <ArrowLeft size={14} />
        {t('Templates')}
      </button>
      <header className="template-page-head">
        <div>
          <span className="eyebrow">{t(own ? 'Your own template' : template.origin.from === 'builtin' ? 'A copy of a built-in template' : 'From openmotion.studio')}</span>
          <h1>{name}</h1>
          {summary && <p>{summary}</p>}
          <p className="note">{t('Version {0} · {1} films · {2} lessons', { 0: template.version, 1: films.length, 2: template.lessons ?? 0 })}</p>
        </div>
        <div className="template-page-actions">
          {template.newer && (
            <button className="quiet" disabled={disabled} onClick={onUpdate}>
              {t('Update to version {0}', { 0: template.newer })}
            </button>
          )}
          <button className="quiet" disabled={disabled} onClick={onShare}>
            {t('Share…')}
          </button>
          <button className="button primary" disabled={disabled || template.tooNew} onClick={onNewFilm}>
            {t('New film')}
            <ArrowRight size={16} />
          </button>
        </div>
      </header>
      {problem && (
        <p className="error" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
      {texts && (
        <div className="template-texts">
          <TemplateText
            title={t('Method')}
            note={t(own ? 'Your method and checklist. An agent may change it when a film teaches something new.' : "By the template's maker. Agents follow it and leave it as it is.")}
            text={texts.series}
            empty={t('No method written yet.')}
            editable={own}
            onSave={write('SERIES.md')}
          />
          <TemplateText
            title={t('Lessons')}
            note={t('What your films taught, newest first. The newest are given to the agent at every turn.')}
            text={texts.lessons}
            empty={t('No lessons yet. When a film is done, carry what it taught back to this template.')}
            editable
            onSave={write('LESSONS.md')}
          />
        </div>
      )}
      <section>
        <h2>{t('Films from this template')}</h2>
        {films.length ? (
          <ul className="series-list">
            {films.map((film) => (
              <li key={film.path}>
                <div>
                  <strong>{film.name}</strong>
                  <span className="note">{film.missing ? t('Project folder not found') : t('Last opened {0}', { 0: date(film.lastOpened) })}</span>
                </div>
                <button className="quiet" disabled={disabled || film.missing} onClick={() => onOpenFilm(film.path)}>
                  {t('Open')}
                  <ArrowRight size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">{t('No film from it in your projects yet.')}</p>
        )}
      </section>
      {template.history.length > 0 && (
        <section>
          <h2>{t('Versions')}</h2>
          <ol className="template-history">
            {[...template.history].reverse().map((entry, index) => (
              <li key={index}>
                <span className="mono">{`v${entry.version}`}</span>
                <span className="note">{entry.date}</span>
                <span>{entry.note}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

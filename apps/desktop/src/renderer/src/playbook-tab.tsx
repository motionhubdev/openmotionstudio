// The linked playbook workspace (docs/tech/playbooks.md). Its House rules, those this film added lit, each changed, removed or added here through the playbook's one
// writer; what it needs, met or missing here; the other films made from it and what each settled; the lessons waiting;
// and the film's own notes, its film.md, read-only.

import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PlaybookStatus, PlaybookTexts } from '../../shared/api';
import { Markdown } from './markdown';
import { needLabel, PlaybookMd } from './playbook-page';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';

/** A rule as it is shown and edited: without its bullet. */
const ruleText = (line: string) => line.replace(/^\s*[-*]\s+/, '');

export function PlaybookTab({ status, disabled, onChanged, onCover, onSaveAsOwn }: {
  status: PlaybookStatus;
  disabled: boolean;
  /** The playbook as a change of its rules left it. */
  onChanged(status: PlaybookStatus | null): void;
  onCover(): void;
  /** Drafts a playbook of the person's own from this film, with the agent. */
  onSaveAsOwn(): void;
}) {
  const { t, chinese } = usePreferences();
  const { playbook } = status;
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [texts, setTexts] = useState<PlaybookTexts | null>(null);
  const [readError, setReadError] = useState('');
  useEffect(() => {
    let current = true;
    const source = status.mine ? { folder: playbook.folder } : { from: 'builtin' as const, id: playbook.id };
    void window.studio.playbookTexts(source).then(
      (next) => {
        if (!current) return;
        setTexts(next);
        setReadError('');
      },
      (error) => { if (current) setReadError(reason(error)); },
    );
    return () => { current = false; };
  }, [status, playbook]);
  const updateMethod = async (write: Promise<PlaybookTexts>) => {
    setBusy(true);
    try {
      setTexts(await write);
      onChanged(await window.studio.playbookStatus());
    } finally {
      setBusy(false);
    }
  };
  const edit = async (was: string | null, now: string | null) => {
    setBusy(true);
    setProblem('');
    try {
      onChanged(await window.studio.editPlaybookRule(was, now));
      setEditing(null);
      setAdding(false);
      setText('');
    } catch (e) {
      setProblem(reason(e));
    } finally {
      setBusy(false);
    }
  };
  const off = disabled || busy;
  const editor = (was: string | null) => (
    <form
      className="playbook-rule-edit"
      data-update-draft={busy || text !== (was === null ? '' : ruleText(was))}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) void edit(was, text);
      }}
    >
      <input autoFocus value={text} maxLength={1000} aria-label={t('The rule')} onChange={(event) => setText(event.target.value)} />
      <button type="submit" className="icon-button" aria-label={t('Save the rule')} disabled={off || !text.trim()}>
        <Check size={14} />
      </button>
      <button type="button" className="icon-button" aria-label={t('Cancel')} onClick={() => (setEditing(null), setAdding(false))}>
        <X size={14} />
      </button>
    </form>
  );
  const rules = (
    <section>
      <h4>{t('House rules')}</h4>
      {!status.mine ? (
        <p className="note">{t('Its rules go to your copy in My playbooks, made when a film first teaches it one.')}</p>
      ) : (
        <>
          {status.rules.length === 0 && !adding && <p className="note">{t('No rules yet: when you correct something that holds for every film, the agent asks to make it one.')}</p>}
          <ul className="playbook-rules">
            {status.rules.map((rule) => (
              <li key={rule.text} className={rule.lit ? 'lit' : undefined} data-tip={rule.lit ? t('This film added it') : undefined}>
                {editing === rule.text ? (
                  editor(rule.text)
                ) : (
                  <>
                    <span>{ruleText(rule.text)}</span>
                    <button className="icon-button" aria-label={t('Edit the rule')} disabled={off} onClick={() => (setEditing(rule.text), setAdding(false), setText(ruleText(rule.text)))}>
                      <Pencil size={13} />
                    </button>
                    <button className="icon-button" aria-label={t('Remove the rule')} disabled={off} onClick={() => void edit(rule.text, null)}>
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {adding ? (
            editor(null)
          ) : (
            <button className="quiet" disabled={off} onClick={() => (setAdding(true), setEditing(null), setText(''))}>
              <Plus size={14} />
              {t('Add a rule')}
            </button>
          )}
        </>
      )}
    </section>
  );
  return (
    <div className="playbook-side">
      <header>
        <h3 className="verbatim">{(chinese && playbook.name_zh) || playbook.name}</h3>
        <span className="mono">{`v${playbook.version}`}</span>
      </header>
      <p className="note">
        {playbook.origin.from === 'mine' ? t('Your playbook. This film started from its files, and follows it as it is now.') : t("This film started from the files of its maker's playbook, and follows your copy in My playbooks.")}
      </p>
      {problem && (
        <p className="callout" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}

      <section>
        <h4>{t('Method')}</h4>
        {readError ? (
          <p className="callout" role="alert"><SystemMessage text={readError} error /></p>
        ) : texts && (
          <PlaybookMd
            key={playbook.id}
            texts={texts}
            rules={rules}
            inLibrary={status.mine}
            disabled={off}
            onWrite={(heading, body) => updateMethod(window.studio.writePlaybookMdChapter(playbook.folder, heading, body))}
            onDecide={(lesson, decision) => updateMethod(window.studio.decideLesson(playbook.folder, lesson, decision))}
          />
        )}
      </section>

      {texts && !texts.chapters.some(chapter => chapter.heading === 'House rules') && rules}

      {status.needs.length > 0 && (
        <section>
          <h4>{t('Needs')}</h4>
          <ul className="playbook-needs">
            {status.needs.map(({ need, met }) => (
              <li key={`${need.kind}-${need.provider ?? ''}-${need.id ?? ''}`}>
                <span>{needLabel(need, t)}</span>
                <span className="note">{met === null ? t('not checked') : met ? t('set up') : t('set it up in Settings')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {status.films.length > 0 && (
        <section>
          <h4>{t('Earlier films')}</h4>
          <ul className="playbook-earlier">
            {status.films.map((film, index) => (
              <li key={index}>
                <strong className="verbatim">{film.name}</strong>
                {film.settled && <span className="note">{film.settled}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {status.filmMd.trim() && (
        <details>
          <summary>{t('This film’s notes')}</summary>
          <Markdown source={status.filmMd} />
        </details>
      )}

      <section className="playbook-side-actions">
        <button className="quiet" disabled={disabled || !status.mine} onClick={onCover}>
          {t("Use this film's cover for the playbook")}
        </button>
        {playbook.origin.from !== 'mine' && (
          <button className="quiet" disabled={disabled} onClick={onSaveAsOwn}>
            {t('Save as a playbook of my own')}
          </button>
        )}
      </section>
    </div>
  );
}

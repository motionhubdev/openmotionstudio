// The film keeps its reader and unsaved edits between workspaces, but never plays two previews at once.
import { BookOpen, Check, Ellipsis, Minimize2, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { Activity, useEffect, useRef, useState } from 'react';
import { BookCheck, type BookCheckProps } from './book-check';
import { BookOverview } from './book-overview';
import { BookFilms, BookHistory } from './book-library';
import type { PlaybookStatus, PlaybookTexts } from '../../shared/api';
import { Markdown } from './markdown';
import { PlaybookMd, ShareDialog } from './playbook-page';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';

/** A rule as it is shown and edited: without its bullet. */
const ruleText = (line: string) => line.replace(/^\s*[-*]\s+/, '');

type Page = 'overview' | 'method' | 'lessons' | 'films' | 'history';

export function PlaybookTab({ visible, status, disabled, check, onChanged, onCover, onExample, onSaveAsOwn, onBack, onSettings, onQuote, onUpdate }: {
  visible: boolean;
  status: PlaybookStatus;
  disabled: boolean;
  check: BookCheckProps;
  onChanged(status: PlaybookStatus | null): void;
  onCover(): void;
  onExample(): void;
  onSaveAsOwn(): void;
  onBack(): void;
  onSettings(): void;
  onQuote(heading: string, text: string): void;
  onUpdate(): void;
}) {
  const { t, chinese } = usePreferences();
  const { playbook } = status;
  const name = (chinese && playbook.name_zh) || playbook.name;
  const [page, setPage] = useState<Page>('overview');
  const [jump, setJump] = useState<{ heading: string }>();
  const [share, setShare] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    more.current?.querySelector<HTMLButtonElement>('[role=menuitem]:enabled')?.focus();
    const outside = (event: PointerEvent) => {
      if (!more.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menu]);
  const pages: Record<Page, string> = {
    overview: t('Overview'), method: t('Production method'), lessons: t('Lessons'), films: t('Related films'), history: t('Version history'),
  };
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
  const refresh = () => void window.studio.playbookStatus().then(onChanged, error => setProblem(reason(error)));
  const library = { status, disabled: off, onChanged: refresh };
  const actions = [
    ...(status.mine ? [
      { label: t('Use this film as the example'), run: onExample },
      { label: t("Use this film's cover for the playbook"), run: onCover },
      { label: t('Share the playbook'), run: () => setShare(true) },
    ] : []),
    { label: t('Save as a playbook of my own'), run: onSaveAsOwn },
  ];
  return (
    <div className="playbook-side">
      <header className="book-head">
        <BookOpen size={18} />
        <h2 className="verbatim" data-tip={name}>{name}</h2>
        <span className="mono">{`v${playbook.version}`}</span>
        <button type="button" className="button book-update" disabled={off} onClick={onUpdate} data-tip={t('Review suggested changes before saving')}>
          <Sparkles size={14} />{t('Update the playbook')}
        </button>
        <div ref={more} className="book-more" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false);
        }} onKeyDown={event => {
          if (!menu) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            setMenu(false);
            more.current?.querySelector('button')?.focus();
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitem]:enabled'));
            items[(items.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
          }
        }}>
          <button type="button" className="icon-button" aria-label={t('Playbook actions')} aria-haspopup="menu" aria-expanded={menu} disabled={off} onClick={() => setMenu(!menu)}><Ellipsis size={18} /></button>
          {menu && <div className="menu" role="menu" aria-label={t('Playbook actions')}>
            {actions.map(({ label, run }) => <button type="button" role="menuitem" key={label} onClick={() => { setMenu(false); run(); }}>{label}</button>)}
          </div>}
        </div>
        <button type="button" className="icon-button" aria-label={t('Back to the picture')} data-tip={t('Back to the picture')} onClick={onBack}><Minimize2 size={15} /></button>
      </header>
      <nav className="book-nav" aria-label={t('Playbook')}>
        {(Object.keys(pages) as Page[]).map(id => (
          <button type="button" key={id} data-page={id} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>
            {pages[id]}{id === 'lessons' && status.lessons > 0 && <span className="tab-count">{status.lessons}</span>}
          </button>
        ))}
      </nav>
      {(problem || readError) && <p className="callout" role="alert"><SystemMessage text={problem || readError} error /></p>}
      {visible && page === 'overview' && <div className="book-scroll">
        <BookOverview status={status} texts={texts} onSettings={onSettings} onFilms={() => setPage('films')}
          onMethod={() => setPage('method')} onRules={() => { setJump({ heading: 'House rules' }); setPage('method'); }} />
        {status.filmMd.trim() && <details className="book-notes"><summary>{t('This film’s notes')}</summary><Markdown source={status.filmMd} /></details>}
      </div>}
      {texts && (['method', 'lessons'] as const).map(mode => (
        <Activity key={mode} mode={page === mode ? 'visible' : 'hidden'}>
          <div className="book-scroll">
            <PlaybookMd mode={mode} texts={texts} rules={rules} jump={jump} onQuote={onQuote}
              check={body => <BookCheck {...check} text={body} />}
              inLibrary={status.mine} disabled={off}
              onWrite={(heading, body) => updateMethod(window.studio.writePlaybookMdChapter(playbook.folder, heading, body))}
              onDecide={(lesson, decision) => updateMethod(window.studio.decideLesson(playbook.folder, lesson, decision))} />
          </div>
        </Activity>
      ))}
      {visible && page === 'films' && <div className="book-scroll"><BookFilms {...library} /></div>}
      {page === 'history' && <div className="book-scroll"><BookHistory {...library} /></div>}
      {share && <ShareDialog folder={playbook.folder} name={name} onClose={() => setShare(false)} />}
    </div>
  );
}

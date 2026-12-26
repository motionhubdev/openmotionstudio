// A playbook on a page of its own (ADR 0047, 0049, 0050, 0055), built in, in My playbooks or on openmotion.studio's catalog:
// its example played from its own source above what it is and what it does; below, in tabs, its playbook (its chapters,
// marked where they changed since its last version, and the lessons its films left, promoted or dismissed here), the films made from
// it (one set as its example), its versions (each kept one to go back to) and its files; and sharing it, with or without the
// person's rules and lessons. A playbook of the person's own is a series: each film made from it is an episode, which
// starts where the last one left the playbook.

import { ArrowLeft, ArrowRight, Quote, Image as ImageIcon, Pause, Pencil, Play, Volume2, VolumeX, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CoverSource, PlaybookMdChapter, PlaybookMdLesson, LibraryProject, PlaybookEntry, PlaybookExample, PlaybookNeed, PlaybookSource, PlaybookTexts, ShareInfo } from '../../shared/api';
import { Dialog } from './dialog';
import { Markdown } from './markdown';
import { SystemMessage, usePreferences } from './preferences';
import { FullscreenButton, silence, timecode, usePlayer } from './preview';
import { reason } from './reason';
import './playbook-reader.css';

/** Whether the person asked the system for less motion: the example then waits to be played. */

/** What a playbook leaves to each film, by folder, not file by file: an episode's footage can be hundreds of files. */
const folders = (paths: string[]) => {
  const all = [...new Set(paths.map((path) => path.split('/').slice(0, 2).join('/')))];
  return all.length > 4 ? `${all.slice(0, 4).join(', ')} … (+${all.length - 4})` : all.join(', ');
};

/** A need as a sentence names it: a voice service, its provider's where it names one, an MCP server, or an app. */
export const needLabel = (need: PlaybookNeed, t: (text: string, values?: Record<string, string | number>) => string) =>
  need.kind === 'voice' ? (need.provider ? t('the voice service “{0}”', { 0: need.provider }) : t('a voice service')) : need.kind === 'mcp' && need.id ? t('the MCP server “{0}”', { 0: need.id }) : need.id ?? t('an MCP server');

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The playbook's chapters by their fixed English headings (ADR 0050), as the page names them; another keeps its own. */
export const CHAPTERS: Record<string, string> = { Brief: 'Brief', Inputs: 'Inputs', Structure: 'Structure', Craft: 'Craft', Checklist: 'Checklist', 'House rules': 'House rules', Lessons: 'Lessons' };
const LESSONS = 'Lessons';
/** A lesson's line suggesting the rule it becomes, shown apart from its text. */
const SUGGESTED = /^Suggested rule:.*$/im;

/**
 * A playbook's example on the stage, as the editor plays a film: its build in a sandboxed frame on a dedicated preview
 * scheme (ADR 0004), initially paused, with play, its sound, a seek and the time. Its cover stands in while it builds, and where
 * it does not build or draw, with why.
 */
export function ExampleStage({ example, problem, cover, onTime, onFilm, source = 'example' }: {
  source?: 'example' | 'history' | 'film';
  example: Pick<PlaybookExample, 'build' | 'key'> | null;
  problem: string;
  cover?: string;
  onTime?(t: number): void;
  onFilm?(film: ReturnType<typeof usePlayer>['film']): void;
}) {
  const { t } = usePreferences();
  const title = source === 'example' ? t('Playbook example') : t('Version preview');
  const host = source === 'film' ? 'film' : source + '-' + example?.key;
  const build = example ? { ...example.build, version: example.key } : null;
  const player = usePlayer(build);
  const { film, playing, muted } = player;
  useEffect(() => onTime?.(player.t), [player.t, onTime]);
  useEffect(() => onFilm?.(film), [film, onFilm]);
  const failed = problem || (example && !example.build.ok ? example.build.errors[0] ?? t('The example did not build.') : '') || player.error || '';
  const unavailable = !film || !!failed || !example;
  const seconds = film?.seconds ?? 0;
  return (
    <div className="stage playbook-stage" role="group" aria-label={title}>
      <div className="playbook-picture" style={{ aspectRatio: film ? `${film.width} / ${film.height}` : '16 / 9' }}>
        {cover && (!film || failed) && <img src={cover} alt="" />}
        {example?.build.ok && (
          <iframe
            key={host}
            ref={player.frame}
            title={title}
            sandbox="allow-scripts"
            src={`oms-preview://${host}/?v=${example.build.version}`}
            style={failed ? { visibility: 'hidden' } : undefined}
          />
        )}
        {!unavailable && (
          <button type="button" className="example-toggle" aria-label={t(playing ? 'Pause' : 'Play')} onClick={player.toggle} />
        )}
        {!example && !problem && <span className="playbook-building note">{source === 'example' ? t('Building the example…') : t('Preparing preview…')}</span>}
        {failed && (
          <p className="playbook-example-problem" role="status">
            <SystemMessage text={failed.split('\n')[0]!} error />
          </p>
        )}
      </div>
      <div className="stage-bar">
        <button type="button" className="play" disabled={unavailable} aria-label={t(playing ? 'Pause' : 'Play')} onClick={player.toggle}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button
          type="button"
          className="icon-button"
          disabled={unavailable}
          aria-pressed={muted}
          aria-label={t(muted ? 'Sound off' : 'Sound on')}
          data-tip={t(muted ? 'Turn the sound on' : 'Turn the sound off')}
          onClick={() => player.setMuted(!muted)}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <input
          type="range"
          className="stage-seek"
          aria-label={t('Seek the film')}
          disabled={unavailable}
          min={0}
          max={seconds}
          step={0.01}
          value={player.t}
          style={{ '--progress': `${seconds ? (player.t / seconds) * 100 : 0}%` } as CSSProperties}
          onChange={(event) => {
            if (playing) player.tell({ type: 'oms:pause' });
            player.seek(Number(event.target.value));
          }}
        />
        <span className="timecode mono">
          {timecode(player.t)} <span>/ {timecode(seconds)}</span>
        </span>
        <FullscreenButton disabled={unavailable} />
      </div>
    </div>
  );
}

/** A chapter of the playbook as the person edits it: its whole text. */
function TextEditor({ label, text, disabled, onSave, onCancel }: { label: string; text: string; disabled: boolean; onSave(text: string): Promise<void>; onCancel(): void }) {
  const { t } = usePreferences();
  const [draft, setDraft] = useState(text);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  async function save() {
    setSaving(true);
    setProblem('');
    try {
      await onSave(draft);
    } catch (e) {
      setProblem(reason(e));
      setSaving(false);
    }
  }
  return (
    <div className="playbook-text-editor" data-update-draft={saving || draft !== text}>
      <textarea className="playbook-text-edit" aria-label={label} value={draft} spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
      <div className="playbook-text-actions">
        <button className="quiet" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button className="button primary" disabled={disabled || saving} onClick={() => void save()}>
          {t('Save')}
        </button>
      </div>
      {problem && (
        <p className="error" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
    </div>
  );
}

/** A new lesson becoming a rule: the rule, and the chapter it goes to. */
function Promote({ lesson, chapters, disabled, onCancel, onPromote }: { lesson: PlaybookMdLesson; disabled: boolean; chapters: string[]; onCancel(): void; onPromote(rule: string, to: string): Promise<void> }) {
  const { t } = usePreferences();
  const initialRule = lesson.suggested ?? lesson.heading.replace(/^\d{4}-\d{2}-\d{2}\s*[—-]\s*/, '');
  const [rule, setRule] = useState(initialRule);
  const [to, setTo] = useState(chapters.includes('House rules') ? 'House rules' : chapters[0]!);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  async function promote() {
    setSaving(true);
    setProblem('');
    try {
      await onPromote(rule, to);
    } catch (e) {
      setProblem(reason(e));
      setSaving(false);
    }
  }
  return (
    <div className="playbook-promote" data-update-draft={saving || rule !== initialRule}>
      <label>
        <span>{t('The rule')}</span>
        <textarea aria-label={t('The rule')} value={rule} rows={2} onChange={(event) => setRule(event.target.value)} />
      </label>
      <label>
        <span>{t('Into the chapter')}</span>
        <select value={to} onChange={(event) => setTo(event.target.value)}>
          {chapters.map((chapter) => (
            <option key={chapter} value={chapter}>
              {CHAPTERS[chapter] ? t(CHAPTERS[chapter]) : chapter}
            </option>
          ))}
        </select>
      </label>
      {problem && (
        <p className="error" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
      <div className="playbook-text-actions">
        <button className="quiet" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button className="button primary" disabled={disabled || saving || !rule.trim()} onClick={() => void promote()}>
          {t('Promote to a rule')}
        </button>
      </div>
    </div>
  );
}

/** The lines of `before` and `after`, each kept, removed or added: the longest run they share, line by line. */
export function lineDiff(before: string, after: string): { kind: 'same' | 'removed' | 'added'; line: string }[] {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  // Too long to compare line by line in the page: all of it removed, all of it added.
  if (a.length * b.length > 4_000_000) return [...a.map((line) => ({ kind: 'removed' as const, line })), ...b.map((line) => ({ kind: 'added' as const, line }))];
  const runs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) runs[i]![j] = a[i] === b[j] ? runs[i + 1]![j + 1]! + 1 : Math.max(runs[i + 1]![j]!, runs[i]![j + 1]!);
  const lines: { kind: 'same' | 'removed' | 'added'; line: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) lines.push({ kind: 'same', line: a[i++]! }), j++;
    else if (j < b.length && (i === a.length || runs[i]![j + 1]! >= runs[i + 1]![j]!)) lines.push({ kind: 'added', line: b[j++]! });
    else lines.push({ kind: 'removed', line: a[i++]! });
  }
  return lines;
}

/** A chapter changed since the playbook's last version. */
const changedChapter = (chapter: PlaybookMdChapter) => chapter.previous !== undefined && chapter.previous !== chapter.text;

interface ReaderProps {
  rules?: ReactNode;
  mode?: 'method' | 'lessons';
  check?: (text: string) => ReactNode;
  jump?: { heading: string };
  onQuote?(heading: string, text: string): void;
  texts: PlaybookTexts;
  inLibrary: boolean;
  disabled: boolean;
  onWrite(heading: string, text: string): Promise<void>;
  onDecide(lesson: string, decision: { dismiss: true } | { rule: string; to: string }): Promise<void>;
}

function Chapter({ chapter, texts, rules, mode, check, onQuote, inLibrary, disabled, onWrite }: ReaderProps & { chapter: PlaybookMdChapter }) {
  const { t } = usePreferences();
  const [editing, setEditing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const heading = CHAPTERS[chapter.heading] ? t(CHAPTERS[chapter.heading]!) : chapter.heading;
  const body = chapter.text.replace(/<!--[\s\S]*?-->/g, '').trim();
  const showRules = rules && chapter.heading === 'House rules' && !body.split('\n').some(line => line.trim() && !/^\s*[-*]\s+\S/.test(line));
  const note = comparing
    ? texts.against !== undefined ? t('Its changes since version {0}.', { 0: texts.against }) : t("Its changes since the playbook's last version.")
    : inLibrary ? t('Every agent follows it. You, or an agent in a film, may change it.') : t('Your changes go to your copy in My playbooks, made when a film first starts from this playbook.');
  return (
    <>
      <div className="playbook-tab-head">
        {mode ? <h3>{heading}</h3> : <p className="note">{note}</p>}
        <div className="playbook-chapter-tools">
          {changedChapter(chapter) && !editing && (
            <button className="quiet" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>
              {comparing ? t('Hide changes') : t('Show changes')}
            </button>
          )}
          {onQuote && body && !editing && !comparing && (
            <button className="quiet book-quote" onClick={() => onQuote(heading, body)}>
              <Quote size={14} />{t('Quote in chat')}
            </button>
          )}
          {inLibrary && !editing && !showRules && (
            <button className="quiet" disabled={disabled} onClick={() => (setEditing(true), setComparing(false))}>
              <Pencil size={14} />{t('Edit')}
            </button>
          )}
        </div>
      </div>
      {mode && (editing || comparing) && <p className="note">{note}</p>}
      {comparing && chapter.previous !== undefined ? (
        <pre className="playbook-diff" aria-label={t('Changes')}>
          {lineDiff(chapter.previous, chapter.text).map((each, index) => (
            <div key={index} className={each.kind}>
              <span aria-hidden="true">{each.kind === 'added' ? '+' : each.kind === 'removed' ? '-' : ' '}</span>
              {each.line || ' '}
            </div>
          ))}
        </pre>
      ) : editing ? (
        <TextEditor
          disabled={disabled}
          label={heading}
          text={chapter.text}
          onSave={async (text) => {
            await onWrite(chapter.heading, text);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="book-chapter-body" data-heading={heading}>
          {showRules ? rules : check && chapter.heading === 'Checklist' ? check(chapter.text) : body ? (
            <div className="playbook-markdown"><Markdown source={chapter.text} /></div>
          ) : <p className="note">{t('Nothing written here yet.')}</p>}
        </div>
      )}
    </>
  );
}

/** The selection action belongs to the selected passage, so it scrolls away with it. */
function QuoteSelection({ onQuote }: Pick<ReaderProps, 'onQuote'>) {
  const { t } = usePreferences();
  const anchor = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState<{ heading: string; text: string; left: number; top: number }>();
  useEffect(() => {
    const root = anchor.current!.parentElement!;
    const read = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed || !root.contains(selection.anchorNode)) return setQuote(undefined);
      const range = selection.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const body = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.book-chapter-body');
      const text = selection.toString().trim();
      if (!body || !text) return setQuote(undefined);
      const bounds = root.getBoundingClientRect();
      const rect = range.getClientRects()[0];
      if (!rect) return setQuote(undefined);
      const viewport = root.closest<HTMLElement>('.book-scroll')!;
      const edge = viewport.getBoundingClientRect().top + viewport.querySelector<HTMLElement>('.book-reader-select')!.offsetHeight;
      const top = rect.top < edge + 40 ? range.getBoundingClientRect().bottom + 46 : rect.top;
      setQuote({ heading: body.dataset.heading!, text, left: rect.left - bounds.left, top: top - bounds.top });
    };
    read();
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, []);
  return (
    <div ref={anchor}>
      {quote && <button type="button" className="button book-quote-selection" style={{ left: `clamp(0px, ${quote.left}px, 100% - 164px)`, top: quote.top }}
        onMouseDown={event => event.preventDefault()} onClick={() => {
          window.getSelection()?.removeAllRanges();
          onQuote?.(quote.heading, quote.text);
        }}>
        <Quote size={14} />{t('Quote selection')}
      </button>}
    </div>
  );
}

function MethodReader(props: ReaderProps) {
  const { t } = usePreferences();
  const { texts, jump, onQuote } = props;
  const root = useRef<HTMLDivElement>(null);
  const compact = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(texts.chapters[0]?.heading);
  const label = (heading: string) => CHAPTERS[heading] ? t(CHAPTERS[heading]) : heading;
  const sections = () => Array.from(root.current!.querySelectorAll<HTMLElement>('[data-chapter]'));
  const scrollTo = (heading: string) => {
    const section = sections().find(item => item.dataset.chapter === heading);
    if (!section) return;
    const scroller = root.current!.closest<HTMLElement>('.book-scroll')!;
    const top = section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - compact.current!.offsetHeight - 12;
    scroller.scrollBy({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    setActive(heading);
  };
  useLayoutEffect(() => {
    const scroller = root.current!.closest<HTMLElement>('.book-scroll')!;
    const sync = () => {
      const line = scroller.getBoundingClientRect().top + compact.current!.offsetHeight + 24;
      const list = sections();
      const current = list.filter(item => item.getBoundingClientRect().top <= line).at(-1) ?? list[0];
      setActive(current?.dataset.chapter);
    };
    scroller.addEventListener('scroll', sync);
    const measure = () => {
      root.current!.style.setProperty('--reader-height', `${scroller.clientHeight}px`);
      sync();
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', sync);
      resize.disconnect();
    };
  }, []);
  const lastJump = useRef<ReaderProps['jump']>(undefined);
  useLayoutEffect(() => {
    if (jump && jump !== lastJump.current) scrollTo(jump.heading);
    lastJump.current = jump;
  }, [jump]);
  return (
    <div ref={root} className="book-reader">
      <div ref={compact} className="book-reader-select">
        <select aria-label={t('Chapters')} value={active} onChange={event => scrollTo(event.target.value)}>
          {texts.chapters.map(chapter => <option key={chapter.heading} value={chapter.heading}>{label(chapter.heading)}</option>)}
        </select>
      </div>
      <nav className="playbook-chapters" aria-label={t('Chapters')}>
        {texts.chapters.map(chapter => (
          <button key={chapter.heading} aria-current={active === chapter.heading} onClick={() => scrollTo(chapter.heading)}>
            <span>{label(chapter.heading)}</span>
            {changedChapter(chapter) && <span className="playbook-changed" role="img" aria-label={t('Changed since the last version')} data-tip={t('Changed since the last version')} />}
          </button>
        ))}
      </nav>
      <div className="book-pages">
        {texts.chapters.map(chapter => (
          <section key={chapter.heading} data-chapter={chapter.heading} aria-label={label(chapter.heading)}>
            <Chapter {...props} chapter={chapter} />
          </section>
        ))}
        {onQuote && <QuoteSelection onQuote={onQuote} />}
      </div>
    </div>
  );
}

/**
 * The playbook: its chapters on the left, a dot on each changed since the playbook's last version, and the one chosen on
 * the right, written in place, or its changes line by line; under Lessons, each lesson to promote or dismiss.
 */
export function PlaybookMd(props: ReaderProps) {
  const { texts, mode, inLibrary, disabled, onDecide } = props;
  const { t } = usePreferences();
  const [chosen, setChosen] = useState(texts.chapters[0]?.heading ?? LESSONS);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const fresh = texts.lessons.filter((lesson) => lesson.status === 'new').length;
  const chapter = texts.chapters.find((each) => each.heading === chosen);
  const label = (heading: string) => (CHAPTERS[heading] ? t(CHAPTERS[heading]) : heading);
  const ruleChapters = texts.chapters.map((each) => each.heading);
  const choose = (heading: string) => {
    setChosen(heading);
    setPromoting(null);
  };
  const [filter, setFilter] = useState<PlaybookMdLesson['status']>('new');
  const filters = [
    { key: 'new', name: t('Awaiting review') },
    { key: 'promoted', name: t('Adopted') },
    { key: 'dismissed', name: t('Dismissed') },
  ] as const;
  const lessons = texts.lessons.filter(lesson => !mode || filter === lesson.status).reverse();
  const decide = async (lesson: string, decision: Parameters<ReaderProps['onDecide']>[1]) => {
    setProblem('');
    try {
      await onDecide(lesson, decision);
    } catch (e) {
      setProblem(reason(e));
    }
  };
  const dot = <span className="playbook-changed" role="img" aria-label={t('Changed since the last version')} data-tip={t('Changed since the last version')} />;
  const status = (lesson: PlaybookMdLesson) =>
    lesson.status === 'promoted'
      ? t('Promoted to {0}', { 0: lesson.to ? label(lesson.to) : t('a rule') })
      : lesson.status === 'dismissed'
        ? t('Dismissed')
        : t('New');
  if (mode === 'method') return <MethodReader {...props} />;
  return (
    <div className={mode === 'lessons' ? 'book-lessons' : 'playbook-method'}>
      {!mode && <nav className="playbook-chapters" aria-label={t('Chapters')}>
        {texts.chapters.map((each) => (
          <button key={each.heading} aria-current={chosen === each.heading} onClick={() => choose(each.heading)}>
            <span>{label(each.heading)}</span>
            {changedChapter(each) && dot}
          </button>
        ))}
        {(inLibrary || texts.lessons.length > 0) && (
          <button aria-current={chosen === LESSONS} onClick={() => choose(LESSONS)}>
            <span>{t('Lessons')}</span>
            {texts.lessons.some((lesson) => lesson.changed) && dot}
            {fresh > 0 && <span className="count">{fresh}</span>}
          </button>
        )}
      </nav>}
      <div className="playbook-chapter">
        {chapter && mode !== 'lessons' ? <Chapter key={chapter.heading} {...props} chapter={chapter} /> : (
          <>
            {mode && texts.lessons.length > 0 && (
              <div className="book-lesson-filters" role="group" aria-label={t('Lessons')}>
                {filters.map(({ key, name }) => (
                  <button key={key} type="button" aria-pressed={key === filter} disabled={!!promoting} onClick={() => { setFilter(key); setProblem(''); }}>
                    {name}<span>{texts.lessons.filter(lesson => lesson.status === key).length}</span>
                  </button>
                ))}
              </div>
            )}
            {(!mode || filter === 'new') && lessons.length > 0 && <p className="note">{t('Only lessons you adopt become part of the method.')}</p>}
            {problem && (
              <p className="error" role="alert">
                <SystemMessage text={problem} error />
              </p>
            )}
            {lessons.length ? (
              <ol className="playbook-lessons">
                {lessons.map((lesson) => (
                  <li key={lesson.heading} className={lesson.status === 'new' ? '' : 'decided'}>
                    <div className="playbook-lesson-head">
                      {lesson.changed && dot}
                      <strong>{lesson.heading}</strong>
                      {(!mode || lesson.status === 'promoted') && <span className={`playbook-tag ${lesson.status}`}>{status(lesson)}</span>}
                    </div>
                    {mode && lesson.source && <span className="note">{t('From film “{0}”', { 0: lesson.source })}</span>}
                    {lesson.text.replace(SUGGESTED, '').trim() && (
                      <div className="playbook-markdown">
                        <Markdown source={lesson.text.replace(SUGGESTED, '').trim()} />
                      </div>
                    )}
                    {lesson.suggested && <p className="playbook-suggested">{t('Suggested rule: {0}', { 0: lesson.suggested })}</p>}
                    {inLibrary && lesson.status === 'new' && promoting !== lesson.heading && (
                      <div className="playbook-lesson-actions">
                        {mode && lesson.suggested && ruleChapters.includes('House rules') && (
                          <button className="button" disabled={disabled || !!promoting} onClick={() => void decide(lesson.heading, { rule: lesson.suggested!, to: 'House rules' })}>
                            {t('Adopt as a house rule')}
                          </button>
                        )}
                        <button className="quiet" disabled={disabled || !!promoting} onClick={() => setPromoting(lesson.heading)}>
                          <ArrowRight size={14} />
                          {mode ? t('Edit before adopting') : t('Promote to a rule')}
                        </button>
                        <button className="quiet" disabled={disabled || !!promoting} onClick={() => void decide(lesson.heading, { dismiss: true })}>
                          <X size={14} />
                          {t('Ignore')}
                        </button>
                      </div>
                    )}
                    {promoting === lesson.heading && (
                      <Promote
                        lesson={lesson}
                        disabled={disabled}
                        chapters={ruleChapters}
                        onCancel={() => setPromoting(null)}
                        onPromote={async (rule, to) => {
                          await onDecide(lesson.heading, { rule, to });
                          setPromoting(null);
                        }}
                      />
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="note">{!texts.lessons.length
                ? t('No lessons yet: notes on what a film taught, kept here until one becomes a rule.')
                : filter === 'new' ? t('No lessons awaiting review.') : filter === 'promoted' ? t('No adopted lessons yet.') : t('No dismissed lessons.')}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

type Tab = 'method' | 'films' | 'versions' | 'files';

export function PlaybookPage({ playbook, films, disabled, notes, onBack, onUse, onOpenFilm, onUpdate, onChanged }: {
  playbook: PlaybookEntry;
  /** The films in the library made from it, most recently opened first. */
  films: LibraryProject[];
  disabled: boolean;
  /** What the page says beside its use: what the playbook needs that is missing, what downloading it takes. */
  notes?: ReactNode;
  onBack(): void;
  /** A new film from it: one of My playbooks, or a built-in or catalog one used for the first time. */
  onUse(): void;
  onOpenFilm(path: string): void;
  onUpdate(): void;
  /** It was written (its texts, its cover, a film carried back): what lists it is read again. */
  onChanged(): void;
}) {
  const { t, chinese } = usePreferences();
  const mine = playbook.place === 'mine';
  const own = playbook.origin.from === 'mine';
  const source: PlaybookSource | null = mine ? { folder: playbook.folder } : playbook.place === 'builtin' ? { from: 'builtin', id: playbook.id } : null;
  const name = (chinese && playbook.name_zh) || playbook.name;
  const summary = (chinese && playbook.summary_zh) || playbook.summary;
  const [texts, setTexts] = useState<PlaybookTexts | null>(null);
  const [example, setExample] = useState<PlaybookExample | null>(null);
  const [exampleProblem, setExampleProblem] = useState('');
  const [tab, setTab] = useState<Tab>('method');
  const [at, setAt] = useState(0);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  /** The kept version the Method tab compares with; its last until the person picks another. */
  const [against, setAgainst] = useState<number | undefined>(undefined);
  const [sharing, setSharing] = useState(false);

  const read = () => (source ? window.studio.playbookTexts(source, against).then(setTexts, (e) => setProblem(reason(e))) : Promise.resolve());
  useEffect(() => void read(), [playbook.place, playbook.folder, playbook.version, against]);
  useEffect(() => {
    if (!source) return;
    let current = true;
    setExample(null);
    setExampleProblem('');
    window.studio.playbookExample(source).then(
      (built) => current && setExample(built),
      (e) => current && setExampleProblem(reason(e)),
    );
    return () => {
      current = false;
    };
  }, [playbook.place, playbook.folder, playbook.version, playbook.updated, playbook.example]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(reason(e));
    } finally {
      setBusy(false);
    }
  };
  const setCover = (from: CoverSource) =>
    act(async () => {
      if (await window.studio.setPlaybookCover(playbook.folder, from)) onChanged();
    });
  const writeChapter = async (heading: string, text: string) => {
    await window.studio.writePlaybookMdChapter(playbook.folder, heading, text);
    await read();
    onChanged();
  };
  const decide = async (lesson: string, decision: { dismiss: true } | { rule: string; to: string }) => {
    await window.studio.decideLesson(playbook.folder, lesson, decision);
    await read();
    onChanged();
  };
  const setExampleFilm = (path: string) =>
    act(async () => {
      await window.studio.setPlaybookExample(playbook.folder, path);
      onChanged();
    });
  const goBack = (version: number) =>
    act(async () => {
      if (!(await window.studio.revertPlaybook(playbook.folder, version))) return;
      setAgainst(undefined);
      await read();
      onChanged();
    });
  // The kept versions to go back to, each once, on the newest line of its history.
  const kept = new Set(texts?.versions ?? []);
  const offered = new Set<number>();

  const tabs: { id: Tab; label: string; count?: number }[] = source
    ? [
        { id: 'method', label: t('Method'), count: texts?.lessons.filter((lesson) => lesson.status === 'new').length },
        ...(mine
          ? [
              { id: 'films' as const, label: t('Films'), count: films.length },
              { id: 'versions' as const, label: t('Versions'), count: playbook.history.length },
            ]
          : []),
        { id: 'files', label: t('Files'), count: texts?.files.length },
      ]
    : [];
  const date = (ms: number) => new Date(ms).toLocaleDateString(chinese ? 'zh-CN' : 'en', { month: 'short', day: 'numeric', year: 'numeric' });
  const seconds = playbook.seconds;
  const eyebrow = mine
    ? t(own ? 'Your own playbook' : playbook.origin.from === 'builtin' ? 'A copy of a built-in playbook' : 'From openmotion.studio')
    : t(playbook.place === 'builtin' ? 'Built into the Studio' : 'On openmotion.studio');

  return (
    <div className="playbook-page">
      <button className="quiet playbook-back" onClick={onBack}>
        <ArrowLeft size={14} />
        {t('Playbooks')}
      </button>
      <header className="playbook-hero">
        <div className="playbook-hero-picture">
          {source ? (
            <ExampleStage example={example} problem={exampleProblem} cover={playbook.coverImage} onTime={setAt} />
          ) : (
            <div className="stage playbook-stage">
              <div className="playbook-picture">{playbook.poster && <img src={playbook.poster} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}</div>
              <p className="note playbook-poster-note">{t('Download it into My playbooks to play its example.')}</p>
            </div>
          )}
          {example?.film && <p className="note">{t('The example is the film “{0}”, made from this playbook.', { 0: example.film })}</p>}
          {!example?.film && example && example.unmet.length > 0 && (
            <p className="note">{t('This playbook leaves {0} to each film: its example plays without them.', { 0: folders(example.unmet) })}</p>
          )}
        </div>
        <div className="playbook-hero-text">
          <span className="eyebrow">{eyebrow}</span>
          <h1>{name}</h1>
          {summary && <p>{summary}</p>}
          <dl className="playbook-facts">
            <div>
              <dt>{t('Version')}</dt>
              <dd>{playbook.version}</dd>
            </div>
            {seconds ? (
              <div>
                <dt>{t('Length')}</dt>
                <dd>{t('{0} seconds', { 0: seconds })}</dd>
              </div>
            ) : null}
            {mine && (
              <div>
                <dt>{t('Films')}</dt>
                <dd>{films.length}</dd>
              </div>
            )}
            {mine && (
              <div>
                <dt>{t('Lessons')}</dt>
                <dd>{playbook.lessons ?? 0}</dd>
              </div>
            )}
          </dl>
          {notes}
          {playbook.newer && (
            <p className="playbook-newer">
              {t('Version {0} is out.', { 0: playbook.newer })}
              <button className="quiet" disabled={disabled} onClick={onUpdate}>
                {t('Update')}
              </button>
            </p>
          )}
          <div className="playbook-page-actions">
            <button className="button primary" disabled={disabled || playbook.tooNew} onClick={() => { silence(); onUse(); }}>
              {t(mine ? 'New film' : 'Use this playbook')}
              <ArrowRight size={16} />
            </button>
            {mine && (
              <button className="quiet" disabled={disabled || !playbook.coverImage} onClick={() => setSharing(true)}>
                {t('Share…')}
              </button>
            )}
          </div>
          {mine && (
            <div className="playbook-cover-actions">
              {!playbook.coverImage && <p className="note">{t('No cover yet: a playbook carries one.')}</p>}
              <button className="quiet" disabled={disabled || busy || !example?.build.ok} onClick={() => void setCover({ at })}>
                <ImageIcon size={14} />
                {t('Use this frame as the cover')}
              </button>
              <button className="quiet" disabled={disabled || busy} onClick={() => void setCover('file')}>
                {t('Choose a cover picture…')}
              </button>
            </div>
          )}
        </div>
      </header>
      {problem && (
        <p className="error" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
      {tabs.length > 0 && (
        <>
          <div className="segmented playbook-tabs" role="tablist" aria-label={t('About the playbook')}>
            {tabs.map((each) => (
              <button key={each.id} role="tab" aria-selected={tab === each.id} aria-pressed={tab === each.id} onClick={() => setTab(each.id)}>
                {each.label}
                {each.count ? <span className="count">{each.count}</span> : null}
              </button>
            ))}
          </div>
          <section className="playbook-tab" role="tabpanel">
            {tab === 'method' && texts && mine && (texts.versions?.length ?? 0) > 0 && (
              <label className="playbook-against note">
                {t('Compare with version')}{' '}
                <select value={texts.against ?? ''} onChange={(event) => setAgainst(Number(event.target.value))}>
                  {[...(texts.versions ?? [])].reverse().map((version) => (
                    <option key={version} value={version}>{`v${version}`}</option>
                  ))}
                </select>
              </label>
            )}
            {tab === 'method' && texts && (
              <PlaybookMd key={`${playbook.place}-${playbook.folder}`} texts={texts} inLibrary={mine} disabled={disabled} onWrite={writeChapter} onDecide={decide} />
            )}
            {tab === 'films' && (
              <>
                {films.length ? (
                  <ul className="playbook-films">
                    {films.map((film) => (
                      <li key={film.path}>
                        <div className="playbook-film-cover">{film.cover ? <img src={film.cover} alt="" /> : null}</div>
                        <div className="playbook-film-text">
                          <strong>{film.name}</strong>
                          <span className="note">
                            {film.origin?.version ? `${t('From version {0}', { 0: film.origin.version })} · ` : ''}
                            {t('Last opened {0}', { 0: date(film.lastOpened) })}
                          </span>
                        </div>
                        <div className="playbook-film-actions">
                          {playbook.example === film.path ? (
                            <span className="note">{t('The example')}</span>
                          ) : (
                            <button className="quiet" disabled={disabled || busy} onClick={() => void setExampleFilm(film.path)}>
                              {t('Set as the example')}
                            </button>
                          )}
                          <button className="quiet" disabled={disabled || busy || !film.cover} onClick={() => void setCover({ film: film.path })}>
                            {t('Use its cover')}
                          </button>
                          <button className="quiet" disabled={disabled} onClick={() => { silence(); onOpenFilm(film.path); }}>
                            {t('Open')}
                            <ArrowRight size={14} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="note">{t('No film from it in your projects yet.')}</p>
                )}
              </>
            )}
            {tab === 'versions' && (
              <ol className="playbook-history">
                {[...playbook.history].reverse().map((entry, index) => {
                  const back = kept.has(entry.version) && !offered.has(entry.version);
                  if (back) offered.add(entry.version);
                  return (
                    <li key={index}>
                      <span className="mono">{`v${entry.version}`}</span>
                      <span className="note">{entry.date}</span>
                      <span>
                        {entry.note}
                        {entry.project ? <span className="note"> · {entry.project}</span> : null}
                      </span>
                      {back && (
                        <button className="quiet" disabled={disabled || busy} onClick={() => void goBack(entry.version)}>
                          {t('Go back to this')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            {tab === 'files' && (
              <>
                <p className="note">{t('What it gives each new film.')}</p>
                <ul className="playbook-files">
                  {(texts?.files ?? []).map((file) => (
                    <li key={file.path}>
                      <span className="mono">{file.path}</span>
                      <span className="note">{size(file.bytes)}</span>
                    </li>
                  ))}
                </ul>
                {playbook.leave.length > 0 && (
                  <>
                    <h3>{t('Left to each film')}</h3>
                    <p className="note">{t('Each film brings its own: {0}', { 0: playbook.leave.join(', ') })}</p>
                  </>
                )}
                {playbook.needs.length > 0 && (
                  <>
                    <h3>{t('Needs')}</h3>
                    <ul className="playbook-files">
                      {playbook.needs.map((need) => (
                        <li key={`${need.kind}-${need.provider ?? ''}-${need.id ?? ''}`}>
                          <span>{needLabel(need, t)}</span>
                          {need.why && <span className="note">{need.why}</span>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </section>
        </>
      )}
      {sharing && <ShareDialog folder={playbook.folder} name={name} onClose={() => setSharing(false)} />}
    </div>
  );
}

/**
 * Sharing one of My playbooks: whether its House rules and lessons, the person's own, go with it (neither unless they
 * tick it), and the media its files lack, filled from the film its example plays where that film has them.
 */
export function ShareDialog({ folder, name, onClose }: { folder: string; name: string; onClose(): void }) {
  const { t } = usePreferences();
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [rules, setRules] = useState(false);
  const [lessons, setLessons] = useState(false);
  const [fill, setFill] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    window.studio.shareInfo(folder).then(setInfo, (e) => setProblem(reason(e)));
  }, [folder]);
  const share = async () => {
    setBusy(true);
    setProblem('');
    try {
      if (await window.studio.sharePlaybook(folder, { rules, lessons, fill: !!info?.fill && fill })) onClose();
    } catch (e) {
      setProblem(reason(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog label={t('Share the playbook')} onClose={onClose}>
      <div className="panel-head">
        <h2>{t('Share “{0}”', { 0: name })}</h2>
        <button className="icon-button" aria-label={t('Close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <p className="note">{t('A playbook file carries its method, its cover and its files. Your rules and lessons stay here unless you include them.')}</p>
      {info && (
        <div className="share-choices">
          <label>
            <input type="checkbox" checked={rules} disabled={!info.rules} onChange={(event) => setRules(event.target.checked)} />
            {t('Include my house rules ({0})', { 0: info.rules })}
          </label>
          <label>
            <input type="checkbox" checked={lessons} disabled={!info.lessons} onChange={(event) => setLessons(event.target.checked)} />
            {t('Include my lessons ({0})', { 0: info.lessons })}
          </label>
          {info.missing.length > 0 &&
            (info.fill ? (
              <label>
                <input type="checkbox" checked={fill} onChange={(event) => setFill(event.target.checked)} />
                {t('Put the media its files name into it, from the film “{0}”: {1}', { 0: info.fill, 1: folders(info.missing) })}
              </label>
            ) : (
              <p className="note">{t('Its files name media they do not keep: {0}', { 0: folders(info.missing) })}</p>
            ))}
        </div>
      )}
      {problem && (
        <p className="callout" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
      <div className="dialog-actions">
        <button className="button" onClick={onClose}>
          {t('Cancel')}
        </button>
        <button className="button primary" disabled={!info || busy} onClick={() => void share()}>
          {t('Choose where to save')}
        </button>
      </div>
    </Dialog>
  );
}

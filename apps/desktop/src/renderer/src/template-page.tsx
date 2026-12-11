// A template on a page of its own (ADR 0047, 0049, 0050), built in, in My templates or on openmotion.studio's catalog:
// its example played from its own source above what it is and what it does; below, in tabs, its handbook (its chapters,
// marked where they changed since its last version, and the lessons its films left, promoted or dismissed here), the films made from
// it, its versions and its files. A template of the person's own is a series: each film made from it is an episode, which
// starts where the last one left the template.

import { ArrowLeft, ArrowRight, Check, Image as ImageIcon, Pause, Pencil, Play, Volume2, VolumeX, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import type { CoverSource, HandbookChapter, HandbookLesson, LibraryProject, TemplateEntry, TemplateExample, TemplateSource, TemplateStatus, TemplateTexts } from '../../shared/api';
import { Markdown } from './markdown';
import { SystemMessage, usePreferences } from './preferences';
import { timecode, usePlayer } from './preview';
import { reason } from './reason';

/** Whether the person asked the system for less motion: the example then waits to be played. */
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What a template leaves to each film, by folder, not file by file: an episode's footage can be hundreds of files. */
const folders = (paths: string[]) => {
  const all = [...new Set(paths.map((path) => path.split('/').slice(0, 2).join('/')))];
  return all.length > 4 ? `${all.slice(0, 4).join(', ')} … (+${all.length - 4})` : all.join(', ');
};

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The handbook's chapters by their fixed English headings (ADR 0050), as the page names them; another keeps its own. */
const CHAPTERS: Record<string, string> = { Brief: 'Brief', Structure: 'Structure', Craft: 'Craft', Checklist: 'Checklist', 'House rules': 'House rules', Lessons: 'Lessons' };
const LESSONS = 'Lessons';
/** A lesson's line suggesting the rule it becomes, shown apart from its text. */
const SUGGESTED = /^Suggested rule:.*$/im;

/**
 * A template's example on the stage, as the editor plays a film: its build in a sandboxed frame on Home's preview
 * scheme (ADR 0004), looping, with play, its sound, a seek and the time. Its cover stands in while it builds, and where
 * it does not build or draw, with why.
 */
function ExampleStage({ example, problem, cover, onTime }: { example: TemplateExample | null; problem: string; cover?: string; onTime(t: number): void }) {
  const { t } = usePreferences();
  const build = example ? { ...example.build, version: example.key } : null;
  const player = usePlayer(build);
  const { film, playing, muted } = player;
  useEffect(() => player.setLoop(true), []);
  // A film that has drawn its first frame starts by itself, unless the person asked for less motion.
  useEffect(() => {
    if (film && !reducedMotion()) player.tell({ type: 'oms:play' });
  }, [film]);
  useEffect(() => onTime(player.t), [player.t]);
  const failed = problem || (example && !example.build.ok ? example.build.errors[0] ?? t('The example did not build.') : '') || player.error || '';
  const seconds = film?.seconds ?? 0;
  return (
    <div className="stage template-stage" role="group" aria-label={t('Template example')}>
      <div className="template-picture" style={{ aspectRatio: film ? `${film.width} / ${film.height}` : '16 / 9' }}>
        {cover && (!film || failed) && <img src={cover} alt="" />}
        {example?.build.ok && (
          <iframe
            key={example.key}
            ref={player.frame}
            title={t('Template example')}
            sandbox="allow-scripts"
            src={`oms-preview://film/?v=${example.build.version}`}
            style={failed ? { visibility: 'hidden' } : undefined}
          />
        )}
        {!example && !problem && <span className="template-building note">{t('Building the example…')}</span>}
        {failed && (
          <p className="template-example-problem" role="status">
            <SystemMessage text={failed.split('\n')[0]!} error />
          </p>
        )}
      </div>
      <div className="stage-bar">
        <button type="button" className="play" disabled={!film} aria-label={t(playing ? 'Pause' : 'Play')} onClick={player.toggle}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button
          type="button"
          className="icon-button"
          disabled={!film}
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
          disabled={!film}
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
      </div>
    </div>
  );
}

/** A chapter of the handbook as the person edits it: its whole text. */
function TextEditor({ label, text, onSave, onCancel }: { label: string; text: string; onSave(text: string): Promise<void>; onCancel(): void }) {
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
    <div className="template-text-editor">
      <textarea className="template-text-edit" aria-label={label} value={draft} spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
      <div className="template-text-actions">
        <button className="quiet" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button className="button primary" disabled={saving} onClick={() => void save()}>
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

/** What carrying a film back would write, for the person to choose its files and its cover before anything is written. */
function CarryBack({ film, status, disabled, onCancel, onCarry }: {
  film: LibraryProject;
  status: TemplateStatus;
  disabled: boolean;
  onCancel(): void;
  onCarry(files: string[], cover: boolean): Promise<void>;
}) {
  const { t } = usePreferences();
  const [files, setFiles] = useState<string[]>(status.files);
  const [cover, setCover] = useState(!status.template.cover);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const nothing = !status.lessons && !status.chapters && !files.length && !cover;
  async function carry() {
    setWorking(true);
    setProblem('');
    try {
      await onCarry(files, cover);
    } catch (e) {
      setProblem(reason(e));
      setWorking(false);
    }
  }
  return (
    <section className="template-carry" aria-label={t('Carry back to the template')}>
      <h3>{t('Carry “{0}” back to the template', { 0: film.name })}</h3>
      <p className="note">{t('The example above plays this film now: it is what the template starts each new film from once its files are carried back.')}</p>
      <ul>
        {status.lessons > 0 && <li>{t('{0} new lessons', { 0: status.lessons })}</li>}
        {status.chapters && <li>{t('Its handbook’s chapters')}</li>}
      </ul>
      {status.files.length > 0 && (
        <fieldset>
          <legend>{t('Files that changed')}</legend>
          {status.files.map((file) => (
            <label key={file} className="check">
              <input type="checkbox" checked={files.includes(file)} onChange={(event) => setFiles(event.target.checked ? [...files, file] : files.filter((f) => f !== file))} />
              <span className="mono">{file}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="check">
        <input type="checkbox" checked={cover} onChange={(event) => setCover(event.target.checked)} />
        <span>{t("Use the film's cover as the template's")}</span>
      </label>
      {!status.lessons && !status.chapters && !status.files.length && <p className="note">{t('Its lessons, handbook and files are the same as the template’s.')}</p>}
      {problem && (
        <p className="error" role="alert">
          <SystemMessage text={problem} error />
        </p>
      )}
      <div className="template-text-actions">
        <button className="quiet" disabled={working} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button className="button primary" disabled={disabled || working || nothing} onClick={() => void carry()}>
          {t('Carry back')}
        </button>
      </div>
    </section>
  );
}

/** A new lesson becoming a rule: the rule, and the chapter it goes to. */
function Promote({ lesson, chapters, onCancel, onPromote }: { lesson: HandbookLesson; chapters: string[]; onCancel(): void; onPromote(rule: string, to: string): Promise<void> }) {
  const { t } = usePreferences();
  const [rule, setRule] = useState(lesson.suggested ?? lesson.heading.replace(/^\d{4}-\d{2}-\d{2}\s*[—-]\s*/, ''));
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
    <div className="template-promote">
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
      <div className="template-text-actions">
        <button className="quiet" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button className="button primary" disabled={saving || !rule.trim()} onClick={() => void promote()}>
          {t('Promote to a rule')}
        </button>
      </div>
    </div>
  );
}

/** The lines of `before` and `after`, each kept, removed or added: the longest run they share, line by line. */
function lineDiff(before: string, after: string): { kind: 'same' | 'removed' | 'added'; line: string }[] {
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

/** A chapter changed since the template's last version. */
const changedChapter = (chapter: HandbookChapter) => chapter.previous !== undefined && chapter.previous !== chapter.text;

/**
 * The handbook: its chapters on the left, a dot on each changed since the template's last version, and the one chosen on
 * the right, written in place, or its changes line by line; under Lessons, each lesson to promote or dismiss.
 */
function Handbook({ texts, inLibrary, disabled, onWrite, onDecide }: {
  texts: TemplateTexts;
  /** It is one of My templates, whose handbook the person writes. */
  inLibrary: boolean;
  disabled: boolean;
  onWrite(heading: string, text: string): Promise<void>;
  onDecide(lesson: string, decision: { dismiss: true } | { rule: string; to: string }): Promise<void>;
}) {
  const { t } = usePreferences();
  const [chosen, setChosen] = useState(texts.chapters[0]?.heading ?? LESSONS);
  const [editing, setEditing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const fresh = texts.lessons.filter((lesson) => lesson.status === 'new').length;
  const chapter = texts.chapters.find((each) => each.heading === chosen);
  const label = (heading: string) => (CHAPTERS[heading] ? t(CHAPTERS[heading]) : heading);
  const ruleChapters = texts.chapters.map((each) => each.heading);
  const choose = (heading: string) => {
    setChosen(heading);
    setEditing(false);
    setComparing(false);
    setPromoting(null);
  };
  const dismiss = async (lesson: string) => {
    setProblem('');
    try {
      await onDecide(lesson, { dismiss: true });
    } catch (e) {
      setProblem(reason(e));
    }
  };
  const dot = <span className="template-changed" role="img" aria-label={t('Changed since the last version')} data-tip={t('Changed since the last version')} />;
  const status = (lesson: HandbookLesson) =>
    lesson.status === 'promoted'
      ? t('Promoted to {0}', { 0: lesson.to ? label(lesson.to) : t('a rule') })
      : lesson.status === 'dismissed'
        ? t('Dismissed')
        : t('New');
  return (
    <div className="template-handbook">
      <nav className="template-chapters" aria-label={t('Chapters')}>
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
      </nav>
      <div className="template-chapter">
        {chapter ? (
          <>
            <div className="template-tab-head">
              <p className="note">
                {comparing
                  ? t("Its changes since the template's last version.")
                  : inLibrary
                    ? t('Every agent follows it. You, or an agent in a film, may change it.')
                    : t('Your changes go to your copy in My templates, made when a film first starts from this template.')}
              </p>
              <div className="template-chapter-tools">
                {changedChapter(chapter) && !editing && (
                  <button className="quiet" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>
                    {comparing ? t('Hide changes') : t('Show changes')}
                  </button>
                )}
                {inLibrary && !editing && (
                  <button className="quiet" disabled={disabled} onClick={() => (setEditing(true), setComparing(false))}>
                    <Pencil size={14} />
                    {t('Edit')}
                  </button>
                )}
              </div>
            </div>
            {comparing && chapter.previous !== undefined ? (
              <pre className="template-diff" aria-label={t('Changes')}>
                {lineDiff(chapter.previous, chapter.text).map((each, index) => (
                  <div key={index} className={each.kind}>
                    <span aria-hidden="true">{each.kind === 'added' ? '+' : each.kind === 'removed' ? '-' : ' '}</span>
                    {each.line || ' '}
                  </div>
                ))}
              </pre>
            ) : editing ? (
              <TextEditor
                key={chapter.heading}
                label={label(chapter.heading)}
                text={chapter.text}
                onSave={async (text) => {
                  await onWrite(chapter.heading, text);
                  setEditing(false);
                }}
                onCancel={() => setEditing(false)}
              />
            ) : chapter.text.replace(/<!--[\s\S]*?-->/g, '').trim() ? (
              <div className="template-markdown">
                <Markdown source={chapter.text} />
              </div>
            ) : (
              <p className="note">{t('Nothing written here yet.')}</p>
            )}
          </>
        ) : (
          <>
            <p className="note">{t('What your films learned, the newest first. New ones go to the agent at every turn until you promote one into a rule or dismiss it.')}</p>
            {problem && (
              <p className="error" role="alert">
                <SystemMessage text={problem} error />
              </p>
            )}
            {texts.lessons.length ? (
              <ol className="template-lessons">
                {[...texts.lessons].reverse().map((lesson) => (
                  <li key={lesson.heading} className={lesson.status === 'new' ? '' : 'decided'}>
                    <div className="template-lesson-head">
                      {lesson.changed && dot}
                      <strong>{lesson.heading}</strong>
                      <span className={`template-tag ${lesson.status}`}>{status(lesson)}</span>
                      {lesson.given && (
                        <span className="template-tag given">
                          <Check size={11} />
                          {t('Given to the agent')}
                        </span>
                      )}
                    </div>
                    {lesson.text.replace(SUGGESTED, '').trim() && (
                      <div className="template-markdown">
                        <Markdown source={lesson.text.replace(SUGGESTED, '').trim()} />
                      </div>
                    )}
                    {lesson.suggested && <p className="template-suggested">{t('Suggested rule: {0}', { 0: lesson.suggested })}</p>}
                    {inLibrary && lesson.status === 'new' && promoting !== lesson.heading && (
                      <div className="template-lesson-actions">
                        <button className="quiet" disabled={disabled} onClick={() => setPromoting(lesson.heading)}>
                          <ArrowRight size={14} />
                          {t('Promote to a rule')}
                        </button>
                        <button className="quiet" disabled={disabled} onClick={() => void dismiss(lesson.heading)}>
                          <X size={14} />
                          {t('Ignore')}
                        </button>
                      </div>
                    )}
                    {promoting === lesson.heading && (
                      <Promote
                        lesson={lesson}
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
              <p className="note">{t('No lessons yet. When a film is done, carry what it taught back to this template.')}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

type Tab = 'handbook' | 'films' | 'versions' | 'files';

export function TemplatePage({ template, films, disabled, notes, onBack, onUse, onOpenFilm, onShare, onUpdate, onChanged }: {
  template: TemplateEntry;
  /** The films in the library made from it, most recently opened first. */
  films: LibraryProject[];
  disabled: boolean;
  /** What the page says beside its use: what the template needs that is missing, what downloading it takes. */
  notes?: ReactNode;
  onBack(): void;
  /** A new film from it: one of My templates, or a built-in or catalog one used for the first time. */
  onUse(): void;
  onOpenFilm(path: string): void;
  onShare(): void;
  onUpdate(): void;
  /** It was written (its texts, its cover, a film carried back): what lists it is read again. */
  onChanged(): void;
}) {
  const { t, chinese } = usePreferences();
  const mine = template.place === 'mine';
  const own = template.origin.from === 'mine';
  const source: TemplateSource | null = mine ? { folder: template.folder } : template.place === 'builtin' ? { from: 'builtin', id: template.id } : null;
  const name = (chinese && template.name_zh) || template.name;
  const summary = (chinese && template.summary_zh) || template.summary;
  const [texts, setTexts] = useState<TemplateTexts | null>(null);
  const [example, setExample] = useState<TemplateExample | null>(null);
  const [exampleProblem, setExampleProblem] = useState('');
  /** The film the example plays in place of the template's own, while one is being carried back. */
  const [shownFilm, setShownFilm] = useState<string | undefined>(undefined);
  const [carrying, setCarrying] = useState<{ film: LibraryProject; status: TemplateStatus } | null>(null);
  const [tab, setTab] = useState<Tab>('handbook');
  const [at, setAt] = useState(0);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const read = () => (source ? window.studio.templateTexts(source).then(setTexts, (e) => setProblem(reason(e))) : Promise.resolve());
  useEffect(() => void read(), [template.place, template.folder, template.version]);
  useEffect(() => {
    if (!source) return;
    let current = true;
    setExample(null);
    setExampleProblem('');
    window.studio.templateExample(source, shownFilm).then(
      (built) => current && setExample(built),
      (e) => current && setExampleProblem(reason(e)),
    );
    return () => {
      current = false;
    };
  }, [template.place, template.folder, template.version, template.updated, shownFilm]);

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
      if (await window.studio.setTemplateCover(template.folder, from)) onChanged();
    });
  const writeChapter = async (heading: string, text: string) => {
    setTexts(await window.studio.writeHandbookChapter(template.folder, heading, text));
    onChanged();
  };
  const decide = async (lesson: string, decision: { dismiss: true } | { rule: string; to: string }) => {
    setTexts(await window.studio.decideLesson(template.folder, lesson, decision));
    onChanged();
  };
  const startCarry = (film: LibraryProject) =>
    act(async () => {
      const status = await window.studio.filmChanges(film.path);
      if (!status) throw new Error(t('That film was not made from this template.'));
      setCarrying({ film, status });
      setShownFilm(film.path);
    });
  const endCarry = () => {
    setCarrying(null);
    setShownFilm(undefined);
  };

  const tabs: { id: Tab; label: string; count?: number }[] = source
    ? [
        { id: 'handbook', label: t('Handbook'), count: texts?.lessons.filter((lesson) => lesson.status === 'new').length },
        ...(mine
          ? [
              { id: 'films' as const, label: t('Films'), count: films.length },
              { id: 'versions' as const, label: t('Versions'), count: template.history.length },
            ]
          : []),
        { id: 'files', label: t('Files'), count: texts?.files.length },
      ]
    : [];
  const date = (ms: number) => new Date(ms).toLocaleDateString(chinese ? 'zh-CN' : 'en', { month: 'short', day: 'numeric', year: 'numeric' });
  const seconds = template.seconds;
  const eyebrow = mine
    ? t(own ? 'Your own template' : template.origin.from === 'builtin' ? 'A copy of a built-in template' : 'From openmotion.studio')
    : t(template.place === 'builtin' ? 'Built into the Studio' : 'On openmotion.studio');

  return (
    <div className="template-page">
      <button className="quiet template-back" onClick={onBack}>
        <ArrowLeft size={14} />
        {t('Templates')}
      </button>
      <header className="template-hero">
        <div className="template-hero-picture">
          {source ? (
            <ExampleStage example={example} problem={exampleProblem} cover={template.coverImage} onTime={setAt} />
          ) : (
            <div className="stage template-stage">
              <div className="template-picture">{template.poster && <img src={template.poster} alt="" />}</div>
              <p className="note template-poster-note">{t('Download it into My templates to play its example.')}</p>
            </div>
          )}
          {example?.film && (
            <p className="note">
              {shownFilm
                ? t('Playing the film “{0}”.', { 0: example.film })
                : t('The example is the film “{0}”: this template leaves {1} to each film.', { 0: example.film, 1: folders(example.unmet) })}
            </p>
          )}
          {!example?.film && example && example.unmet.length > 0 && (
            <p className="note">{t('This template leaves {0} to each film: its example plays without them.', { 0: folders(example.unmet) })}</p>
          )}
        </div>
        <div className="template-hero-text">
          <span className="eyebrow">{eyebrow}</span>
          <h1>{name}</h1>
          {summary && <p>{summary}</p>}
          <dl className="template-facts">
            <div>
              <dt>{t('Version')}</dt>
              <dd>{template.version}</dd>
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
                <dd>{template.lessons ?? 0}</dd>
              </div>
            )}
          </dl>
          {notes}
          {template.newer && (
            <p className="template-newer">
              {t('Version {0} is out.', { 0: template.newer })}
              <button className="quiet" disabled={disabled} onClick={onUpdate}>
                {t('Update')}
              </button>
            </p>
          )}
          <div className="template-page-actions">
            <button className="button primary" disabled={disabled || template.tooNew} onClick={onUse}>
              {t(mine ? 'New film' : 'Use this template')}
              <ArrowRight size={16} />
            </button>
            {mine && (
              <button className="quiet" disabled={disabled || !template.coverImage} onClick={onShare}>
                {t('Share…')}
              </button>
            )}
          </div>
          {mine && (
            <div className="template-cover-actions">
              {!template.coverImage && <p className="note">{t('No cover yet: a template carries one.')}</p>}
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
          <div className="segmented template-tabs" role="tablist" aria-label={t('About the template')}>
            {tabs.map((each) => (
              <button key={each.id} role="tab" aria-selected={tab === each.id} aria-pressed={tab === each.id} onClick={() => setTab(each.id)}>
                {each.label}
                {each.count ? <span className="count">{each.count}</span> : null}
              </button>
            ))}
          </div>
          <section className="template-tab" role="tabpanel">
            {tab === 'handbook' && texts && (
              <Handbook key={`${template.place}-${template.folder}`} texts={texts} inLibrary={mine} disabled={disabled} onWrite={writeChapter} onDecide={decide} />
            )}
            {tab === 'films' && (
              <>
                {carrying && <CarryBack film={carrying.film} status={carrying.status} disabled={disabled} onCancel={endCarry} onCarry={async (files, cover) => {
                  await window.studio.carryFilmBack(carrying.film.path, files, cover);
                  endCarry();
                  await read();
                  onChanged();
                }} />}
                {films.length ? (
                  <ul className="template-films">
                    {films.map((film) => (
                      <li key={film.path} className={shownFilm === film.path ? 'shown' : undefined}>
                        <div className="template-film-cover">{film.cover ? <img src={film.cover} alt="" /> : null}</div>
                        <div className="template-film-text">
                          <strong>{film.name}</strong>
                          <span className="note">
                            {film.origin?.version ? `${t('From version {0}', { 0: film.origin.version })} · ` : ''}
                            {t('Last opened {0}', { 0: date(film.lastOpened) })}
                          </span>
                        </div>
                        <div className="template-film-actions">
                          <button className="quiet" disabled={disabled || busy || !!carrying} onClick={() => void startCarry(film)}>
                            {t('Carry back…')}
                          </button>
                          <button className="quiet" disabled={disabled || busy || !film.cover} onClick={() => void setCover({ film: film.path })}>
                            {t('Use its cover')}
                          </button>
                          <button className="quiet" disabled={disabled} onClick={() => onOpenFilm(film.path)}>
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
              <ol className="template-history">
                {[...template.history].reverse().map((entry, index) => (
                  <li key={index}>
                    <span className="mono">{`v${entry.version}`}</span>
                    <span className="note">{entry.date}</span>
                    <span>
                      {entry.note}
                      {entry.project ? <span className="note"> · {entry.project}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {tab === 'files' && (
              <>
                <p className="note">{t('What it gives each new film.')}</p>
                <ul className="template-files">
                  {(texts?.files ?? []).map((file) => (
                    <li key={file.path}>
                      <span className="mono">{file.path}</span>
                      <span className="note">{size(file.bytes)}</span>
                    </li>
                  ))}
                </ul>
                {template.leave.length > 0 && (
                  <>
                    <h3>{t('Left to each film')}</h3>
                    <p className="note">{t('Each film brings its own: {0}', { 0: template.leave.join(', ') })}</p>
                  </>
                )}
                {template.needs.length > 0 && (
                  <>
                    <h3>{t('Needs')}</h3>
                    <p className="note">{template.needs.join(', ')}</p>
                  </>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

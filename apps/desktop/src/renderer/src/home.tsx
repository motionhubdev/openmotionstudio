// Home: the person's projects (covers, search, sort, the actions on each), the bundled templates with a preview
// before a copy is made, the tasks still running in the background, and a first-run walk through appearance, the
// workspace and an assistant. A project's name and a template's film are content: they are never translated.

import { type CSSProperties, type FormEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleHelp,
  Clapperboard,
  FileInput,
  Folder,
  FolderOpen,
  Home as HomeIcon,
  Languages,
  LayoutGrid,
  List,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Search,
  Cpu,
  Mic,
  SlidersHorizontal,
  TerminalSquare,
  Sun,
  Volume2,
  VolumeX,
  Plug,
  Puzzle,
  Layers,
} from 'lucide-react';
import { MAX_BRIEF } from '../../shared/api';
import type { AgentKind, Agents, LibraryProject, Project, ProjectTask, Providers, TemplateEntry, WorkspaceSettings } from '../../shared/api';
import { Logo, Wordmark } from './logo';
import { ServiceMark } from './provider-logo';
import { InstalledVersion } from './updates';
import { HelpPage } from './help';
import { SETTINGS_SECTIONS, Settings, type SettingsSection, type SettingsTarget, sectionOf } from './settings';
import { Select } from './select';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import { timecode } from './preview';
import { TemplatePage } from './template-page';

type Page = 'home' | 'projects' | 'templates' | 'help';
/** Each section's icon in Home's sidebar. */
const SECTION_ICONS = { general: SlidersHorizontal, models: Cpu, agents: TerminalSquare, voices: Mic, mcp: Plug, plugins: Puzzle } as const;

/**
 * Each built-in template's film as the Studio's own export drew it (scripts/render-templates.mjs, run by `pnpm
 * templates`); a test keeps them in step with the templates' sources. Its poster frame is its cover, in its folder.
 */
const RENDERED = import.meta.glob('./templates/*.mp4', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const rendered = (id: string): string | undefined => RENDERED[`./templates/${id}.mp4`];

/** The moment a template's poster is taken, where its card's video rests (render-templates.mjs takes the same). */
const POSTER_AT = 1.5;

/** Whether the person asked the system for less motion: nothing then plays by itself. */
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Starts a template's video. It is local and the window lets a video start with its sound (Electron's default autoplay
 * policy), so playing fails only when a pause or a seek interrupts it, which is the person's own doing and needs no word.
 */
const play = (video: HTMLVideoElement | null) => void video?.play().catch(() => undefined);

/** A template's film and poster: bundled for a built-in one, on openmotion.studio for one in its catalog. */
const previewOf = (template: TemplateEntry) => (template.place === 'catalog' ? template.preview : template.place === 'builtin' ? rendered(template.id) : undefined);
const posterOf = (template: TemplateEntry) => (template.place === 'catalog' ? template.poster : template.coverImage);

/** A template's name and summary in the interface's language: content of the template, never sent through t(). */
const described = (template: TemplateEntry, chinese: boolean) => ({
  name: (chinese && template.name_zh) || template.name,
  summary: (chinese && template.summary_zh) || template.summary,
});

/** A template's film on the stage, as the editor plays a film: on ink, with play, its sound (on at first), a seek and the time. */
function TemplatePlayer({ example }: { example: TemplateEntry }) {
  const { t } = usePreferences();
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(example.seconds ?? 0);
  useEffect(() => {
    if (!reducedMotion()) play(video.current);
  }, []);
  // The time follows each frame while it plays; the element itself reports it only a few times a second.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      setTime(video.current?.currentTime ?? 0);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  return (
    <div className="stage template-stage" role="group" aria-label={t('Template preview')}>
      <div className="template-picture">
        <video
          ref={video}
          src={previewOf(example)}
          poster={posterOf(example)}
          muted={muted}
          loop
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
          onSeeked={(event) => setTime(event.currentTarget.currentTime)}
        />
      </div>
      <div className="stage-bar">
        <button
          type="button"
          className="play"
          aria-label={t(playing ? 'Pause' : 'Play')}
          onClick={() => (video.current?.paused ? play(video.current) : video.current?.pause())}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-pressed={muted}
          aria-label={t(muted ? 'Sound off' : 'Sound on')}
          data-tip={t(muted ? 'Turn the sound on' : 'Turn the sound off')}
          onClick={() => setMuted(!muted)}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <input
          type="range"
          className="stage-seek"
          aria-label={t('Seek the film')}
          min={0}
          max={duration}
          step={0.01}
          value={time}
          style={{ '--progress': `${(time / duration) * 100}%` } as CSSProperties}
          onChange={(event) => {
            const element = video.current;
            if (!element) return;
            element.pause();
            element.currentTime = Number(event.target.value);
            setTime(element.currentTime);
          }}
        />
        <span className="timecode mono">
          {timecode(time)} <span>/ {timecode(duration)}</span>
        </span>
      </div>
    </div>
  );
}

/** A template's card: its film's poster frame, played from its start while the pointer or focus is on it. */
function TemplateCard({ example, onOpen }: { example: TemplateEntry; onOpen(): void }) {
  const { t, chinese } = usePreferences();
  const { name, summary } = described(example, chinese);
  const video = useRef<HTMLVideoElement>(null);
  const start = () => {
    if (!video.current || reducedMotion()) return;
    video.current.currentTime = 0;
    play(video.current);
  };
  const stop = () => {
    if (!video.current) return;
    video.current.pause();
    video.current.currentTime = POSTER_AT;
  };
  return (
    <button
      className="home-template"
      onClick={onOpen}
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={start}
      onBlur={stop}
    >
      <div className="template-art">
        <video
          ref={video}
          src={previewOf(example)}
          poster={posterOf(example)}
          muted
          loop
          playsInline
          preload="metadata"
          aria-hidden="true"
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = POSTER_AT;
          }}
        />
        <span className="template-play" aria-hidden="true">
          <Play size={14} fill="currentColor" />
        </span>
      </div>
      <strong>{name}</strong>
      <span className="note">{summary}</span>
      <small>
        <span className={`template-tag ${example.place}`}>{example.place === 'catalog' ? 'openmotion.studio' : t('Built in')}</span>
        {example.seconds ? t('{0} seconds', { 0: example.seconds }) : null}
      </small>
    </button>
  );
}

/** A page's search, at the right of its title: narrow until used; Escape clears it. */
function PageSearch({ field, label, value, onChange }: { field: RefObject<HTMLInputElement | null>; label: string; value: string; onChange(value: string): void }) {
  return (
    <label className={`page-search${value ? ' filled' : ''}`}>
      <Search size={15} />
      <input
        ref={field}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !value) return;
          event.preventDefault();
          onChange('');
        }}
      />
      {!value && <kbd aria-hidden="true">/</kbd>}
    </label>
  );
}

/** One of My templates as a card: its cover, its name and what it holds; it opens the template's page. */
function MineCard({ template, films, disabled, onOpen, onNewFilm }: { template: TemplateEntry; films: number; disabled: boolean; onOpen(): void; onNewFilm(): void }) {
  const { t, chinese } = usePreferences();
  const { name } = described(template, chinese);
  return (
    <article className="home-template mine-template">
      <button className="mine-open" onClick={onOpen}>
        <div className="template-art">
          {template.coverImage ? <img src={template.coverImage} alt="" decoding="async" /> : <span className="template-initials">{name.slice(0, 2).toUpperCase()}</span>}
          {template.newer ? <span className="template-tag newer">{t('Version {0} is out', { 0: template.newer })}</span> : null}
        </div>
        <strong>{name}</strong>
        <small>{t('Version {0} · films: {1} · lessons: {2}', { 0: template.version, 1: films, 2: template.lessons ?? 0 })}</small>
      </button>
      <button className="button primary mine-new" disabled={disabled || template.tooNew} onClick={onNewFilm}>
        {t('New film')}
        <ArrowRight size={15} />
      </button>
    </article>
  );
}

/** The first run: appearance, where films are saved, and how the person creates; templates are always a way out. */
function Onboarding({ workspace, agents, available, disabled, work, onSettings, onFinish }: {
  workspace: WorkspaceSettings | null;
  agents: Agents | null;
  available: boolean;
  disabled: boolean;
  work(action: () => Promise<unknown>): Promise<void>;
  onSettings(target: SettingsTarget): void;
  onFinish(destination: Page): Promise<void>;
}) {
  const { t, preferences, save } = usePreferences();
  const [step, setStep] = useState(0);
  const steps = ['Appearance', 'Project location', 'Creative assistant'];
  return (
    <section className="onboarding">
      <span className="eyebrow">
        {t('Welcome to')} <span className="verbatim">OpenMotionStudio</span>
      </span>
      <h1>
        {t('Make room for')} <em>{t('your first film.')}</em>
      </h1>
      <p className="note">{t('A few preferences, a place to save, and your creative assistant. You can also explore templates first.')}</p>
      <ol className="setup-steps">
        {steps.map((label, index) => (
          <li key={label} className={step === index ? 'selected' : ''}>
            <button onClick={() => setStep(index)}>
              <span>{index < step ? <Check size={13} /> : index + 1}</span>
              {t(label)}
            </button>
          </li>
        ))}
      </ol>
      <div className="setup-panel">
        {step === 0 && (
          <>
            <h2>{t('Make OpenMotionStudio yours')}</h2>
            <label className="preference-row">
              <span>{t('Language')}</span>
              <Select
                aria-label={t('Language')}
                value={preferences.language}
                disabled={disabled}
                onValueChange={(language) => void work(() => save({ language: language as typeof preferences.language }))}
                options={[
                  { value: 'system', label: t('Follow system') },
                  { value: 'zh-CN', label: '简体中文' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </label>
            <label className="preference-row">
              <span>{t('Theme')}</span>
              <Select
                aria-label={t('Theme')}
                value={preferences.theme}
                disabled={disabled}
                onValueChange={(theme) => void work(() => save({ theme: theme as typeof preferences.theme }))}
                options={[
                  { value: 'system', label: t('Follow system') },
                  { value: 'light', label: t('Light') },
                  { value: 'dark', label: t('Dark') },
                ]}
              />
            </label>
          </>
        )}
        {step === 1 && (
          <>
            <h2>{t('Where your films live')}</h2>
            <p className="workspace-path mono">{workspace?.path}</p>
            <p className="note">{t('New projects are saved here. Existing projects stay where they are.')}</p>
            <button className="button" disabled={disabled} onClick={() => void work(() => window.studio.chooseWorkspace())}>
              {t('Change folder')}
            </button>
          </>
        )}
        {step === 2 && (
          <>
            <h2>{t('Choose how you create')}</h2>
            <p className="note">
              {t('Connect a model service or an installed coding agent. Templates and existing projects work without one.')}
            </p>
            <div className="setup-options">
              <button className="button" onClick={() => onSettings({ models: true })}>
                {t('Model Providers')}
                <ArrowRight size={15} />
              </button>
              {agents?.harnesses.map((harness) => (
                <button key={harness.kind} className="button" onClick={() => onSettings({ agent: harness.kind })}>
                  {harness.name}
                  <span className="badge">{t(harness.state === 'ready' ? 'Ready' : 'Set up')}</span>
                </button>
              ))}
            </div>
            <p className="note">{t(available ? 'A creative assistant is configured.' : 'You can configure an assistant later.')}</p>
          </>
        )}
      </div>
      <div className="setup-actions">
        <button className="quiet" disabled={disabled} onClick={() => void work(() => onFinish('templates'))}>
          {t('Explore templates first')}
        </button>
        <span className="spacer" />
        {step > 0 && (
          <button className="button" onClick={() => setStep(step - 1)}>
            {t('Back')}
          </button>
        )}
        <button
          className="button primary"
          disabled={disabled}
          onClick={() =>
            void work(async () => {
              if (step === 1) await window.studio.validateWorkspace();
              if (step < steps.length - 1) setStep(step + 1);
              else await onFinish('home');
            })
          }
        >
          {t(step < steps.length - 1 ? 'Continue' : 'Start creating')}
          <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}

/**
 * A project's card: its cover, name and when it was last opened, and the actions that never touch its files. The
 * featured one, the project opened last, is drawn large with a way back into it.
 */
function ProjectCard({ project, from, task, featured = false, menuOpen, disabled, work, onOpen, onMenu }: {
  project: LibraryProject;
  /** The name of the template it was made from. */
  from?: string;
  task: ProjectTask | undefined;
  featured?: boolean;
  menuOpen: boolean;
  disabled: boolean;
  work(action: () => Promise<unknown>): Promise<void>;
  onOpen(): void;
  onMenu(open: boolean): void;
}) {
  const { t, chinese } = usePreferences();
  const opened = project.lastOpened
    ? t('Last opened {0}', {
        0: new Date(project.lastOpened).toLocaleString(chinese ? 'zh-CN' : 'en', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
      })
    : t('Previously opened');
  const locate = () => void work(() => window.studio.libraryAction(project.path, 'locate'));
  return (
    <article className={`home-project${featured ? ' featured' : ''}`}>
      <button className="project-open" disabled={disabled || project.missing} onClick={onOpen}>
        <div className="project-art">
          {project.cover ? <img src={project.cover} alt="" decoding="async" /> : <span>{project.name.slice(0, 2).toUpperCase()}</span>}
          {task && <TaskBadge task={task} />}
          {task?.status === 'running' && task.progress !== undefined && (
            <span className="task-progress" style={{ width: `${Math.round(task.progress * 100)}%` }} aria-hidden="true" />
          )}
        </div>
        <div className="project-caption">
          <strong>{project.name}</strong>
          <small>{project.missing ? t('Project folder not found') : opened}</small>
          {from && <small className="project-from">{t('From {0}', { 0: from })}</small>}
          {featured && !project.missing && (
            <span className="project-continue">
              {t('Continue editing')}
              <ArrowRight size={15} />
            </span>
          )}
        </div>
      </button>
      <div className="project-more">
        <button
          className="icon-button"
          aria-label={t('Project actions')}
          aria-expanded={menuOpen}
          onClick={(event) => {
            event.stopPropagation();
            onMenu(!menuOpen);
          }}
        >
          <MoreHorizontal size={18} />
        </button>
        {menuOpen && (
          <div className="home-menu" role="menu">
            {project.missing ? (
              <button role="menuitem" disabled={disabled} onClick={locate}>
                {t('Locate project folder')}
              </button>
            ) : (
              <>
                <button role="menuitem" disabled={disabled} onClick={() => void work(() => window.studio.openTask(project.path, true))}>
                  {t('Open in editor window')}
                </button>
                <button role="menuitem" disabled={disabled} onClick={() => void work(() => window.studio.libraryAction(project.path, 'show'))}>
                  {t('Show in folder')}
                </button>
              </>
            )}
            <button role="menuitem" disabled={disabled} onClick={() => void work(() => window.studio.libraryAction(project.path, 'remove'))}>
              {t('Remove from list')}
            </button>
            <small>{t('Files on disk are kept.')}</small>
          </div>
        )}
      </div>
      {project.missing && (
        <button className="quiet" disabled={disabled} onClick={locate}>
          {t('Locate project folder')}
        </button>
      )}
    </article>
  );
}

/**
 * Where a project's task stands, over its cover: a ring filling with its progress (turning while it has none) while
 * it runs, a dot when it needs the person.
 */
function TaskBadge({ task }: { task: ProjectTask }) {
  const { t } = usePreferences();
  const waiting = task.status === 'waiting';
  const progress = task.progress;
  return (
    <span className={`badge task-badge ${task.status}`}>
      {waiting ? (
        <span className="task-dot" aria-hidden="true" />
      ) : (
        <svg className={`task-ring${progress === undefined ? ' turning' : ''}`} viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6" pathLength="100" />
          <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${progress === undefined ? 30 : Math.round(progress * 100)} 100`} />
        </svg>
      )}
      {t(waiting ? 'Needs you' : 'Working')}
      {!waiting && progress !== undefined && <span className="mono">{Math.round(progress * 100)}%</span>}
    </span>
  );
}

/** Ways to begin a brief, each a start the person finishes in their own words. */
const STARTERS = ['A 15-second launch teaser for ', 'A 30-second explainer on how ', 'Kinetic type for the line “'];

/**
 * What the person wants to make, in their words: a new project named from it, opened, with the words as the first
 * message to the assistant picked at the foot (the first ready one unless another is). Without an assistant they wait
 * in the project's composer.
 */
/** One that can take a film from Home: a coding agent, or the built-in agent on one model service (`provider`). */
type Assistant = { id: string; agent: AgentKind; provider?: string; name: string; mark: ReactNode };

function Prompt({ field, available, assistants, inUse, disabled, onCreate, onImport, onSetUp }: {
  field: RefObject<HTMLTextAreaElement | null>;
  available: boolean;
  /** The assistants ready to take a film, each its name and its mark: picked from at the foot's left once any is. */
  assistants: Assistant[];
  /** The entry in use (a coding agent's kind or a provider's id), chosen until another is picked. */
  inUse: string | undefined;
  disabled: boolean;
  /** Creates the project, talking to `assistant`; the words stay in the field until it has. */
  onCreate(brief: string, assistant: Assistant | undefined): Promise<boolean>;
  /** A film the person already has: a project folder, or a film file an agent packed (.oms). */
  onImport(): void;
  onSetUp(): void;
}) {
  const { t } = usePreferences();
  const [brief, setBrief] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const chosenOne = assistants.find((assistant) => assistant.id === (picked ?? inUse)) ?? assistants[0];
  const chosen = chosenOne?.id;
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (brief.trim() && !disabled) void onCreate(brief.trim(), chosenOne).then((created) => created && setBrief(''));
  };
  return (
    <form className="home-prompt" onSubmit={submit}>
      <textarea
        ref={field}
        rows={3}
        maxLength={MAX_BRIEF}
        value={brief}
        data-update-draft={!!brief}
        aria-label={t('Describe the film you want to make')}
        placeholder={t('Describe the film you want to make…')}
        onChange={(event) => setBrief(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
        }}
      />
      <div className="home-prompt-foot">
        <div className="home-starters">
          {STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              className="chip"
              onClick={() => {
                const text = t(starter);
                setBrief(text);
                field.current?.focus();
                requestAnimationFrame(() => field.current?.setSelectionRange(text.length, text.length));
              }}
            >
              {t(starter).replace(/[\s“：:]+$/, '')}…
            </button>
          ))}
        </div>
        <button className="button primary" type="submit" disabled={disabled || !brief.trim()}>
          {t('Start creating')}
          <ArrowRight size={15} />
        </button>
      </div>
      <div className="note home-prompt-note">
        {available ? (
          <span className="home-assistants" aria-label={t('Connected assistants')}>
            {assistants.map((assistant) => (
              <button
                key={assistant.id}
                type="button"
                className={`home-assistant${assistant.id === chosen ? ' chosen' : ''}`}
                aria-label={assistant.name}
                aria-pressed={assistant.id === chosen}
                data-tip={assistant.name}
                onClick={() => setPicked(assistant.id)}
              >
                {assistant.mark}
              </button>
            ))}
          </span>
        ) : (
          <span>
            {t('No assistant is connected yet: your description will wait in the new project.')}{' '}
            <button type="button" className="quiet" onClick={onSetUp}>
              {t('Connect an assistant')}
            </button>
          </span>
        )}
        <button type="button" className="quiet home-import" disabled={disabled} onClick={onImport} data-tip={t('A project folder, or a film file (.oms)')}>
          <FileInput size={14} />
          {t('Import project')}
        </button>
      </div>
    </form>
  );
}

/** Whether a key press is someone typing, which a shortcut leaves alone. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function Home({ providers, workspace, tasks, busy, error, revision, settings, onAction, onDismissError, onSettingsShown, onSettingsLeft, onProviders }: {
  providers: Providers | null;
  workspace: WorkspaceSettings | null;
  tasks: ProjectTask[];
  /** Changes whenever Settings closes or changes elsewhere, so the library and agents are read again. */
  revision: number;
  busy: boolean;
  error: string | null;
  /** Runs an action that may open a project; whether it went. */
  onAction(action: () => Promise<Project | null>): Promise<boolean>;
  onDismissError(): void;
  /** Settings asked for from outside Home (Ctrl/⌘ ,): opened among Home's pages, then said to have been. */
  settings: SettingsTarget | null;
  onSettingsShown(): void;
  /** Settings was left for another of Home's pages: what it changed is read again. */
  onSettingsLeft(): void;
  onProviders(providers: Providers): void;
}) {
  const { t, chinese, preferences, ready, save } = usePreferences();
  /** The theme on screen, Follow system resolved, which the header's switch turns over. */
  const dark = preferences.theme === 'dark' || (preferences.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const [page, setPage] = useState<Page>('home');
  /** The section of Settings shown as Home's page, and what asked for it (a pane to open on), or null. */
  /** Settings among Home's pages: its section, what it opened on, and, opened from a page of its own, the way back to it. */
  type Setting = { section: SettingsSection; target: SettingsTarget; n: number; back: boolean; from?: Omit<Setting, 'n' | 'from'> };
  const [setting, setSetting] = useState<Setting | null>(null);
  /** Opens Settings from something the person was doing, with the way back to it. */
  function onSettings(target: SettingsTarget = {}) {
    setSetting((was) => ({ section: sectionOf(target), target, n: (was?.n ?? 0) + 1, back: true }));
    setPreview(null);
    setMenu(null);
  }
  useEffect(() => {
    if (!settings) return;
    onSettings(settings);
    onSettingsShown();
  }, [settings]);
  const [library, setLibrary] = useState<LibraryProject[] | null>(null);
  const [agents, setAgents] = useState<Agents | null>(null);
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
  const [query, setQuery] = useState('');
  /** The template library's search, over both tabs' names and summaries. */
  const [templateQuery, setTemplateQuery] = useState('');
  const [sort, setSort] = useState('opened');
  const [view, setView] = useState('grid');
  const [menu, setMenu] = useState<string | null>(null);
  const [preview, setPreview] = useState<TemplateEntry | null>(null);
  const [entries, setEntries] = useState<TemplateEntry[]>([]);
  const [catalog, setCatalog] = useState<{ entries: TemplateEntry[]; error?: string } | null>(null);
  const builtin = entries.filter((template) => template.place === 'builtin');
  const mine = entries.filter((template) => template.place === 'mine');
  const [showTasks, setShowTasks] = useState(false);
  /** The template library's tab: the person's templates, or those to discover; theirs first once they have some. */
  const [libraryTab, setLibraryTab] = useState<'mine' | 'discover' | null>(null);
  /** The folder of the one of My templates shown on its own page. */
  const [opened, setOpened] = useState<string | null>(null);
  /** Whether My projects groups its films by the template each came from. */
  const [grouped, setGrouped] = useState(false);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (page !== 'templates') return;
    window.studio.templateCatalog().then(
      (found) => {
        setCatalog(found);
        // What the catalog offers may be a newer version of one of My templates.
        window.studio.templates().then(setEntries, () => undefined);
      },
      (e) => setCatalog({ entries: [], error: reason(e) }),
    );
  }, [page]);
  const refresh = () => {
    window.studio.projectLibrary().then(setLibrary, (e) => setProblem(reason(e)));
    window.studio.agents().then(setAgents, (e) => setProblem(reason(e)));
    window.studio.templates().then(setEntries, (e) => setProblem(reason(e)));
  };
  useEffect(() => {
    refresh();
    const stop = window.studio.onSettingsChanged(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
    };
  }, [revision]);
  useEffect(() => window.studio.onViewVisibility((visible) => visible && refresh()), []);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);
  // Someone with projects already has nothing to be walked through.
  useEffect(() => {
    if (ready && library?.length && !preferences.onboardingComplete) {
      save({ onboardingComplete: true }).catch((e) => setProblem(reason(e)));
    }
  }, [ready, library, preferences.onboardingComplete]);
  // / goes to what the page is for: the search on My projects, the description on Home.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== '/' || typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector('.studio-settings, dialog[open], [role=dialog]')) return;
      const field = page === 'projects' || (page === 'templates' && !opened) ? search.current : page === 'home' && !preview ? prompt.current : null;
      if (!field) return;
      event.preventDefault();
      field.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [page, preview, opened]);

  const firstRun = ready && library !== null && !preferences.onboardingComplete && library.length === 0;
  const available = !!providers?.providers.some((p) => p.ready) || !!agents?.harnesses.some((a) => a.state === 'ready');
  // As the agent menu lists them: each coding agent of the person's that is ready, then each model service that is, the
  // built-in agent on it. The one in use is the first chosen.
  const assistants: Assistant[] = [
    ...(agents?.harnesses.filter((h) => h.state === 'ready').map((h) => ({ id: h.kind, agent: h.kind, name: h.name, mark: <ServiceMark mark={h.mark} name={h.name} /> })) ?? []),
    ...(providers?.providers.filter((p) => p.ready).map((p) => ({ id: p.id, agent: 'built-in' as const, provider: p.id, name: `${p.model} · ${p.name}`, mark: <ServiceMark mark={p.mark} name={p.name} /> })) ?? []),
  ];
  const inUse = agents?.current && agents.current !== 'built-in' ? agents.current : (providers?.active ?? undefined);
  const active = tasks
    .filter((task) => task.status === 'waiting' || task.status === 'running')
    .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting'));
  const disabled = pending || busy;

  async function work(action: () => Promise<unknown>) {
    setPending(true);
    setProblem('');
    try {
      await action();
      refresh();
    } catch (e) {
      setProblem(reason(e));
    } finally {
      setPending(false);
    }
  }
  async function finish(destination: Page) {
    await window.studio.validateWorkspace();
    await save({ onboardingComplete: true });
    setPage(destination);
  }
  function visit(next: Page) {
    if (setting) {
      setSetting(null);
      onSettingsLeft();
    }
    setPage(next);
    setPreview(null);
    setOpened(null);
    setQuery('');
    setMenu(null);
  }

  const recent = [...(library ?? [])].sort((a, b) => b.lastOpened - a.lastOpened);
  /** Which template a project came from, as one key: its folder in My templates, else its source. */
  const originKey = (project: LibraryProject) => (project.origin ? (project.origin.folder ?? `${project.origin.from}:${project.origin.id}`) : '');
  /** The name of the template a project came from, as the templates page lists it. */
  const originName = (project: LibraryProject): string | undefined => {
    const origin = project.origin;
    if (!origin) return undefined;
    const template = (origin.folder && mine.find((m) => m.folder === origin.folder)) || builtin.find((b) => origin.from === 'builtin' && b.id === origin.id);
    return template ? described(template, chinese).name : origin.id;
  };
  /** What a group's heading opens: the page of one of My templates, or a built-in template's preview; none for no template. */
  const groupOpener = (key: string): (() => void) | null => {
    if (!key) return null;
    if (mine.some((m) => m.folder === key)) return () => openTemplate(key);
    const [from, id] = key.split(':');
    const template = from === 'builtin' ? builtin.find((b) => b.id === id) : catalog?.entries.find((c) => c.id === id);
    return template ? () => setPreview(template) : null;
  };
  const filmsFrom = (folder: string) => recent.filter((p) => p.origin?.folder === folder);
  const origins = [...new Map(recent.filter((p) => p.origin).map((p) => [originKey(p), originName(p)!])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const found = recent
    .filter((p) => p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'modified' ? b.modified - a.modified : 0));
  const card = (project: LibraryProject, featured = false) => (
    <ProjectCard
      key={project.path}
      project={project}
      from={originName(project)}
      featured={featured}
      task={active.find((task) => task.project.path === project.path)}
      menuOpen={menu === project.path}
      disabled={disabled}
      work={work}
      onOpen={() => void onAction(() => window.studio.openRecent(project.path))}
      onMenu={(open) => setMenu(open ? project.path : null)}
    />
  );

  function tasksSummary() {
    return (
      <section className="task-summary">
        <button onClick={() => setShowTasks(!showTasks)}>
          <span className={`state-dot ${active.some((task) => task.status === 'waiting') ? 'waiting' : 'ready'}`} />
          {t('{0} need attention · {1} running', {
            0: active.filter((task) => task.status === 'waiting').length,
            1: active.filter((task) => task.status === 'running').length,
          })}
          <span className="spacer" />
          {t(showTasks ? 'Fewer' : 'View tasks')}
        </button>
        {showTasks &&
          active.map((task) => (
            <button key={task.project.path} onClick={() => void work(() => window.studio.openTask(task.project.path))}>
              <strong>{task.project.name}</strong>
              <SystemMessage text={task.activity} />
              <ArrowRight size={15} />
            </button>
          ))}
      </section>
    );
  }

  async function importTemplate() {
    try {
      if (!(await window.studio.importTemplate())) return;
      refresh();
      // What was imported is the person's: show it.
      setLibraryTab('mine');
    } catch (e) {
      setProblem(reason(e));
    }
  }

  async function shareTemplate(folder: string) {
    try {
      await window.studio.shareTemplate(folder);
    } catch (e) {
      setProblem(reason(e));
    }
  }

  /** What a template needs that is missing, or that it asks for a newer Studio: said on its card and its preview. */
  function needsNote(template: TemplateEntry) {
    if (template.tooNew) return t('Needs OpenMotionStudio {0} or later', { 0: template.minStudio ?? '' });
    if (!template.missing.length) return null;
    const named = template.missing.map((need) => (need === 'voice' ? t('a voice service') : t('the MCP server “{0}”', { 0: need.slice(4) })));
    return t('Set up first: {0}', { 0: named.join(', ') });
  }

  /**
   * My templates: each a series, every film made from it an episode that starts from its files, method and lessons. On
   * Home only when there are some; on the templates page always, with what makes one when there are none.
   */
  function mineSection(always: boolean) {
    if (!mine.length && !always) return null;
    return (
      <section>
        {!always && (
          <div className="section-heading">
            <div>
              <h2>{t('My templates')}</h2>
              <p className="note">{t('Each is a series: every film made from it starts from its method and the lessons the last ones left.')}</p>
            </div>
          </div>
        )}
        {mine.length && templateQuery && !mine.some(matches) ? (
          <p className="home-empty">{t('No templates match your search.')}</p>
        ) : mine.length ? (
          <div className="home-templates">
            {mine.filter(matches).map((template) => (
              <MineCard
                key={template.folder}
                template={template}
                films={filmsFrom(template.folder).length}
                disabled={disabled}
                onOpen={() => openTemplate(template.folder)}
                onNewFilm={() => void onAction(() => window.studio.newFromTemplate({ folder: template.folder }))}
              />
            ))}
          </div>
        ) : (
          <p className="note template-none">{t('None yet. Start a film from a template under Discover; when it is done, carry what it taught back, and the template becomes yours here.')}</p>
        )}
      </section>
    );
  }

  function openTemplate(folder: string) {
    if (page !== 'templates') visit('templates');
    setOpened(folder);
  }

  /** The template library: the person's templates and those to discover, one at a time, switched like the theme is. */
  /** Whether a template is one the library's search names. */
  function matches(template: TemplateEntry) {
    const { name, summary } = described(template, chinese);
    const words = templateQuery.trim().toLocaleLowerCase();
    return !words || `${name} ${summary} ${template.name}`.toLocaleLowerCase().includes(words);
  }

  /** My projects' tools, at the right of its title: the search, grouping, the order and the view. */
  function projectTools() {
    return (
      <>
        <PageSearch field={search} label={t('Search projects')} value={query} onChange={setQuery} />
        {origins.length > 0 && (
          <button className="tool-toggle" aria-pressed={grouped} onClick={() => setGrouped(!grouped)}>
            <Layers size={15} />
            {t('Group by template')}
          </button>
        )}
        <Select
          aria-label={t('Sort projects')}
          value={sort}
          onValueChange={setSort}
          options={[
            { value: 'opened', label: t('Recently opened') },
            { value: 'modified', label: t('Recently modified') },
            { value: 'name', label: t('Name') },
          ]}
        />
        <div className="segmented icons" role="group" aria-label={t('View')}>
          <button type="button" aria-label={t('Grid view')} data-tip={t('Grid view')} aria-pressed={view === 'grid'} onClick={() => setView('grid')}>
            <LayoutGrid size={16} />
          </button>
          <button type="button" aria-label={t('List view')} data-tip={t('List view')} aria-pressed={view === 'list'} onClick={() => setView('list')}>
            <List size={16} />
          </button>
        </div>
      </>
    );
  }

  /** The template library's tab: the one picked, else the person's own once they have any. */
  const libraryTabNow = libraryTab ?? (mine.length ? 'mine' : 'discover');

  /** The template library's tools, at the right of its title: the search, the two tabs and Import. */
  function libraryTools() {
    const tab = libraryTabNow;
    const tabs = [
      ['mine', 'My templates', mine.length],
      ['discover', 'Discover', builtin.length + (catalog?.entries.length ?? 0)],
    ] as const;
    return (
      <>
        <PageSearch field={search} label={t('Search templates')} value={templateQuery} onChange={setTemplateQuery} />
        <div className="segmented" role="tablist" aria-label={t('Templates')}>
          {tabs.map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setLibraryTab(id)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                setLibraryTab(id === 'mine' ? 'discover' : 'mine');
              }}
            >
              {t(label)}
              <span className="count">{count}</span>
            </button>
          ))}
        </div>
        <button className="icon-button" aria-label={t('Import a template…')} data-tip={t('Import a template…')} disabled={disabled} onClick={() => void importTemplate()}>
          <FileInput size={17} />
        </button>
      </>
    );
  }

  /** The template library's open tab, filtered by its search. */
  function libraryBody() {
    return libraryTabNow === 'mine' ? (
      <>
        <p className="note library-note">{t('Each is a series: every film made from it starts from its method and the lessons the last ones left.')}</p>
        {mineSection(true)}
      </>
    ) : (
      discover()
    );
  }

  /** Home's: the person's templates, then the built-in ones to start from. */
  function homeTemplates() {
    return (
      <>
        {mineSection(false)}
        <section>
          <div className="section-heading">
            <div>
              <h2>{t('Start from a template')}</h2>
              <p className="note">{t('Preview first. Create your own copy when you are ready.')}</p>
            </div>
            <button className="quiet" onClick={() => visit('templates')}>
              {t('All templates')} →
            </button>
          </div>
          <div className="home-templates">
            {builtin.map((example) => (
              <TemplateCard key={example.id} example={example} onOpen={() => setPreview(example)} />
            ))}
          </div>
        </section>
      </>
    );
  }

  /** The templates page's: everything there is to start from, built in or reviewed on openmotion.studio. */
  function discover() {
    const listed = [...builtin, ...(catalog?.entries ?? [])].filter(matches);
    return (
      <section>
        <p className="note library-note">{t('Templates to start from: built into the Studio, or reviewed on openmotion.studio. Using one creates a project; a downloaded one is kept in My templates.')}</p>
        <div className="home-templates">
          {listed.map((example) => (
            <TemplateCard key={`${example.place}:${example.id}`} example={example} onOpen={() => setPreview(example)} />
          ))}
        </div>
        {templateQuery && !listed.length && <p className="home-empty">{t('No templates match your search.')}</p>}
        {catalog === null ? (
          <p className="note">{t('Loading templates from openmotion.studio…')}</p>
        ) : (
          catalog.error && (
            <p className="note">
              <SystemMessage text={catalog.error} error={false} />
            </p>
          )
        )}
      </section>
    );
  }

  /** Starts a film from a template: one in the catalog is downloaded into My templates first. */
  function startFrom(template: TemplateEntry) {
    if (template.place === 'builtin') return onAction(() => window.studio.newFromTemplate({ from: 'builtin', id: template.id }));
    if (template.place === 'mine') return onAction(() => window.studio.newFromTemplate({ folder: template.folder }));
    return onAction(async () => {
      const installed = await window.studio.downloadTemplate(template.id);
      refresh();
      return window.studio.newFromTemplate({ folder: installed.folder });
    });
  }

  async function updateFrom(folder: string) {
    try {
      if (await window.studio.updateTemplateFrom(folder)) refresh();
    } catch (e) {
      setProblem(reason(e));
    }
  }

  function body() {
    if (page === 'help') return <HelpPage />;
    if (library === null || !ready) {
      // The page's shape while the library is read, so nothing jumps when it arrives.
      return (
        <div className="home-skeleton" role="status" aria-label={t('Loading…')}>
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-prompt" />
          <div className="home-projects grid recent">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton skeleton-card" />
            ))}
          </div>
        </div>
      );
    }
    const shown = page === 'templates' && opened ? mine.find((m) => m.folder === opened) : undefined;
    if (shown && !preview) {
      return (
        <TemplatePage
          template={shown}
          films={filmsFrom(shown.folder)}
          disabled={disabled}
          onBack={() => setOpened(null)}
          onNewFilm={() => void onAction(() => window.studio.newFromTemplate({ folder: shown.folder }))}
          onOpenFilm={(path) => void onAction(() => window.studio.openRecent(path))}
          onShare={() => void shareTemplate(shown.folder)}
          onUpdate={() => void updateFrom(shown.folder)}
          onChanged={refresh}
        />
      );
    }
    if (preview) {
      return (
        <section className="template-detail">
          <button className="quiet template-back" onClick={() => setPreview(null)}>
            <ArrowLeft size={14} />
            {t('Back')}
          </button>
          <TemplatePlayer key={preview.id} example={preview} />
          <div className="template-description">
            <h1>{described(preview, chinese).name}</h1>
            <p>{described(preview, chinese).summary}</p>
            <p className="note">
              {t('{0} seconds', { 0: preview.seconds ?? 0 })} · 16:9 · {t('No model required')}
            </p>
            {needsNote(preview) && <p className="note">{needsNote(preview)}</p>}
            <p className="note">{t('Using a template creates a separate project in your workspace.')}</p>
            {preview.place === 'catalog' && preview.bytes && <p className="note">{t('Downloads {0} MB from openmotion.studio.', { 0: (preview.bytes / 1024 / 1024).toFixed(1) })}</p>}
            <button className="button primary" disabled={disabled || preview.tooNew} onClick={() => void startFrom(preview)}>
              {t('Use this template')}
              <ArrowRight size={16} />
            </button>
          </div>
        </section>
      );
    }
    if (firstRun && page === 'home') {
      return (
        <Onboarding
          workspace={workspace}
          agents={agents}
          available={available}
          disabled={disabled}
          work={work}
          onSettings={onSettings}
          onFinish={finish}
        />
      );
    }
    if (page === 'home') {
      return (
        <>
          <section className="home-hero">
            <h1>
              {t('What do you want ')}<em>{t(library.length ? 'to make next?' : 'to make?')}</em>
            </h1>
            <Prompt
              field={prompt}
              available={available}
              assistants={assistants}
              disabled={disabled}
              inUse={inUse}
              // The built-in agent on another service makes that service the one in use first, as the agent menu does.
              onCreate={(brief, assistant) =>
                onAction(async () => {
                  if (assistant?.provider && assistant.provider !== providers?.active) onProviders(await window.studio.activateProvider(assistant.provider));
                  return window.studio.createProject(brief, assistant?.agent);
                })
              }
              onImport={() => void onAction(window.studio.openProject)}
              onSetUp={() => onSettings({ models: true })}
            />
          </section>
          {active.length > 0 && tasksSummary()}
          {library.length > 0 && (
            <section>
              <div className="section-heading">
                <h2>{t('Continue creating')}</h2>
                <button className="quiet" onClick={() => visit('projects')}>
                  {t('All projects')} →
                </button>
              </div>
              {card(recent[0]!, true)}
              {recent.length > 1 && <div className="home-projects grid recent">{recent.slice(1, 5).map((project) => card(project))}</div>}
            </section>
          )}
          {homeTemplates()}
        </>
      );
    }
    return (
      <>
        <div className="page-head">
          <h1 className="home-title">{t(page === 'projects' ? 'My projects' : 'Templates')}</h1>
          <div className="page-tools">{page === 'templates' ? libraryTools() : projectTools()}</div>
        </div>
        {page === 'templates' && libraryBody()}
        {page === 'projects' && (
          <>
            {library.length ? (
              grouped && origins.length ? (
                // A group a template, in the order its films were last opened; then the films from none.
                [...origins.sort((a, b) => found.findIndex((p) => originKey(p) === a[0]) - found.findIndex((p) => originKey(p) === b[0])), ['', t('Not from a template')] as const].map(([key, label]) => {
                  const films = found.filter((p) => originKey(p) === key);
                  if (!films.length) return null;
                  return (
                    <section key={key || 'none'} className="project-group">
                      <h2>
                        {groupOpener(key) ? (
                          <button className="group-open" onClick={groupOpener(key)!} data-tip={t('Open the template')}>
                            {label}
                            <ArrowRight size={15} />
                          </button>
                        ) : (
                          label
                        )}
                        <span className="count">{films.length}</span>
                      </h2>
                      <div className={`home-projects ${view}`}>{films.map((project) => card(project))}</div>
                    </section>
                  );
                })
              ) : (
                <div className={`home-projects ${view}`}>{found.map((project) => card(project))}</div>
              )
            ) : (
              <p className="home-empty">{t('Projects you create or open appear here.')}</p>
            )}
            {library.length > 0 && !found.length && <p className="home-empty">{t('No projects match your search.')}</p>}
          </>
        )}
      </>
    );
  }

  const pages = [
    ['home', 'Home', HomeIcon],
    ['projects', 'My projects', FolderOpen],
    ['templates', 'Templates', Clapperboard],
  ] as const;

  return (
    <main className="studio-home">
      <header className="home-header">
        <div className="home-brand">
          <Logo size={30} />
          <Wordmark />
          <InstalledVersion />
        </div>
        <span className="spacer" />
        {/* The language and the look, one click each; Follow system stays in Settings. */}
        <button
          className="button quiet home-language"
          aria-label={t('Switch the language to {0}', {0: chinese ? 'English' : '简体中文'})}
          data-tip={t('Switch the language to {0}', {0: chinese ? 'English' : '简体中文'})}
          disabled={!ready}
          onClick={() => void save({ language: chinese ? 'en' : 'zh-CN' }).catch((e) => console.error('Saving the language failed:', e))}
        >
          <Languages size={16} />
          {chinese ? '中文' : 'EN'}
        </button>
        <button
          className="icon-button"
          aria-label={dark ? t('Switch to the light theme') : t('Switch to the dark theme')}
          data-tip={dark ? t('Switch to the light theme') : t('Switch to the dark theme')}
          disabled={!ready}
          onClick={() => void save({ theme: dark ? 'light' : 'dark' }).catch((e) => console.error('Saving the theme failed:', e))}
        >
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </header>
      <aside className="home-nav">
        <nav aria-label={t('Main navigation')}>
          {pages.map(([id, label, Icon]) => (
            <button key={id} aria-current={!setting && page === id ? 'page' : undefined} onClick={() => visit(id)}>
              <Icon size={17} aria-hidden="true" />
              {t(label)}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        {/* Settings are Home's pages too, at the sidebar's foot, apart from the pages of work above. */}
        <nav aria-label={t('Settings')}>
          <span className="home-nav-label">{t('Settings')}</span>
          {SETTINGS_SECTIONS.map(([id, label]) => {
            const Icon = SECTION_ICONS[id];
            return (
              <button
                key={id}
                aria-current={setting?.section === id ? 'page' : undefined}
                aria-label={t(label)}
                onClick={() => {
                  // Another section of the Settings shown is the same page turned; from another page, Settings opens.
                  setSetting((was) => ({ section: id, target: {}, n: was ? was.n : Date.now(), back: was?.back ?? false }));
                  setPreview(null);
                  setMenu(null);
                }}
              >
                <Icon size={17} aria-hidden="true" />
                {t(label)}
              </button>
            );
          })}
        </nav>
        <div className="home-nav-foot">
          <button aria-current={!setting && page === 'help' ? 'page' : undefined} onClick={() => visit('help')}>
            <CircleHelp size={17} aria-hidden="true" />
            {t('Help')}
          </button>
        </div>
      </aside>
      <div className="home-content">
        <div className="home-content-inner">
          {(error || problem) && (
            <div className="callout" role="alert">
              <SystemMessage text={problem || error!} error />
              <button
                className="quiet"
                onClick={() => {
                  setProblem('');
                  refresh();
                }}
              >
                {t('Retry')}
              </button>
              <button type="button" className="quiet" onClick={() => { setProblem(''); onDismissError(); }}>
                {t('Close')}
              </button>
            </div>
          )}
          {/* Each page, and a template opened, comes in with a short rise; Settings is one of them. */}
          {setting && providers && (
            <div className="home-page" key={`settings:${setting.n}`}>
              <Settings
                key={setting.n}
                providers={providers}
                embedded={setting.section}
                back={setting.back}
                target={setting.target}
                // A link from Settings' own pages (Plugins' Set up or Settings): its way back is to that page and tab.
                onTarget={(target, returnTo) =>
                  setSetting((was) => ({
                    section: sectionOf(target),
                    target,
                    n: (was?.n ?? 0) + 1,
                    back: true,
                    from: was ? { section: sectionOf(returnTo), target: returnTo, back: was.back } : undefined,
                  }))
                }
                onChange={onProviders}
                onClose={() => {
                  if (setting.from) {
                    const from = setting.from;
                    setSetting((was) => ({ ...from, n: (was?.n ?? 0) + 1 }));
                    return;
                  }
                  setSetting(null);
                  onSettingsLeft();
                }}
              />
            </div>
          )}
          {/* The page beneath stays as it was (a setup step, a search), out of sight, for the way back. */}
          <div
            className="home-page"
            key={preview ? `template:${preview.id}` : page}
            style={setting && providers ? { display: 'none' } : undefined}
          >
            {body()}
          </div>
        </div>
      </div>
    </main>
  );
}

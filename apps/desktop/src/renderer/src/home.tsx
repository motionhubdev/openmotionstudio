// Home: the person's projects (covers, search, sort, the actions on each), the playbooks, each on a page that plays its
// example before a copy is made, the tasks still running in the background, and a first-run walk through appearance, the
// workspace and an assistant. A project's name and a playbook's film are content: they are never translated.

import { type FormEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  Clapperboard,
  FileInput,
  FilePlus2,
  Folder,
  FolderOpen,
  Home as HomeIcon,
  Languages,
  ExternalLink,
  Moon,
  MoreHorizontal,
  Play,
  Search,
  Sun,
  Layers,
  Paperclip,
  Plus,
  GraduationCap,
  Rocket,
  ChartColumn,
  X,
} from 'lucide-react';
import { BRIEF_FILES, MAX_ASSET_BYTES, MAX_BRIEF, projectTitle } from '../../shared/api';
import { AgentChip } from './assistant';
import { RetryNotice, useCatalogue } from './catalogue';
import { fromView } from './model-service';
import type { AgentKind, Agents, LibraryProject, Project, ProjectTask, Providers, PlaybookEntry, WorkspaceSettings } from '../../shared/api';
import { Logo, Wordmark } from './logo';
import { HelpPage } from './help';
import { settingsSections, Settings, type SettingsSection, type SettingsTarget, sectionOf } from './settings';
import { Select } from './select';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import { PlaybookPage, needLabel } from './playbook-page';

type Page = 'home' | 'projects' | 'playbooks' | 'help';
/** Each section's icon in Home's sidebar. */

/** A playbook's cover: in its folder for a built-in one or one in My playbooks, on openmotion.studio for one in its catalog. */
const posterOf = (playbook: PlaybookEntry) => (playbook.place === 'catalog' ? playbook.poster : playbook.coverImage);

/** A playbook's name and summary in the interface's language: content of the playbook, never sent through t(). */
const described = (playbook: PlaybookEntry, chinese: boolean) => ({
  name: (chinese && playbook.name_zh) || playbook.name,
  summary: (chinese && playbook.summary_zh) || playbook.summary,
});

/**
 * A playbook's cover, or its initials where it has none or the picture does not load (the catalog unreachable, or a
 * poster from an address the renderer may not load).
 */
function Cover({ src, initials }: { src?: string; initials: string }) {
  const [failed, setFailed] = useState<string>();
  return src && failed !== src ? <img src={src} alt="" decoding="async" onError={() => setFailed(src)} /> : <span className="playbook-initials">{initials}</span>;
}

/** A playbook's card: its cover, its name and summary, where it comes from. Its page plays its example. */
function PlaybookCard({ example, installed, onOpen }: { example: PlaybookEntry; installed: boolean; onOpen(): void }) {
  const { t, chinese } = usePreferences();
  const { name, summary } = described(example, chinese);
  const poster = posterOf(example);
  return (
    <button className="home-playbook" onClick={onOpen}>
      <div className="playbook-art">
        <Cover src={poster} initials={name.slice(0, 2)} />
        <span className="playbook-play" aria-hidden="true">
          <Play size={14} fill="currentColor" />
        </span>
      </div>
      <strong>{name}</strong>
      <span className="note">{summary}</span>
      <small>
        <span className={`playbook-tag ${example.place}`}>{example.place === 'catalog' ? 'openmotion.studio' : t('Built in')}</span>
        {installed && t('Installed')}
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

/** One of My playbooks as a card: its cover, its name and what it holds; it opens the playbook's page. */
function MineCard({ playbook, films, disabled, onOpen, onNewFilm }: { playbook: PlaybookEntry; films: number; disabled: boolean; onOpen(): void; onNewFilm(): void }) {
  const { t, chinese } = usePreferences();
  const { name } = described(playbook, chinese);
  return (
    <article className="home-playbook mine-playbook">
      <button className="mine-open" onClick={onOpen}>
        <div className="playbook-art">
          <Cover src={playbook.coverImage} initials={name.slice(0, 2).toUpperCase()} />
          {playbook.newer ? <span className="playbook-tag newer">{t('Version {0} is out', { 0: playbook.newer })}</span> : null}
        </div>
        <strong>{name}</strong>
        <small>{t('Version {0} · films: {1} · lessons: {2}', { 0: playbook.version, 1: films, 2: playbook.lessons ?? 0 })}</small>
      </button>
      <button className="button primary mine-new" disabled={disabled || playbook.tooNew} onClick={onNewFilm}>
        {t('New film')}
        <ArrowRight size={15} />
      </button>
    </article>
  );
}

/** The first run: appearance, where films are saved, and how the person creates; playbooks are always a way out. */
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
      <p className="note">{t('A few preferences, a place to save, and your creative assistant. You can also explore playbooks first.')}</p>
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
              {t('Connect a model service or an installed coding agent. Playbooks and existing projects work without one.')}
            </p>
            <div className="setup-options">
              <button className="button" onClick={() => onSettings({ models: true })}>
                {t('Add an API key')}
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
        <button className="quiet" disabled={disabled} onClick={() => void work(() => onFinish('playbooks'))}>
          {t('Explore playbooks first')}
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

/** A project's card: its cover, name and when it was last opened, and the actions that never touch its files. */
function ProjectCard({ project, task, menuOpen, disabled, work, onOpen, onMenu }: {
  project: LibraryProject;
  task: ProjectTask | undefined;
  menuOpen: boolean;
  disabled: boolean;
  work(action: () => Promise<unknown>): Promise<void>;
  onOpen(): void;
  onMenu(open: boolean): void;
}) {
  const { t, chinese } = usePreferences();
  const date = project.lastOpened ? new Date(project.lastOpened) : null;
  const stamp = date?.toLocaleString(chinese ? 'zh-CN' : 'en', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const label = stamp ? t('Last opened {0}', { 0: stamp }) : t('Previously opened');
  const opened = date && stamp ? (
    <time className="project-opened" dateTime={date.toISOString()} title={label} aria-label={label}>
      <span>{label}</span><span>{stamp}</span>
    </time>
  ) : label;
  const locate = () => void work(() => window.studio.libraryAction(project.path, 'locate'));
  // The menu opens where it fits in what the page shows: up when there is no room below, rightward at its left edge.
  const menu = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState('');
  useLayoutEffect(() => {
    if (!menuOpen || !menu.current) return setSide('');
    const box = menu.current.getBoundingClientRect();
    const button = menu.current.parentElement!.getBoundingClientRect();
    const view = menu.current.closest('.home-content')?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const up = view.bottom - button.bottom < box.height + 8 && button.top - view.top > view.bottom - button.bottom;
    const right = button.right - box.width < view.left + 8;
    setSide(`${up ? ' up' : ''}${right ? ' right' : ''}`);
  }, [menuOpen]);
  return (
    <article className="home-project">
      <button className="project-open" disabled={disabled || project.missing} onClick={onOpen}>
        <div className="project-art">
          {project.cover ? <img src={project.cover} alt="" decoding="async" /> : <span>{[...projectTitle(project)].slice(0, 2).join('').toUpperCase()}</span>}
          {task && <TaskBadge task={task} />}
          {task?.status === 'running' && task.progress !== undefined && (
            <span className="task-progress" style={{ width: `${Math.round(task.progress * 100)}%` }} aria-hidden="true" />
          )}
        </div>
        <div className="project-caption">
          <strong title={project.title ? project.name : undefined}>{projectTitle(project)}</strong>
          {/* An open project's caption says what its task is doing, a closed one's when it was last opened. */}
          <small className={task && task.status !== 'idle' ? 'project-activity' : undefined}>
            {project.missing ? t('Project folder not found') : task && task.status !== 'idle' ? <SystemMessage text={task.activity} /> : opened}
          </small>
        </div>
      </button>
      <div className="project-more">
        {!project.missing && (
          <button
            type="button"
            className="icon-button"
            aria-label={t('Open in editor window')}
            data-tip={t('Open in editor window')}
            disabled={disabled}
            onClick={() => void work(() => window.studio.openTask(project.path, true))}
          >
            <ExternalLink size={16} />
          </button>
        )}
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
          <div ref={menu} className={`home-menu${side}`} role="menu">
            {project.missing ? (
              <button role="menuitem" disabled={disabled} onClick={locate}>
                {t('Locate project folder')}
              </button>
            ) : (
              <button role="menuitem" disabled={disabled} onClick={() => void work(() => window.studio.libraryAction(project.path, 'show'))}>
                {t('Show in folder')}
              </button>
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

function OpenProjects({ tasks, disabled, onOpen, children }: {
  tasks: ProjectTask[];
  disabled: boolean;
  onOpen: (task: ProjectTask) => void;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const [expanded, setExpanded] = useState(true);
  // Activity updates reorder the tray. Keep sidebar targets still while work progresses.
  const ordered = [...tasks].sort((a, b) => projectTitle(a.project).localeCompare(projectTitle(b.project)) || a.project.path.localeCompare(b.project.path));
  const labels = { idle: t('Editing'), running: t('Working'), waiting: t('Needs you'), done: t('Completed'), failed: t('Failed'), stopped: t('Stopped') };
  return (
    <div className="open-projects">
      <div className="open-projects-head">
        {children}
        <button className="open-projects-toggle" aria-label={t('Open projects')} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </div>
      {expanded && <div className="open-projects-list">
        {ordered.map((task) => {
          const title = projectTitle(task.project);
          return (
            <button key={task.project.path} disabled={disabled} title={`${title}\n${task.project.path}`} onClick={() => onOpen(task)}>
              <span>{title}</span>
              <small className={task.status}>{labels[task.status]}</small>
            </button>
          );
        })}
      </div>}
    </div>
  );
}

/**
 * Where an open project stands, over its cover: a ring filling with its progress (turning while it has none) while
 * its task runs, a dot when it needs the person, a quiet dot while it is only open in an editor.
 */
function TaskBadge({ task }: { task: ProjectTask }) {
  const { t } = usePreferences();
  const waiting = task.status === 'waiting';
  const progress = task.progress;
  if (task.status !== 'running' && !waiting)
    return (
      <span className="badge task-badge open">
        <span className="task-dot" aria-hidden="true" />
        {t('Editing')}
      </span>
    );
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
/**
 * The prompt's starts: a kind of film, by its mark and name, that fills the field with a sentence to make one's own.
 * Each `[blank]` in it holds an example, so the sentence runs as it is: marked in the field and chosen in turn by Tab,
 * it is the person's to write over, and one left as it was goes as its words without the brackets. The length, frame
 * and language are the bar's, so no start names them.
 */
const STARTERS = [
  {
    icon: GraduationCap,
    name: 'Knowledge explainer',
    text: 'An explainer that makes [how black holes form] clear to [high-school students], in [three] steps, each with a simple diagram.',
  },
  {
    icon: Rocket,
    name: 'Product launch',
    text: 'A launch film for [Lumen, a reading app]: [it turns any long article into a ten-minute read], showing its [three] key features and ending on [Download it free today].',
  },
  {
    icon: ChartColumn,
    name: 'Financial analysis',
    text: 'A financial analysis of [SpaceX] for [2025]: revenue, profit and cash flow as animated charts, closing on [Starlink now drives its growth].',
  },
] as const;

/** A blank in a start's sentence: words in square brackets, on one line. */
const BLANK = /\[[^[\]\n]+\]/g;

/** Where each of `blanks` stands in `text`, in order: only a start's own blanks, never the person's own brackets. */
function blanksIn(text: string, blanks: readonly string[]): { from: number; to: number }[] {
  return [...text.matchAll(BLANK)].filter((m) => blanks.includes(m[0])).map((m) => ({ from: m.index, to: m.index + m[0].length }));
}

/**
 * What a brief may say besides the person's words, each left out unless picked: the film's length, its frame and the
 * language of its words. A picked one goes as a line after the words, in the language the Studio is in.
 */
const OPTIONS = {
  length: { label: 'Length', any: 'Any length', choices: ['15 seconds', '30 seconds', '1 minute', '2 minutes'] },
  frame: { label: 'Frame', any: 'Any frame', choices: ['16:9 landscape', '9:16 vertical', '1:1 square'] },
  // Each language by its own name, never translated.
  language: { label: 'Language', any: 'Any language', choices: ['中文', 'English', '日本語', '한국어', 'Español', 'Français', 'Deutsch'] },
} as const;
type Option = keyof typeof OPTIONS;
const NAMES = new Set<string>(OPTIONS.language.choices);
type BriefFile = { name: string } & ({ path: string } | { screenshot: File });

/**
 * What the person wants to make, in their words: a new project named from it, opened, with the words (and the files
 * and options that go with them) as the first message to the agent chosen at the foot, sent once the film is ready.
 * Without an agent they wait in the project's composer. An empty film skips the words.
 */
function Prompt({ field, available, agents, providers, disabled, onCreate, onEmpty, onImport, onSettings, onAgents, onProviders }: {
  field: RefObject<HTMLTextAreaElement | null>;
  /** Whether any agent can take a film. */
  available: boolean;
  agents: Agents | null;
  providers: Providers | null;
  disabled: boolean;
  /** Creates the project, talking to `agent`; the words and files stay in the field until it has. */
  onCreate(brief: string, agent: AgentKind | undefined, files: BriefFile[]): Promise<boolean>;
  /** A new film with its starter scene and nothing asked yet. */
  onEmpty(): void;
  /** A film the person already has: a project folder, or a film file an agent packed (.oms). */
  onImport(): void;
  onSettings(target?: SettingsTarget): void;
  onAgents(agents: Agents): void;
  onProviders(providers: Providers): void;
}) {
  const { t } = usePreferences();
  const [brief, setBrief] = useState('');
  const [files, setFiles] = useState<BriefFile[]>([]);
  const [options, setOptions] = useState<Record<Option, string>>({ length: '', frame: '', language: '' });
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState('');
  // The blanks of the start the field was filled from, until the field is emptied or sent.
  const [blanks, setBlanks] = useState<readonly string[]>([]);
  const open = blanksIn(brief, blanks);
  const backdrop = useRef<HTMLDivElement>(null);
  /** Selects the blank after the caret (before it, going back), round to the first (the last) at the end. */
  const toBlank = (back = false) => {
    const element = field.current;
    if (!element) return false;
    const at = back ? element.selectionStart : element.selectionEnd;
    const next = back ? ([...open].reverse().find((b) => b.to <= at) ?? open.at(-1)) : (open.find((b) => b.from >= at) ?? open[0]);
    if (!next) return false;
    element.focus();
    element.setSelectionRange(next.from, next.to);
    return true;
  };
  // The agent the film goes to: the one picked here, else the one in use where it can run, else the first that can.
  const [picked, setPicked] = useState<AgentKind | null>(null);
  const service = providers?.providers.find((p) => p.id === providers.active);
  const runs = (kind: AgentKind) => (kind === 'built-in' ? !!service?.ready : agents?.harnesses.find((h) => h.kind === kind)?.state === 'ready');
  const agent = picked ?? (agents && runs(agents.current) ? agents.current : service?.ready ? 'built-in' : agents?.harnesses.find((h) => h.state === 'ready')?.kind);
  /** A coding agent of the person's on this computer that is not ready yet: the nearest way to an assistant. */
  const found = agents?.harnesses.find((h) => h.state === 'signed-out' || h.state === 'old');
  // A problem stands until the person does something next here: writes, picks, or tries again.
  const fail = (e: unknown) => setProblem(reason(e));
  const add = (more: BriefFile[]) => {
    const all = [...files];
    for (const file of more) {
      if ('path' in file && all.some((item) => 'path' in item && item.path === file.path)) continue;
      if ('screenshot' in file && (file.screenshot.type !== 'image/png' || file.screenshot.size > MAX_ASSET_BYTES)) {
        setProblem(t('Paste a PNG screenshot up to 50 MB.'));
        return;
      }
      all.push(file);
    }
    setProblem(all.length > BRIEF_FILES ? t('A film starts with up to {0} files; add more in the project.', { 0: BRIEF_FILES }) : '');
    setFiles(all.slice(0, BRIEF_FILES));
  };
  const dropped = (list: FileList) => {
    add([...list].map((file) => {
      const [path] = window.studio.pathsOf([file]);
      return path ? { path, name: file.name } : { screenshot: file, name: file.name };
    }));
  };
  const message = () => {
    const said = (Object.keys(OPTIONS) as Option[])
      .filter((key) => options[key])
      .map((key) => t(`${OPTIONS[key].label}: {0}`, { 0: NAMES.has(options[key]) ? options[key] : t(options[key]) }));
    // A start's blank left as it was goes as its example's words.
    const words = open.reduceRight((text, b) => text.slice(0, b.from) + text.slice(b.from + 1, b.to - 1) + text.slice(b.to), brief).trim();
    return said.length ? `${words}\n\n${said.join(' · ')}` : words;
  };
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!brief.trim() || disabled) return;
    setProblem('');
    void onCreate(message(), agent, files).then((created) => {
      if (!created) return;
      setBrief('');
      setBlanks([]);
      setFiles([]);
    });
  };
  async function pickModel(id: string, model: string) {
    const chosen = providers?.providers.find((p) => p.id === id);
    if (!chosen) return;
    setProblem('');
    try {
      if (chosen.model !== model) onProviders(await window.studio.saveProvider({ ...fromView(chosen), model }));
      if (providers?.active !== id) onProviders(await window.studio.activateProvider(id));
      setPicked('built-in');
    } catch (e) {
      fail(e);
    }
  }
  return (
    <div className="home-composer">
      <form
        className={`home-prompt${dragging ? ' dragging' : ''}`}
        onSubmit={submit}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length) dropped(event.dataTransfer.files);
        }}
      >
        {files.length > 0 && (
          <div className="home-files" aria-label={t('Files for the film')}>
            {files.map((file, index) => (
              <span key={'path' in file ? file.path : index} className="home-file" title={'path' in file ? file.path : file.name}>
                <Paperclip size={12} aria-hidden="true" />
                <span>{file.name}</span>
                <button type="button" aria-label={t('Remove {0}', { 0: file.name })} onClick={() => setFiles((had) => had.filter((f) => f !== file))}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        {/* The field over a copy of its words in which only the open blanks show, so each reads as a space to fill. */}
        <div className="home-prompt-field">
        {open.length > 0 && (
          <div ref={backdrop} className="home-prompt-blanks" aria-hidden="true">
            {open.map((b, i) => [brief.slice(i ? open[i - 1]!.to : 0, b.from), <mark key={b.from}>{brief.slice(b.from, b.to)}</mark>])}
            {brief.slice(open.at(-1)!.to)}
          </div>
        )}
        <textarea
          ref={field}
          rows={3}
          maxLength={MAX_BRIEF}
          value={brief}
          data-update-draft={!!(brief || files.length)}
          aria-label={t('Describe the film you want to make')}
          placeholder={t('Describe the film you want to make…')}
          onChange={(event) => {
            setProblem('');
            setBrief(event.target.value);
            if (!event.target.value) setBlanks([]);
          }}
          onScroll={(event) => {
            if (backdrop.current) backdrop.current.scrollTop = event.currentTarget.scrollTop;
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.files;
            if (pasted.length) {
              event.preventDefault();
              dropped(pasted);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            // While blanks are open, Tab goes from one to the next instead of out of the field.
            if (event.key === 'Tab' && !event.nativeEvent.isComposing && toBlank(event.shiftKey)) event.preventDefault();
          }}
        />
        </div>
        {open.length > 0 && <p className="home-prompt-hint">{t('Each [ ] is an example to keep or write over: Tab goes to the next.')}</p>}
        <div className="home-prompt-bar">
          <button
            type="button"
            className="icon-button"
            aria-label={t('Add files')}
            data-tip={t('Reference videos, images, fonts and sounds')}
            disabled={disabled || files.length >= BRIEF_FILES}
            onClick={() => window.studio.chooseFiles().then(add, fail)}
          >
            <Plus size={16} />
          </button>
          {(Object.keys(OPTIONS) as Option[]).map((key) => (
            <Select
              key={key}
              className={`home-option${options[key] ? ' set' : ''}`}
              aria-label={t(OPTIONS[key].label)}
              value={options[key]}
              disabled={disabled}
              options={[{ value: '', label: t(OPTIONS[key].any) }, ...OPTIONS[key].choices.map((choice) => ({ value: choice, label: NAMES.has(choice) ? choice : t(choice) }))]}
              onValueChange={(value) => {
                setProblem('');
                setOptions((was) => ({ ...was, [key]: value }));
              }}
            />
          ))}
          <span className="home-prompt-gap" />
          {available ? (
            <AgentChip
              active={service}
              providers={providers?.providers ?? []}
              catalogue={providers?.catalogue ?? []}
              agents={agents && agent ? { ...agents, current: agent } : agents}
              disabled={disabled}
              openRequest={null}
              onPickModel={(id, model) => void pickModel(id, model)}
              onUseAgent={(kind) => {
                setProblem('');
                setPicked(kind);
              }}
              onRefreshAgents={() => window.studio.agents().then(onAgents, fail)}
              onAgentSettings={(kind, settings) => {
                setProblem('');
                return window.studio.saveAgentSettings(kind, settings).then(onAgents, fail);
              }}
              onSettings={(target) => onSettings(target ?? { models: true })}
            />
          ) : null}
          <button className="send-button" type="submit" aria-label={t('Start creating')} data-tip={t('Start creating')} disabled={disabled || !brief.trim()}>
            <ArrowUp size={16} />
          </button>
        </div>
        {/* No assistant yet: the ways to one, here, the words kept while it is set up. An agent of the person's
            found on this computer but not ready (signed out, too old) comes first. */}
        {!available && (
          <div className="home-setup" role="status">
            <span className="home-setup-copy">
              <strong>{t('Choose a creative assistant first')}</strong>
              {t('Your description will wait in the new project.')}
            </span>
            {found && (
              <button type="button" className="button primary" onClick={() => onSettings({ agent: found.kind })}>
                {t('Use {0}', { 0: found.name })}
              </button>
            )}
            <button type="button" className={found ? 'button' : 'button primary'} onClick={() => onSettings({ models: true })}>
              {t('Add an API key')}
            </button>
            {!found && agents?.harnesses[0] && (
              <button type="button" className="button" onClick={() => onSettings({ agent: agents.harnesses[0]!.kind })}>
                {t('Use a coding agent')}
              </button>
            )}
          </div>
        )}
      </form>
      {problem && <p className="note home-prompt-problem"><SystemMessage text={problem} error /></p>}
      <div className="home-prompt-after">
        <div className="home-starters">
          {STARTERS.map((starter) => (
            <button
              key={starter.name}
              type="button"
              className="chip"
              data-tip={t(starter.text)}
              onClick={() => {
                const text = t(starter.text);
                const own = [...text.matchAll(BLANK)].map((m) => m[0]);
                setProblem('');
                setBrief(text);
                setBlanks(own);
                // The first blank chosen, ready to be typed over.
                requestAnimationFrame(() => {
                  const first = blanksIn(text, own)[0];
                  field.current?.focus();
                  if (first) field.current?.setSelectionRange(first.from, first.to);
                });
              }}
            >
              <starter.icon size={14} aria-hidden="true" />
              {t(starter.name)}
            </button>
          ))}
        </div>
        <button type="button" className="quiet home-start-empty" disabled={disabled} onClick={onEmpty} data-tip={t('A film with a starter scene, to make with the agent in the project')}>
          <FilePlus2 size={14} />
          {t('Start with an empty film')}
        </button>
        <button type="button" className="quiet home-import" disabled={disabled} onClick={onImport} data-tip={t('A project folder, or a film file (.oms)')}>
          <FileInput size={14} />
          {t('Import project')}
        </button>
      </div>
    </div>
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
  type Setting = { section: SettingsSection; target: SettingsTarget; n: number; back: boolean };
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
  /** The playbook library's search, over both tabs' names and summaries. */
  const [playbookQuery, setPlaybookQuery] = useState('');
  const [sort, setSort] = useState('opened');
  const [menu, setMenu] = useState<string | null>(null);
  const [preview, setPreview] = useState<PlaybookEntry | null>(null);
  const [entries, setEntries] = useState<PlaybookEntry[] | null>(null);
  const playbooks = useCatalogue(window.studio.playbookCatalog, page === 'playbooks');
  const catalog = playbooks.data;
  const builtin = (entries ?? []).filter((playbook) => playbook.place === 'builtin');
  const mine = (entries ?? []).filter((playbook) => playbook.place === 'mine');
  const installed = new Map(mine.filter((m) => m.origin.from === 'catalog').map((m) => [m.origin.id, m.folder]));
  function openListing(entry: PlaybookEntry) {
    const folder = entry.place === 'catalog' && installed.get(entry.id);
    if (folder) openPlaybook(folder);
    else setPreview(entry);
  }
  /** The playbook library's tab: the person's playbooks, or those to discover; theirs first once they have some. */
  const [libraryTab, setLibraryTab] = useState<'mine' | 'discover' | null>(null);
  /** The folder of the one of My playbooks shown on its own page. */
  const [opened, setOpened] = useState<string | null>(null);
  /** Whether My projects groups its films by the playbook each came from. */
  const [grouped, setGrouped] = useState(true);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (page !== 'playbooks' || !catalog || catalog.refreshing) return;
    // What the catalog offers may be a newer version of one of My playbooks.
    let live = true;
    window.studio.playbooks().then((found) => live && setEntries(found), (e) => live && setProblem(reason(e)));
    return () => { live = false; };
  }, [page, catalog]);
  const refresh = () => {
    window.studio.projectLibrary().then(setLibrary, (e) => setProblem(reason(e)));
    window.studio.agents().then(setAgents, (e) => setProblem(reason(e)));
    window.studio.playbooks().then(setEntries, (e) => { setEntries((last) => last ?? []); setProblem(reason(e)); });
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
      const field = page === 'projects' || (page === 'playbooks' && !opened) ? search.current : page === 'home' && !preview ? prompt.current : null;
      if (!field) return;
      event.preventDefault();
      field.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [page, preview, opened]);

  const firstRun = ready && library !== null && !preferences.onboardingComplete && library.length === 0;
  const available = !!providers?.providers.some((p) => p.ready) || !!agents?.harnesses.some((a) => a.state === 'ready');
  /** The task of a project open in an editor: what it is doing, or only that it is open. */
  const taskOf = (path: string) => tasks.find((task) => task.project.path === path);
  /** How soon a project comes in Continue creating: one that needs the person, then one at work, then one open. */
  const urgency = (path: string) => {
    const status = taskOf(path)?.status;
    return status === 'waiting' ? 0 : status === 'running' ? 1 : status ? 2 : 3;
  };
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
  /** Which playbook a project came from, as one key: its folder in My playbooks, else its source. */
  const originKey = (project: LibraryProject) => (project.origin ? (project.origin.folder ?? `${project.origin.from}:${project.origin.id}`) : '');
  /** The name of the playbook a project came from, as the playbooks page lists it. */
  const originName = (project: LibraryProject): string | undefined => {
    const origin = project.origin;
    if (!origin) return undefined;
    const playbook = (origin.folder && mine.find((m) => m.folder === origin.folder)) || builtin.find((b) => origin.from === 'builtin' && b.id === origin.id);
    return playbook ? described(playbook, chinese).name : origin.id;
  };
  /** What a group's heading opens: the page of one of My playbooks, or a built-in playbook's preview; none for no playbook. */
  const groupOpener = (key: string): (() => void) | null => {
    if (!key) return null;
    if (mine.some((m) => m.folder === key)) return () => openPlaybook(key);
    const [from, id] = key.split(':');
    const playbook = from === 'builtin' ? builtin.find((b) => b.id === id) : catalog?.entries.find((c) => c.id === id);
    return playbook ? () => openListing(playbook) : null;
  };
  const filmsFrom = (folder: string) => recent.filter((p) => p.origin?.folder === folder);
  const origins = [...new Map(recent.filter((p) => p.origin).map((p) => [originKey(p), originName(p)!])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const found = recent
    .filter((p) => p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'modified' ? b.modified - a.modified : 0));
  const card = (project: LibraryProject) => (
    <ProjectCard
      key={project.path}
      project={project}
      task={taskOf(project.path)}
      menuOpen={menu === project.path}
      disabled={disabled}
      work={work}
      onOpen={() => void onAction(() => window.studio.openRecent(project.path))}
      onMenu={(open) => setMenu(open ? project.path : null)}
    />
  );

  async function importPlaybook() {
    try {
      if (!(await window.studio.importPlaybook())) return;
      refresh();
      // What was imported is the person's: show it.
      setLibraryTab('mine');
    } catch (e) {
      setProblem(reason(e));
    }
  }

  /** What a playbook needs that is missing, or that it asks for a newer Studio: said on its card and its preview. */
  function needsNote(playbook: PlaybookEntry) {
    if (playbook.tooNew) return t('Needs OpenMotionStudio {0} or later', { 0: playbook.minStudio ?? '' });
    if (!playbook.missing.length) return null;
    const named = playbook.missing.map((need) => needLabel(need, t));
    return t('Set up first: {0}', { 0: named.join(', ') });
  }

  /**
   * My playbooks: each a series, every film made from it an episode that starts from its files, method and lessons,
   * with what makes one when there are none.
   */
  function mineSection() {
    return (
      <section>
        {mine.length && playbookQuery && !mine.some(matches) ? (
          <p className="home-empty">{t('No playbooks match your search.')}</p>
        ) : mine.length ? (
          <div className="home-playbooks">
            {mine.filter(matches).map((playbook) => (
              <MineCard
                key={playbook.folder}
                playbook={playbook}
                films={filmsFrom(playbook.folder).length}
                disabled={disabled}
                onOpen={() => openPlaybook(playbook.folder)}
                onNewFilm={() => void onAction(() => window.studio.newFromPlaybook({ folder: playbook.folder }))}
              />
            ))}
          </div>
        ) : (
          <p className="note playbook-none">{t('None yet. Start a film from a playbook under Discover, and the playbook is kept here.')}</p>
        )}
      </section>
    );
  }

  function openPlaybook(folder: string) {
    if (page !== 'playbooks') visit('playbooks');
    setOpened(folder);
  }

  /** The playbook library: the person's playbooks and those to discover, one at a time, switched like the theme is. */
  /** Whether a playbook is one the library's search names. */
  function matches(playbook: PlaybookEntry) {
    const { name, summary } = described(playbook, chinese);
    const words = playbookQuery.trim().toLocaleLowerCase();
    return !words || `${name} ${summary} ${playbook.name} ${playbook.id}`.toLocaleLowerCase().includes(words);
  }

  /** My projects' tools, at the right of its title: search, sort and grouping. */
  function projectTools() {
    return (
      <>
        <PageSearch field={search} label={t('Search projects')} value={query} onChange={setQuery} />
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
        {origins.length > 0 && (
          <button className="tool-toggle" aria-pressed={grouped} onClick={() => setGrouped(!grouped)}>
            <Layers size={15} />
            {t('Group by playbook')}
          </button>
        )}
      </>
    );
  }

  /** The playbook library's tab: the one picked, else the person's own once they have any. */
  const libraryTabNow = libraryTab ?? (mine.length ? 'mine' : 'discover');

  /** The playbook library's tools, at the right of its title: the search, the two tabs and Import. */
  function libraryTools() {
    const tab = libraryTabNow;
    const tabs = [
      ['mine', 'My playbooks', mine.length],
      ['discover', 'Discover', builtin.length + (catalog?.entries.length ?? 0)],
    ] as const;
    return (
      <>
        <PageSearch field={search} label={t('Search playbooks')} value={playbookQuery} onChange={setPlaybookQuery} />
        <button className="button" aria-label={t('Import a playbook…')} disabled={disabled} onClick={() => void importPlaybook()}>
          <FileInput size={16} /> {t('Import')}
        </button>
        <div className="segmented" role="tablist" aria-label={t('Playbooks')}>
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
      </>
    );
  }

  /** The playbook library's open tab, filtered by its search. */
  function libraryBody() {
    return libraryTabNow === 'mine' ? mineSection() : discover();
  }

  /** The playbooks page's: everything there is to start from, built in or reviewed on openmotion.studio. */
  function discover() {
    const listed = [...builtin, ...(catalog?.entries ?? [])].filter(matches);
    return (
      <section>
        <RetryNotice busy={playbooks.busy} loading={t('Loading playbooks from openmotion.studio…')} error={playbooks.error} retry={() => void playbooks.load(true)} />
        <div className="home-playbooks">
          {listed.map((example) => (
            <PlaybookCard key={`${example.place}:${example.id}`} example={example} installed={example.place === 'catalog' && installed.has(example.id)} onOpen={() => openListing(example)} />
          ))}
        </div>
        {playbookQuery && !listed.length && !playbooks.busy && !playbooks.error && <p className="home-empty">{t('No playbooks match your search.')}</p>}
      </section>
    );
  }

  /** Starts a film from a playbook: one in the catalog is downloaded into My playbooks first. */
  function startFrom(playbook: PlaybookEntry) {
    if (playbook.place === 'builtin') return onAction(() => window.studio.newFromPlaybook({ from: 'builtin', id: playbook.id }));
    if (playbook.place === 'mine') return onAction(() => window.studio.newFromPlaybook({ folder: playbook.folder }));
    return onAction(async () => {
      const installed = await window.studio.downloadPlaybook(playbook.id);
      refresh();
      return window.studio.newFromPlaybook({ folder: installed.folder });
    });
  }

  async function updateFrom(folder: string) {
    try {
      if (await window.studio.updatePlaybookFrom(folder)) refresh();
    } catch (e) {
      setProblem(reason(e));
    }
  }

  function body() {
    if (page === 'help') return <HelpPage />;
    const loading = !ready || library === null;
    const shown = page === 'playbooks' && opened ? mine.find((m) => m.folder === opened) : undefined;
    const detail = preview ?? shown;
    if (detail) {
      const needs = needsNote(detail);
      return (
        <PlaybookPage
          key={`${detail.place}:${detail.folder}`}
          playbook={detail}
          films={detail.place === 'mine' ? filmsFrom(detail.folder) : []}
          disabled={disabled}
          notes={
            <>
              {needs && <p className="note">{needs}</p>}
              {detail.place !== 'mine' && <p className="note">{t('Using a playbook creates a separate project in your workspace, and keeps the playbook in My playbooks.')}</p>}
              {detail.place === 'catalog' && detail.bytes && <p className="note">{t('Downloads {0} MB from openmotion.studio.', { 0: (detail.bytes / 1024 / 1024).toFixed(1) })}</p>}
            </>
          }
          onBack={() => (preview ? setPreview(null) : setOpened(null))}
          onUse={() => void startFrom(detail)}
          onOpenFilm={(path) => void onAction(() => window.studio.openRecent(path))}
          onUpdate={() => void updateFrom(detail.folder)}
          onChanged={refresh}
        />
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
      // Home fills the screen: the hero takes what the latest films leave, above and below its composer.
      return (
        <div className="home-start" aria-busy={loading} aria-label={loading ? t('Loading…') : undefined} inert={loading}>
          <section className="home-hero">
            <h1>
              {t('What do you want ')}<em>{t(library?.length !== 0 ? 'to make next?' : 'to make?')}</em>
            </h1>
            <Prompt
              field={prompt}
              available={available || loading}
              agents={agents}
              providers={providers}
              disabled={disabled}
              onCreate={(brief, agent, files) => onAction(async () => {
                const inputs = await Promise.all(files.map(async (file) => 'path' in file ? file.path : new Uint8Array(await file.screenshot.arrayBuffer())));
                return window.studio.createProject(brief, agent, inputs);
              })}
              onEmpty={() => void onAction(() => window.studio.createProject())}
              onImport={() => void onAction(window.studio.openProject)}
              onSettings={onSettings}
              onAgents={setAgents}
              onProviders={onProviders}
            />
          </section>
          {/* With films, one row of the latest, as many as the width holds: Home fits in one screen. */}
          {library?.length !== 0 && (
            <section className="home-recent">
              <div className="section-heading">
                <h2>{t('Continue creating')}</h2>
                <button className="quiet" onClick={() => visit('projects')}>
                  {t('All projects')} →
                </button>
              </div>
              {/* Open projects first, each with its state, and every one open shown even past the row's four. */}
              <div className="home-projects recent">
                {loading ? <LoadingCards /> : [...recent]
                  .sort((a, b) => urgency(a.path) - urgency(b.path))
                  .slice(0, Math.max(4, recent.filter((p) => urgency(p.path) < 3).length))
                  .map((project) => card(project))}
              </div>
            </section>
          )}
        </div>
      );
    }
    return (
      <>
        <div className="page-head">
          <h1 className="home-title">{t(page === 'projects' ? 'My projects' : 'Playbooks')}</h1>
          <div className="page-tools">{page === 'playbooks' ? libraryTools() : projectTools()}</div>
        </div>
        {page === 'playbooks' && (entries === null ? (
          <div className="home-playbooks" role="status" aria-label={t('Loading…')}><LoadingCards playbooks /></div>
        ) : libraryBody())}
        {page === 'projects' && (
          <>
            {loading ? (
              <div className="home-projects grid" role="status" aria-label={t('Loading…')}><LoadingCards /></div>
            ) : library.length ? (
              grouped && origins.length ? (
                // A group a playbook, in the order its films were last opened; then the films from none.
                [...origins.sort((a, b) => found.findIndex((p) => originKey(p) === a[0]) - found.findIndex((p) => originKey(p) === b[0])), ['', t('Not from a playbook')] as const].map(([key, label]) => {
                  const films = found.filter((p) => originKey(p) === key);
                  if (!films.length) return null;
                  return (
                    <section key={key || 'none'} className="project-group">
                      <h2>
                        {groupOpener(key) ? (
                          <button className="group-open" onClick={groupOpener(key)!} data-tip={t('Open the playbook')}>
                            {label}
                            <ArrowRight size={15} />
                          </button>
                        ) : (
                          label
                        )}
                        <span className="count">{films.length}</span>
                      </h2>
                      <div className="home-projects grid">{films.map((project) => card(project))}</div>
                    </section>
                  );
                })
              ) : (
                <div className="home-projects grid">{found.map((project) => card(project))}</div>
              )
            ) : (
              <p className="home-empty">{t('Projects you create or open appear here.')}</p>
            )}
            {!!library?.length && !found.length && <p className="home-empty">{t('No projects match your search.')}</p>}
          </>
        )}
      </>
    );
  }

  const pages = [
    ['home', 'Home', HomeIcon],
    ['projects', 'My projects', FolderOpen],
    ['playbooks', 'Playbooks', Clapperboard],
  ] as const;

  return (
    <main className="studio-home">
      <header className="home-header">
        <div className="home-brand">
          <Logo size={30} />
          <Wordmark />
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
          {pages.map(([id, label, Icon]) => {
            const item = (
              <button key={id} aria-current={!setting && page === id ? 'page' : undefined} onClick={() => visit(id)}>
                <Icon size={17} aria-hidden="true" />
                {t(label)}
              </button>
            );
            if (id !== 'projects' || !tasks.length) return item;
            return (
              <OpenProjects key={id} tasks={tasks} disabled={disabled}
                onOpen={({ project, separate }) => void work(() => window.studio.openTask(project.path, separate))}>
                {item}
              </OpenProjects>
            );
          })}
        </nav>
        <span className="spacer" />
        {/* Settings are Home's pages too, at the sidebar's foot, apart from the pages of work above. */}
        <nav aria-label={t('Settings')}>
          <span className="home-nav-label">{t('Settings')}</span>
          {settingsSections(chinese).map(([id, label, Icon]) => {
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
          {/* Each page, and a playbook opened, comes in with a short rise; Settings is one of them. */}
          {setting && providers && (
            <div className="home-page" key={`settings:${setting.n}`}>
              <Settings
                key={setting.n}
                providers={providers}
                embedded={setting.section}
                back={setting.back}
                target={setting.target}
                onChange={onProviders}
                onClose={() => {
                  setSetting(null);
                  onSettingsLeft();
                }}
              />
            </div>
          )}
          {/* The page beneath stays as it was (a setup step, a search), out of sight, for the way back. */}
          <div
            className="home-page"
            key={preview ? `playbook:${preview.id}` : page}
            style={setting && providers ? { display: 'none' } : undefined}
          >
            {body()}
          </div>
        </div>
      </div>
    </main>
  );
}

/** Use the card's own cover ratio, caption metrics and grid breakpoints while its data is pending. */
function LoadingCards({ playbooks = false }: { playbooks?: boolean }) {
  return <>{[0, 1, 2, 3].map((index) => playbooks ? (
    <div key={index} className="home-playbook" aria-hidden="true">
      <div className="playbook-art skeleton" />
      <strong className="skeleton" /><span className="skeleton" /><small className="skeleton" />
    </div>
  ) : (
    <div key={index} className="home-project" aria-hidden="true">
      <div className="project-art skeleton" />
      <div className="project-caption"><strong className="skeleton" /><small className="skeleton" /></div>
    </div>
  ))}</>;
}

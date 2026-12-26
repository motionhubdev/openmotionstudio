// The conversation with the agent: what the person asked, what the agent said (its Markdown
// drawn), and the tools it used between, each run of them folded into one line of plain words with
// the stills it looked at beside it. A still opens large and takes the film to its moment. Where a
// turn ends, what it changed in the film, with a way to undo it; a question the agent asks is a card
// whose answers send themselves. The workspace owns queued turns, even while this editor is closed.

import { type AnswerDraft, hasAnswer, selectOption, writeAnswer } from '@motionhub/harness/conversation';
import { MessageQueue, SendPicker, type SendMode } from './message-queue';
import { RateLimitCard } from './rate-limit-card';
import { isRateLimit } from '../../shared/rate-limit';
import { SystemMessage, Translated, usePreferences } from './preferences';
import { type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import {
  ScanEye, Loader, AlertTriangle, ArrowUp, ListEnd, AtSign, AudioLines, Ban, BookOpen, Check, ChevronDown, ShieldQuestion, ChevronLeft, ChevronRight, Clapperboard, Clock,
  Download, FilePen, FileText, Globe, Image, ListChecks, MessageCircleQuestion, Search, Settings2, ShieldCheck, Sparkles, SquareTerminal, Copy,
  FoldVertical, ListRestart, PanelLeftClose, Plus, RotateCcw, Square, Type, Wrench, X, type LucideIcon,
} from 'lucide-react';
import {
  ofPicture,
  type AgentEvent,
  type ProjectTask,
  type WorkspaceRequest,
  type ApprovalAnswer,
  type AgentKind,
  type AgentModel,
  type AgentSettings,
  type Agents,
  type ChatItem,
  type HarnessState,
  type Maker,
  MARK_NOTE,
  type Mark,
  type Reference,
  type ReferenceVideo,
  type ProviderView,
  type MessageQueueState,
  type QueuedMessage,
  type MessageDraft,
  type SentMark,
  type SkillCommand,
  type UsageTotals,
  applyEvent,
  turnStart,
  openQuestion,
} from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import {
  type Row,
  sentMessages,
  type Step,
  allTokens,
  blocks,
  changeKey,
  changeLine,
  failingRun,
  filmChanges,
  outcomeOf,
  running,
  tokenCount,
  tokenParts,
  turnFacts,
  turnLine,
} from './activity';
import { builtinTask, commandAvailable, commandDraft, commandId, resolveCommand, type ComposerDraft, type TaskCommand } from '../../shared/skill-commands';
import { BUILTIN_COMMANDS } from '../../shared/builtin-commands';
import { Brief } from './brief';
import { Markdown } from './markdown';
import { elementName, timecode } from './preview';
import { assetReference, carriesAsset, droppedAsset } from './assets-panel';
import { reason } from './reason';
import { type Pickable, ReferencePicker, matchPicks, mentionAt, pickables, skillPicks, slashPicks, useProjectFiles } from './reference-picker';
import { SkillDraftCard, useSkillLibrary } from './skill-panel';
import { useAgentModels } from './settings';
import { ServiceMark } from './provider-logo';
import { ModelList, useServiceModels, wayOf } from './model-service';
import { ModelCatalogueNotice } from './catalogue';
import { Marker, PlanCard, TitleCard, TitleMarker } from './plan';
import { DraftCard } from './playbook-draft';
import { TaskRing } from './task-ring';
import { useWorkspaceLabels } from './workspace-nav';
import './assistant-head.css';
import './composer-quotes.css';

/** How much of the agent's thinking the progress row holds: its newest characters, the rest let go. */
const THOUGHT_KEPT = 1200;

export function apply(items: Row[], event: AgentEvent, before: FilmInfo | null): Row[] {
  if (event.type === 'workspace-request') return [...items, { kind: 'workspace-request', request: event.request }];
  // The turn rows stay where they are; the transcript's own items take the event as everywhere else.
  if (event.type === 'end')
    return [
      ...applyEvent(items as ChatItem[], event),
      { kind: 'turn', before, checkpoint: event.checkpoint, files: event.files, outcome: outcomeOf(event.notice), usage: event.usage },
    ];
  // An event about a row already drawn changes that row: a call's result, an answer, a draft saved.
  if (event.type === 'tool-result' || event.type === 'approval-done' || event.type === 'title-answered' || event.type === 'playbook-draft-saved' || event.type === 'skill-draft-saved')
    return items.map((item) => (item.kind === 'turn' || item.kind === 'workspace-request' ? item : applyEvent([item], event)[0]!));
  // A later plan replaces the turn's earlier one where it stands.
  if (event.type === 'plan' || event.type === 'asked') return applyEvent(items as ChatItem[], event);
  const last = items[items.length - 1];
  if (event.type === 'text' && last?.kind === 'assistant') return [...items.slice(0, -1), ...applyEvent([last], event)];
  return [...items, ...applyEvent([], event)];
}

/** When a mark is: its moment, or the stretch it spans. */
const when = (mark: { t: number; end?: number }) =>
  mark.end !== undefined ? `${timecode(mark.t)}–${timecode(mark.end)}` : timecode(mark.t);

/** What a mark is called in the composer: the element picked, a region, or a stretch of time. */
const markLabel = (mark: Mark) => (mark.end !== undefined ? 'A stretch' : mark.element ? elementName(mark.element) : 'A region');

/** Whether two references name the same thing. */
const same = (a: Reference, b: Reference) => JSON.stringify(a) === JSON.stringify(b);

type Tool = Extract<Row, { kind: 'tool' }>;

/**
 * A tool call's mark, by what the tool does, for the built-in agent's tools and a coding agent's alike (an MCP
 * tool by its own name, past `mcp__<server>__`): the first kind its name matches.
 */
const TOOL_MARKS: [RegExp, LucideIcon][] = [
  [/ask|question/i, MessageCircleQuestion],
  [/title/i, Type],
  [/plan|todo|checklist/i, ListChecks],
  [/check|verify|review/i, ShieldCheck],
  [/still|shot|screenshot|frame|look|image/i, Image],
  [/voice|speak|audio|sound|tts/i, AudioLines],
  [/browse|web|fetch|url|navigate/i, Globe],
  [/render|export|film/i, Clapperboard],
  [/playbook|lesson|rule|reference/i, BookOpen],
  [/save|download|take|use_/i, Download],
  [/motion/i, Sparkles],
  [/search|grep|glob|find|list|ls\b/i, Search],
  [/write|edit|patch|change|create|apply|multi/i, FilePen],
  [/read|view|cat|open|get/i, FileText],
  [/shell|bash|command|exec|run|terminal/i, SquareTerminal],
];
const toolMark = (name: string): LucideIcon => TOOL_MARKS.find(([kind]) => kind.test(name.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '')))?.[1] ?? Wrench;

/** How many stills a run of tool calls shows in its row before the rest fold behind a count. */
const STILLS_SHOWN = 4;

/**
 * The stills a run shows, and how many it folds: all of them when they fit in the row or the person opened them,
 * else one fewer than the row, whose last place is the count of the rest.
 */
function shownStills<T>(stills: T[], open: boolean): { shown: T[]; folded: number } {
  if (open || stills.length <= STILLS_SHOWN) return { shown: stills, folded: 0 };
  return { shown: stills.slice(0, STILLS_SHOWN - 1), folded: stills.length - (STILLS_SHOWN - 1) };
}

/**
 * A turn's work as one block: a line saying what it did ("How it got there · read 2 files · edited 3 files"), or what
 * it is doing now; its steps under it (each tool call, and what the agent said between them), open while the turn
 * runs and folded when it ends, unless the person opened or folded it; and the stills it looked at in a row.
 */
function Work({ steps, tools, live, onStill }: { steps: Step[]; tools: Tool[]; live: boolean; onStill(tool: Tool): void }) {
  const { t: tr, system } = usePreferences();
  const now = live ? running(tools) : undefined;
  // A turn that fixed what failed on the way ended well: only a last call that failed marks the work as failing.
  const finished = tools.filter((tool) => tool.result);
  const failed = finished.length > 0 && !finished[finished.length - 1]!.result!.ok;
  const stills = tools.filter((tool) => tool.result?.image);
  const [open, setOpen] = useState(false);
  /** Whether the person opened or folded the steps themselves, which the turn's end then leaves alone. */
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  const { shown, folded } = shownStills(stills, open);
  return (
    <div className="work">
      <details
        className={`tool${failed && !live ? ' failed' : ''}`}
        open={unfolded ?? live}
        onToggle={(event) => {
          const now = event.currentTarget.open;
          if (now !== (unfolded ?? live)) setUnfolded(now);
        }}
      >
        <summary>
          {live ? <Busy /> : failed ? <X size={13} /> : <Check size={13} className="ok" />}
          <span>
            {live ? (
              now ? <>{tr("Now: {0}…", {0: system(now.summary)})}</> : tr("Working…")
            ) : (
              <>
                <b>{tr("How it got there")}</b> · {turnLine(tools, tr)}
              </>
            )}
          </span>
          <ChevronDown size={13} className="work-fold" />
        </summary>
        <ol className="work-steps">
          {steps.map((step) =>
            step.kind === 'said' ? (
              <li key={`said-${step.index}`} className="said">
                <Markdown source={step.text} />
              </li>
            ) : (
              <li key={step.id} className={step.result && !step.result.ok ? 'failed' : undefined}>
                <details>
                  <summary>
                    {(() => {
                      // Running, the busy mark; failed, a cross; done, what the tool is, in the quiet ink.
                      if (!step.result) return <Busy size={12} />;
                      if (!step.result.ok) return <X size={12} />;
                      const Mark = toolMark(step.name);
                      return <Mark size={12} className="tool-mark" aria-hidden="true" />;
                    })()}
                    <span><SystemMessage text={step.summary} /></span>
                  </summary>
                  {step.command && <pre>{step.command}</pre>}
                  {step.result?.text && !step.result.image && <pre>{step.result.text}</pre>}
                </details>
              </li>
            ),
          )}
        </ol>
      </details>
      {stills.length > 0 && (
        <div className="work-stills">
          {shown.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className="still"
              title={tool.at !== undefined ? tr("Open, and go to {0}", {0: timecode(tool.at)}) : tr("Open")}
              onClick={() => onStill(tool)}
            >
              <img src={tool.result!.image} alt={tool.result!.text} />
            </button>
          ))}
          {folded > 0 && (
            <button type="button" className="still more" aria-label={tr("Show {0} more stills", {0: folded})} onClick={() => setOpen(true)}>
              +{folded}
            </button>
          )}
          {open && (
            <button type="button" className="still more" onClick={() => setOpen(false)}>
              {tr("Fewer")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Copies the agent's answer, and says for a moment whether it did. */
/**
 * What the agent has under way, in the colour of the words beside it: three dots hop in a wave, gather into one that turns from a circle to the
 * eased square and back, and part into three again (styles.css `.busy-mark`). `size` is the box it takes, as an icon's.
 */
/** Lines of an approval's detail shown before it is opened: a command is read whole only when the person asks to. */
const APPROVAL_LINES = 4;

function InterviewCard({ id, questions }: { id: string; questions: NonNullable<Tool['interview']> }) {
  const { t: tr } = usePreferences();
  const [drafts, setDrafts] = useState<AnswerDraft[]>(() => questions.map(() => ({ selected: [], text: '' })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function update(index: number, change: (draft: AnswerDraft) => AnswerDraft) {
    setDrafts(current => current.map((draft, i) => i === index ? change(draft) : draft));
  }
  function submit(value: string[][] | null) {
    setBusy(true);
    window.studio.answerInterview(id, value).catch(e => { setBusy(false); setError(reason(e)); });
  }
  return <div className="question-sheet interview" data-update-draft={drafts.some(hasAnswer)} role="group" aria-label={tr("The agent asks")}>
    <span className="eyebrow">{tr("The agent asks")}</span>
    {questions.map((q, i) => <div className="question-options" key={i}>
      <p>{q.question}</p>
      {q.options.map(({ label, description }, n) => {
        const picked = drafts[i]!.selected.includes(label);
        return <button key={n} type="button" disabled={busy} aria-pressed={picked} onClick={() => update(i, draft => selectOption(draft, label, !!q.multiSelect))}>
          <span>{q.multiSelect ? picked ? '\u2611 ' : '\u2610 ' : picked ? '\u25cf ' : '\u25cb '}{label}</span>
          {description && <small>{description}</small>}
        </button>;
      })}
      <input aria-label={q.question} placeholder={tr("Something else…")} disabled={busy} value={drafts[i]!.text} onChange={e => {
        const text = e.target.value;
        update(i, draft => writeAnswer(draft, text, !!q.multiSelect));
      }} />
    </div>)}
    {error && <small role="alert">{error}</small>}
    <div className="ask-options">
      <button type="button" className="button" disabled={busy || !drafts.every(hasAnswer)} onClick={() => submit(drafts.map(({ selected, text }) => text.trim() ? [...selected, text.trim()] : selected))}>{tr("Send")}</button>
      <button type="button" className="quiet" disabled={busy} onClick={() => submit(null)}>{tr("Cancel")}</button>
    </div>
  </div>;
}

/**
 * What an agent asks the person to allow. Open, it puts the question first, the command folded to a few lines, and the
 * choices; answered, it folds to one line saying what was allowed, which opens again to show what it was.
 */
function ApprovalCard({ item, working, onError }: { item: Extract<ChatItem, { kind: 'approval' }>; working: boolean; onError(text: string): void }) {
  const { t: tr } = usePreferences();
  const { approval, answer } = item;
  const labels = approval.labels ?? {};
  const answered = answer ? (labels[answer] ? tr(labels[answer]) : { once: tr("Allowed this once"), session: tr("Allowed for this session"), deny: tr("Denied") }[answer]) : null;
  const pending = !answered && working;
  const choices = approval.choices ?? (['once', 'session', 'deny'] as const);
  const label = (choice: ApprovalAnswer) => (labels[choice] ? tr(labels[choice]) : choice === 'once' ? tr("Allow once") : choice === 'session' ? tr("Allow for this session") : tr("Deny"));
  // Allowing once and for the session are one button, once its face and the session under its arrow; a card whose
  // answers are worded for it (a Blender scene, a playbook) shows each, the first leading, only the longest wrapping.
  const split = choices.includes('once') && choices.includes('session') && !labels.once;
  const longest = choices.map(label).reduce((a, b) => (b.length > a.length ? b : a), '');
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.split-button'))) setMore(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && setMore(false);
    addEventListener('pointerdown', close);
    addEventListener('keydown', escape);
    return () => {
      removeEventListener('pointerdown', close);
      removeEventListener('keydown', escape);
    };
  }, [more]);
  const choose = (choice: ApprovalAnswer) => {
    setMore(false);
    window.studio.answerApproval(approval.id, choice).catch((e) => onError(reason(e)));
  };
  const [open, setOpen] = useState(false);
  const [whole, setWhole] = useState(false);
  /** A rule the card wrote into a playbook, taken back from here: whether it was, or was gone already. */
  const [undone, setUndone] = useState<'undoing' | 'undone' | 'gone' | null>(null);
  const undo = approval.undo;
  const takeBack = () => {
    if (!undo) return;
    setUndone('undoing');
    window.studio.undoRule(undo.folder, undo.rule).then(
      (removed) => setUndone(removed ? 'undone' : 'gone'),
      (e) => {
        setUndone(null);
        onError(reason(e));
      },
    );
  };
  const undoing =
    undo && answer === 'once' ? (
      undone === 'undone' || undone === 'gone' ? (
        <small>{undone === 'undone' ? tr('Taken back: the playbook no longer has the rule.') : tr('The playbook no longer has this rule.')}</small>
      ) : (
        <button type="button" className="quiet" disabled={undone === 'undoing'} onClick={takeBack}>
          {tr('Undo')}
        </button>
      )
    ) : null;
  const lines = approval.detail.split('\n');
  const long = lines.length > APPROVAL_LINES || approval.detail.length > APPROVAL_LINES * 60;
  const state = answer === 'deny' ? ' denied' : answered || !working ? ' settled' : ' pending';
  if (!pending && !open)
    return (
      <div className="approval-folded">
        <button type="button" className={`approval-card folded${state}`} aria-expanded={false} onClick={() => setOpen(true)} aria-label={tr(approval.title)}>
          {answer === 'deny' ? <Ban size={13} /> : answered ? <Check size={13} /> : <Clock size={13} />}
          <span className="approval-title"><SystemMessage text={approval.title} /></span>
          <small>{answered ?? tr("Not answered: the turn ended")}</small>
          <ChevronRight size={13} />
        </button>
        {undoing}
      </div>
    );
  return (
    <div className={`approval-card${state}`} role="group" aria-label={tr(approval.title)}>
      <div className="approval-head">
        {pending ? <ShieldQuestion size={14} /> : answer === 'deny' ? <Ban size={13} /> : <Check size={13} />}
        <span className="approval-title"><SystemMessage text={approval.title} /></span>
        {!pending && (
          <button type="button" className="icon-button" aria-label={tr("Fold")} aria-expanded onClick={() => setOpen(false)}>
            <ChevronDown size={13} />
          </button>
        )}
      </div>
      {approval.reason && <p className="approval-reason"><SystemMessage text={approval.reason} /></p>}
      <pre className={long && !whole ? 'clamped' : undefined}>{long && !whole ? lines.slice(0, APPROVAL_LINES).join('\n') : approval.detail}</pre>
      {long && (
        <button type="button" className="quiet approval-more" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {whole ? tr("Show less") : tr("Show all {0} lines", { 0: lines.length })}
        </button>
      )}
      {!pending ? (
        <>
          <small>{answered ?? tr("Not answered: the turn ended")}</small>
          {undoing}
        </>
      ) : (
        <div className="ask-options">
          {split ? (
            <>
              <span className="split-button">
                <button type="button" className="button primary" onClick={() => choose('once')}>
                  {label('once')}
                </button>
                <button type="button" className="button primary" aria-label={tr("More ways to allow")} aria-haspopup="menu" aria-expanded={more} onClick={() => setMore(!more)}>
                  <ChevronDown size={14} />
                </button>
                {more && (
                  <span className="menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => choose('session')}>
                      {label('session')}
                    </button>
                  </span>
                )}
              </span>
              {choices.includes('deny') && (
                <button type="button" className="button" onClick={() => choose('deny')}>
                  {label('deny')}
                </button>
              )}
            </>
          ) : (
            choices.map((choice, i) => (
              <button key={choice} type="button" className={`button${i === 0 ? ' primary' : ''}${label(choice) === longest ? ' wraps' : ''}`} onClick={() => choose(choice)}>
                {label(choice)}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Attachment({ file, preview }: { file: ReferenceVideo; preview(id: string): void }) {
  const { t } = usePreferences();
  const kind = file.kind ?? 'clip';
  const src = 'oms-preview://reference/' + file.id;
  const [failed, setFailed] = useState(false);
  const Icon = kind === 'font' ? Type : kind === 'audio' ? AudioLines : kind === 'clip' ? Clapperboard : Image;
  const size = file.bytes < 1024 ** 2 ? Math.max(1, Math.round(file.bytes / 1024)) + ' KB' : megabytes(file.bytes) + ' MB';
  return <button type="button" className="attachment" title={file.name} aria-label={t('Preview {0}', {0: file.name})}
    onClick={() => preview(file.id)}>
    <span className="attachment-art" aria-hidden="true">
      {!failed && kind === 'image' ? <img src={src} alt="" onError={() => setFailed(true)} />
        : !failed && kind === 'clip' ? <video src={src + '#t=0.01'} muted preload="metadata" onError={() => setFailed(true)} />
        : <Icon size={18} />}
    </span>
    <span><strong>{file.name}</strong>
      <small>{[file.file.split('.').pop()?.toUpperCase(), file.seconds > 0 && timecode(file.seconds), size].filter(Boolean).join(' · ')}</small>
    </span>
  </button>;
}

/** Bytes as megabytes to one place, for a download's progress. */
const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

function Busy({ size = 13 }: { size?: number }) {
  return (
    <span className="busy-mark" style={{ '--busy': `${size}px` } as CSSProperties} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function CopyButton({ text, tip, bare = false }: { text: string; tip?: string; bare?: boolean }) {
  const { t: tr } = usePreferences();
  const [said, setSaid] = useState<{ ok: boolean; why?: string } | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), 1600);
    return () => clearTimeout(timer);
  }, [said]);
  return (
    <button
      type="button"
      className="quiet"
      data-tip={said && !said.ok ? tr("Not copied: {0}", {0: said.why}) : bare && said?.ok ? tr("Copied") : (tip ?? tr("Copy the agent’s answer"))}
      aria-label={bare ? (tip ?? tr("Copy")) : undefined}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setSaid({ ok: true }),
          (e: unknown) => setSaid({ ok: false, why: reason(e) }),
        )
      }
    >
      {said?.ok ? <Check size={12} /> : <Copy size={12} />}
      {!bare && (said ? (said.ok ? tr("Copied") : tr("Not copied")) : tr("Copy"))}
    </button>
  );
}

/** When a message was sent: its time today, its date and time on another day. */
function sentAt(at: number): string {
  const day = new Date(at);
  const time = day.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return day.toDateString() === new Date().toDateString() ? time : `${day.toLocaleDateString([], { month: 'numeric', day: 'numeric' })} ${time}`;
}

/** How many of the last turns the conversation draws whole. */
const RECENT_TURNS = 3;

/** Ways to begin, for an empty conversation: each puts the start of a message in the box, or opens the brief. */
const STARTS: { title: string; line: string; draft?: string; panel?: 'motions' }[] = [
  { title: 'Explain an idea', line: 'How something works, step by step', draft: 'A 30-second explainer on how ' },
  { title: 'Introduce something', line: 'A product, a person, an event', draft: 'A 15-second introduction to ' },
  { title: 'Start from a look', line: 'A motion from motionhub to build on', panel: 'motions' },
  { title: 'Write a brief', line: 'What, for whom, how long, what shape' },
];

/** Which entry of the agent menu is open: a coding agent's or a model service's details, or none (the list). */
type MenuDetail = { agent: string } | { service: string } | null;

/**
 * The project's agent at the top of the assistant: its name and model, a dot for whether it can take a message, and a
 * menu in two levels. The first lists the person's own coding agents and the model services the built-in agent runs on
 * side by side; opening one shows its details: its models as a list, and for a coding agent its effort. Picking a model
 * makes that agent, or that service and the built-in agent, the project's (ADR 0030, ADR 0031).
 */
/**
 * A coding agent's effort as a track of steps, weakest to strongest in the order the agent lists them, the one taken
 * named at the right of its label, or Default where none is. A click or a drag takes a step, the arrow keys move by
 * one, and the button beside the name gives the choice back to the agent.
 */
function EffortSlider({ efforts, value, onChange }: { efforts: string[]; value: string; onChange(effort: string): void }) {
  const { t: tr } = usePreferences();
  // The step under a drag, and the one taken until the saved settings say so, so that the thumb never goes back.
  const [held, setHeld] = useState<number | null>(null);
  // The drag's step as the pointer's events see it, ahead of a render: a fast drag sends several before one.
  const dragging = useRef<number | null>(null);
  const hold = (step: number | null) => {
    dragging.current = step;
    setHeld(step);
  };
  const [taken, setTaken] = useState<string | null>(null);
  useEffect(() => setTaken(null), [value]);
  const now = taken ?? value;
  const shown = held ?? efforts.indexOf(now);
  const last = Math.max(efforts.length - 1, 1);
  const label = shown >= 0 ? tr(efforts[shown] ?? now) : now ? tr(now) : tr('Default');
  // The step under the pointer, held where it is until the pointer is well past the middle between two steps.
  const stepAt = (event: ReactPointerEvent<HTMLElement>, from: number | null) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left - box.height / 2) / Math.max(box.width - box.height, 1)) * last;
    const step = Math.min(efforts.length - 1, Math.max(0, Math.round(at)));
    return from !== null && step !== from && Math.abs(at - from) < 0.65 ? from : step;
  };
  const take = (step: number) => {
    const effort = efforts[step];
    if (effort === undefined || effort === now) return;
    setTaken(effort);
    onChange(effort);
  };
  return (
    <span className="effort-slider">
      <span className="effort-head">
        <span>{tr('Effort')}</span>
        <strong>{label}</strong>
        {now && (
          <button type="button" className="icon-button" aria-label={tr('Use the agent’s default effort')} title={tr('Use the agent’s default effort')} onClick={() => { setTaken(''); onChange(''); }}>
            <RotateCcw size={12} />
          </button>
        )}
      </span>
      <span
        className="effort-track"
        role="slider"
        tabIndex={0}
        aria-label={tr('Effort')}
        aria-valuemin={0}
        aria-valuemax={efforts.length - 1}
        aria-valuenow={shown >= 0 ? shown : undefined}
        aria-valuetext={label}
        style={{ '--at': Math.max(shown, 0) / last } as CSSProperties}
        data-unset={shown < 0 || undefined}
        data-held={held !== null || undefined}
        onPointerDown={(event) => {
          // No text selected under a drag: a second drag would carry the selection off instead of the thumb.
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          hold(stepAt(event, null));
        }}
        onPointerMove={(event) => dragging.current !== null && hold(stepAt(event, dragging.current))}
        onPointerUp={() => {
          if (dragging.current !== null) take(dragging.current);
          hold(null);
        }}
        onPointerCancel={() => hold(null)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: shown - 1, ArrowDown: shown - 1, ArrowRight: shown + 1, ArrowUp: shown + 1, Home: 0, End: efforts.length - 1 }[event.key];
          if (step === undefined) return;
          event.preventDefault();
          take(Math.min(efforts.length - 1, Math.max(0, step)));
        }}
      >
        <span className="effort-rail">
          {efforts.map((effort, i) => (
            <span key={effort} className="effort-tick" data-past={i <= shown || undefined} style={{ '--i': i / last } as CSSProperties} />
          ))}
        </span>
        <span className="effort-thumb" />
      </span>
    </span>
  );
}

export function AgentChip({
  active,
  providers,
  catalogue,
  onPickModel,
  agents,
  disabled,
  onUseAgent,
  onRefreshAgents,
  onAgentSettings,
  onSettings,
  openRequest,
}: Pick<Props, 'active' | 'providers' | 'catalogue' | 'onPickModel' | 'agents' | 'onUseAgent' | 'onRefreshAgents' | 'onAgentSettings' | 'onSettings'> & { disabled: boolean; openRequest: { target: MenuDetail } | null }) {
  const { t: tr, system } = usePreferences();
  const [picking, setPicking] = useState(false);
  const [detail, setDetail] = useState<MenuDetail>(null);
  const menu = useRef<HTMLSpanElement>(null);
  const open = (next: boolean) => {
    setPicking(next);
    setDetail(null);
  };
  useEffect(() => {
    if (!openRequest) return;
    onRefreshAgents();
    open(true);
    setDetail(openRequest.target);
  }, [openRequest]);
  useEffect(() => {
    if (!picking) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.agent-picker'))) open(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape steps back from an entry's details to the list, then closes.
      setDetail((shown) => {
        if (!shown) setPicking(false);
        return null;
      });
    };
    addEventListener('pointerdown', close);
    addEventListener('keydown', escape);
    return () => {
      removeEventListener('pointerdown', close);
      removeEventListener('keydown', escape);
    };
  }, [picking]);
  const current: AgentKind = agents?.current ?? 'built-in';
  const outside = agents?.harnesses.find((h) => h.kind === current);
  const chosen = outside && agents ? agents.settings[outside.kind] : null;
  const chipMark = agents ? (outside ?? active) : undefined;
  const state: HarnessState = outside ? outside.state : active?.ready ? 'ready' : active ? 'signed-out' : 'missing';

  // The entry whose details are open.
  const harness = detail && 'agent' in detail ? agents?.harnesses.find((h) => h.kind === detail.agent) : undefined;
  const service = detail && 'service' in detail ? providers.find((p) => p.id === detail.service) : undefined;
  const { models: agentModels, error: agentModelsError } = useAgentModels(picking && harness?.state === 'ready' ? harness.kind : null);
  /**
   * Each ready coding agent's models, for its chosen model's name (`opus` is Opus 5.5): asked for the one in use, and
   * for every one with a model chosen when the menu opens. Its list is the plugin's own or what the agent listed; an
   * empty one is asked again.
   */
  const [listed, setListed] = useState<Record<string, AgentModel[]>>({});
  useEffect(() => {
    if (!agents) return;
    let live = true;
    for (const h of agents.harnesses) {
      if (h.state !== 'ready' || !agents.settings[h.kind]?.model || listed[h.kind]?.length || !(picking || h.kind === current)) continue;
      window.studio.agentModels(h.kind).then((models) => live && models.length && setListed((was) => ({ ...was, [h.kind]: models })), () => {});
    }
    return () => {
      live = false;
    };
  }, [agents, picking, current]);
  /** A model of a coding agent, by its name in the agent's list where it has one. */
  const agentModelName = (kind: string, id: string) =>
    ((kind === harness?.kind ? agentModels : null) ?? listed[kind])?.find((m) => m.id === id)?.name ?? id;
  const chosenName = outside && chosen?.model ? agentModelName(outside.kind, chosen.model) : '';
  const label = !agents
    ? tr("Finding the agent…")
    : outside
      ? `${outside.name}${chosenName ? ` · ${chosenName}` : ''}`
      : (active?.model ?? tr("Set up a model"));
  const title = outside
    ? `${outside.name}${outside.version ? ` ${outside.version}` : ''}: ${tr(STATE_WORDS[state])}${chosen ? tr(" · model {0}, effort {1}", {0: chosenName || tr('default'), 1: tr(chosen.effort || 'default')}) : ''}`
    : active
      ? `${active.model} · ${active.name}${active.ready ? '' : tr(': no key')}`
      : tr("Set up a model in Settings");

  const serviceModels = useServiceModels(picking ? service : undefined, catalogue);
  const serviceWay = service && wayOf(catalogue, service);
  const settings = harness && agents ? (agents.settings[harness.kind] ?? { model: '', effort: '' }) : null;
  /** A service's model by its name in the catalogue, where its way in lists it. */
  const serviceModelName = (p: ProviderView) => {
    for (const maker of catalogue) for (const way of maker.offerings) if (way.id === p.offering) return way.models.find((m) => m.id === p.model)?.name ?? p.model;
    return p.model;
  };

  // The menu opens below the message box (or, outside one, below the chip) where it fits there, else above where more
  // room is, at its left edge or as near it as the window lets it: what does not fit scrolls inside it. It is placed in
  // the window, not in the panel, so that a narrow panel never cuts it off; an ancestor that moves what is fixed (Home's
  // page, transformed as it rises in) is measured and made up for. Placed again as its level changes, before it is
  // drawn, as a list it waits for (an agent's or a service's models) comes, and as the window is resized.
  useLayoutEffect(() => {
    const element = menu.current;
    const anchor = element?.closest('.composer') ?? element?.parentElement;
    if (!element || !anchor) return;
    const place = () => {
      const gap = 6;
      const margin = 8;
      element.style.maxHeight = 'none';
      const box = anchor.getBoundingClientRect();
      const below = window.innerHeight - box.bottom - gap - margin;
      const above = box.top - gap - margin;
      const up = element.offsetHeight > below && above > below;
      const left = Math.max(margin, Math.min(box.left, window.innerWidth - element.offsetWidth - margin));
      element.style.left = `${left}px`;
      element.style.top = up ? 'auto' : `${box.bottom + gap}px`;
      element.style.bottom = up ? `${window.innerHeight - box.top + gap}px` : 'auto';
      element.style.maxHeight = `${Math.max(120, up ? above : below)}px`;
      // Where it landed against where it was put: not the same under a transformed ancestor.
      const landed = element.getBoundingClientRect();
      const dx = landed.left - left;
      const dy = up ? landed.bottom - (box.top - gap) : landed.top - (box.bottom + gap);
      if (dx) element.style.left = `${left - dx}px`;
      if (dy) element.style[up ? 'bottom' : 'top'] = up ? `${window.innerHeight - box.top + gap + dy}px` : `${box.bottom + gap - dy}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [picking, detail, agents, providers, agentModels, serviceModels]);

  /** A service as its way in names it: its billing (the plan's name, or pay as you go), else nothing. */
  const serviceKind = () => {
    if (!serviceWay) return '';
    const { maker, way } = serviceWay;
    return way.billing === 'plan' ? (maker.plan ?? tr('Plan')) : maker.local ? tr('On this computer') : tr('Pay as you go');
  };

  /**
   * One entry of the menu's first level. One that can run is a row to open its details; one that cannot is no control
   * at all, dimmed on a darker ground with why on its second line, and only its set-up button acts: so what can run
   * stands out.
   */
  const entry = (e: { id: string; mark: ProviderView['mark']; name: string; usable: boolean; checked: boolean; line: string; warning?: boolean; onOpen(): void; onSetUp(): void }) => {
    const body = (
      <>
        <ServiceMark mark={e.mark} name={e.name} />
        <span className="agent-row-text" title={`${e.name} · ${e.line}`}>
          <strong>{e.name}</strong>
          <span className={e.warning ? 'entry-warning' : ''}>{e.line}</span>
        </span>
      </>
    );
    return e.usable ? (
      <button key={e.id} type="button" role="menuitemradio" aria-checked={e.checked} className="agent-entry" data-entry={e.id} onClick={e.onOpen}>
        {body}
        {e.checked && <Check size={14} className="entry-check" aria-hidden="true" />}
        <ChevronRight size={14} className="entry-next" aria-hidden="true" />
      </button>
    ) : (
      <span key={e.id} className="agent-entry unusable" data-entry={e.id} role="none">
        {body}
        <button
          type="button"
          role="menuitem"
          className="entry-setup"
          onClick={() => {
            open(false);
            e.onSetUp();
          }}
        >
          {tr("Set up")}
        </button>
      </span>
    );
  };

  return (
    <span className="agent-picker">
      <button
        type="button"
        className="agent-chip"
        aria-label={tr("Choose the agent, current: {0}", {0: label})}
        aria-haspopup="menu"
        aria-expanded={picking}
        title={title}
        disabled={disabled || !agents}
        onClick={() => {
          if (!picking) onRefreshAgents();
          open(!picking);
        }}
      >
        {/* The coding agent or model service in use by its mark, a dot on it when it cannot run; none yet, the dot alone. */}
        {chipMark ? (
          <span className="agent-chip-mark">
            <ServiceMark mark={chipMark.mark} name={chipMark.name} className="provider-logo agent-chip-logo" />
            {state !== 'ready' && <span className={`state-dot ${state}`} aria-hidden="true" />}
          </span>
        ) : (
          <span className={`state-dot ${state}`} aria-hidden="true" />
        )}
        <span className="agent-chip-name">{label}</span>
        <ChevronDown size={12} />
      </button>
      {picking && (
        <span ref={menu} className={`menu agent-menu${detail ? ' details' : ''}`} role="menu">
          {!detail ? (
            <>
              {/* The first level: coding agents and model services alike. One that can run opens its details; one that
                  cannot says why, and only its set-up button acts. Each kind under its own name, a rule between them. */}
              {!!agents?.harnesses.length && <span className="agent-menu-group" role="presentation">{tr("Coding agents")}</span>}
              {agents?.harnesses.map((h) => {
                const choice = agents.settings[h.kind];
                return entry({
                  id: h.kind,
                  mark: h.mark,
                  name: h.name,
                  usable: h.state === 'ready',
                  checked: current === h.kind,
                  // A coding agent runs on a model the person chose by name: until they have, its line asks for one.
                  line:
                    h.state === 'ready'
                      ? choice?.model
                        ? [agentModelName(h.kind, choice.model), choice.effort ? tr(choice.effort) : ''].filter(Boolean).join(' · ')
                        : tr("Choose a model")
                      : tr(ENTRY_STATES[h.state]),
                  warning: h.state === 'ready' && !choice?.model,
                  onOpen: () => setDetail({ agent: h.kind }),
                  onSetUp: () => onSettings({ agent: h.kind }),
                });
              })}
              {providers.length > 0 && <span className="agent-menu-group services" role="presentation">{tr("Model services")}</span>}
              {providers.map((p) =>
                entry({
                  id: p.id,
                  mark: p.mark,
                  name: p.name,
                  usable: p.ready || p.needsModel,
                  checked: current === 'built-in' && p.id === active?.id,
                  line: !(p.ready || p.needsModel) ? tr("No key") : p.needsModel ? tr("Pick a model that reads images") : serviceModelName(p),
                  warning: p.needsModel,
                  onOpen: () => setDetail({ service: p.id }),
                  onSetUp: () => onSettings({ provider: p.id }),
                }),
              )}
              <button type="button" role="menuitem" className="agent-menu-models" onClick={() => { open(false); onSettings(); }}>
                <Plus size={14} aria-hidden="true" />
                <span className="agent-row-text">
                  <strong>{providers.length ? tr("Add a model service") : tr("Set up a model")}</strong>
                </span>
              </button>
            </>
          ) : (
            <>
              {/* The second level: back, the entry's mark, name and what it is, its models, and a coding agent's effort. */}
              <span className="agent-menu-back">
                <button type="button" className="icon-button" aria-label={tr("Back")} onClick={() => setDetail(null)}>
                  <ChevronLeft size={15} />
                </button>
                <ServiceMark mark={harness?.mark ?? service?.mark} name={harness?.name ?? service?.name ?? ''} />
                <strong>{harness?.name ?? service?.name}</strong>
                <span className="agent-menu-what">{harness ? (harness.version ? `v${harness.version}` : '') : serviceKind()}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={tr("Open Models")}
                  title={tr("Open Models")}
                  onClick={() => {
                    open(false);
                    onSettings(harness ? { agent: harness.kind } : service ? { provider: service.id } : undefined);
                  }}
                >
                  <Settings2 size={14} />
                </button>
              </span>
              {harness && settings ? (
                <>
                  <ModelList
                    models={agentModels?.map((m) => ({ id: m.id, name: m.name, ...(m.default ? { default: true } : {}) })) ?? null}
                    current={current === harness.kind ? settings.model || null : null}
                    onPick={(model) => {
                      open(false);
                      if (model !== settings.model) {
                        const efforts = agentModels?.find(m => m.id === model)?.efforts;
                        onAgentSettings(harness.kind, { ...settings, model, effort: efforts && !efforts.includes(settings.effort) ? '' : settings.effort });
                      }
                      if (current !== harness.kind) onUseAgent(harness.kind);
                    }}
                  />
                  {agentModelsError && <span className="note"><SystemMessage text={agentModelsError} error /></span>}
                  {(() => {
                    // The efforts the chosen model takes; before one is chosen, any its models take.
                    const efforts = agentModels?.find((m) => m.id === settings.model)?.efforts ?? [...new Set((agentModels ?? []).flatMap((m) => m.efforts))];
                    return efforts.length > 0 && (
                      <EffortSlider efforts={efforts} value={settings.effort} onChange={(effort) => onAgentSettings(harness.kind, { ...settings, effort })} />
                    );
                  })()}
                </>
              ) : service ? (
                <>
                  {serviceWay && !serviceWay.maker.local && <ModelCatalogueNotice compact />}
                  <ModelList
                    models={serviceModels}
                    current={current === 'built-in' && service.id === active?.id ? service.model : null}
                    onPick={(model) => {
                      open(false);
                      onPickModel(service.id, model);
                    }}
                  />
                </>
              ) : null}
            </>
          )}
        </span>
      )}
    </span>
  );
}

/** Why a coding agent cannot run, in the menu's first level. */
const ENTRY_STATES: Record<HarnessState, string> = { unknown: 'Status unavailable', missing: 'Not installed', old: 'Needs an update', 'signed-out': 'Not signed in', ready: 'Ready' };

/** What the dot beside the agent says. */
const STATE_WORDS: Record<HarnessState, string> = { unknown: 'Status unavailable', ready: 'ready', 'signed-out': 'not signed in', old: 'needs an update', missing: 'not installed' };

interface Props {
  ref?: Ref<AssistantHandle>;
  active: ProviderView | undefined;
  /** Every service the built-in agent can run on, in the order Models keeps them. */
  providers: ProviderView[];
  /** The catalogue of model services, for the models of the one in use. */
  catalogue: Maker[];
  /** Runs the built-in agent on a service's model: the service made the one in use, and the model its own. */
  onPickModel(provider: string, model: string): void;
  /** The project's agent and the person's own coding agents (ADR 0008). */
  agents: Agents | null;
  onUseAgent(kind: AgentKind): void;
  /** Asks again where the person's own agents stand, as the agent menu opens. */
  onRefreshAgents(): void;
  /** Saves how one of the person's own agents runs. */
  onAgentSettings<K extends keyof AgentSettings>(kind: K, settings: AgentSettings[K]): void;
  ready: boolean;
  disabled: boolean;
  /** Opens Models: on a coding agent (its plugin's id) or a model service (its provider's id), when one is named. */
  onSettings(target?: { agent?: string; provider?: string }): void;
  marks: Mark[];
  refs: Reference[];
  referenceFiles: ReferenceVideo[];
  addingFiles: string[] | null;
  onPreviewFile(id: string): void;
  version: number;
  onRemoveRef(index: number): void;
  /** Adds a reference to the next message (the @ picker's picks). */
  onReference(ref: Reference): void;
  /** Clipboard files or a screenshot for the next message. */
  onPasteFiles(files: File[]): void;
  /** Adds files to the project's references and to the next message. */
  onAddReference(): void;
  /** Opens the project's assets or the motion library beside the stage. */
  task?: ProjectTask;
  following: boolean;
  onFollow(enabled: boolean): void;
  onWorkspaceRequest(request: WorkspaceRequest, manual: boolean): void;
  onOpenPanel(panel: 'assets' | 'motions'): void;
  focusRequest: number;
  /** What the person asked for on Home when they created the project: the first message, sent once it can go. */
  brief: string | null;
  /** The brief has gone, or the person sent something else first; it must not go again. */
  onBriefTaken(): void;
  /** What the composer held when this assistant was drawn: a switch of agent draws it again, and the words stay. */
  draft: ComposerDraft;
  linkedPlaybook: boolean;
  playbookOffer?: { create(): void; dismiss(): void };
  /** Keep the command source alongside the words when switching agents. */
  onDraft(draft: ComposerDraft): void;
  /** The film's title now (film.md's first heading), so a divider that changed it offers Change back while it holds. */
  title?: string;
  /** Working title, or the folder name for a project created without one. */
  fallbackTitle: string;
  onRemoveMark(index: number): void;
  onNoteMark(index: number, note: string): void;
  /** The mark whose row is in hand, or null. */
  onLight(index: number | null): void;
  /** Puts the cursor in a mark's note. */
  noteRequest: { index: number; n: number };
  /** What was last selected in a panel, which goes with the message unless put aside. */
  selection: Reference | null;
  onDropSelection(): void;
  onSent(marks: Mark[], refs: Reference[]): void;
  onRestore(marks: Mark[], refs: Reference[], version: number): void;
  /** An asset dropped on the composer, to go with the next message. */
  onDropAsset(ref: Reference): void;
  onWorking(working: boolean): void;
  /** Takes the film to a moment. */
  onSeek(t: number): void;
  /** Selects a scene, a layer or a line a turn changed. */
  onSelect(ref: Reference): void;
  /** The film as the preview has it now, to tell what a turn changed. */
  film: FilmInfo | null;
  /** The keys (changeKey) of what the last turn changed, for the outline and the timeline to light. */
  onFresh(keys: string[]): void;
  /** The last turn was taken back: its files are as they were before it. */
  onUndone(): void;
  /** Hides the assistant; the top bar and [ bring it back. */
  onHide(): void;

}

/** What the workspace asks of the assistant. */
export interface AssistantHandle {
  /** Sends words of the workspace's own, without what is in the tray. */
  send(text: string): void;
  /** Checklist requests omit composer attachments and use the restricted review command for inspection. */
  checklist(text: string, review: boolean): Promise<boolean>;
  /** Sends the composer and its tray, as the send button does. */
  submit(): void;
  /** Puts words of the workspace's own in the composer, in place of what is there, for the person to read and send. */
  prefill(text: string): void;
  /** Sends words of the workspace's own now if the agent can take them, else puts them in the composer to send later. */
  ask(text: string): void;
  quotePlaybook(heading: string, text: string): void;
  updatePlaybook(): void;
}

/** The composer grows with its text to about eight lines. */
const COMPOSER_MAX = 180;

export function Assistant({
  ref,
  active,
  providers,
  catalogue,
  onPickModel,
  agents,
  onUseAgent,
  onRefreshAgents,
  onAgentSettings,
  ready,
  disabled,
  onSettings,
  marks,
  onRemoveMark,
  onNoteMark,
  onLight,
  noteRequest,
  selection,
  onDropSelection,
  onSent,
  onRestore,
  onDropAsset,
  onSeek,
  onSelect,
  film,
  onFresh,
  onUndone,
  onHide,
  onWorking,
  refs,
  version,
  onRemoveRef,
  referenceFiles,
  addingFiles,
  onPreviewFile,
  onReference,
  onPasteFiles,
  onAddReference,
  task: projectTask,
  following: followingAgent,
  onFollow,
  onWorkspaceRequest,
  onOpenPanel,
  focusRequest,
  brief,
  onBriefTaken,
  draft: kept,
  linkedPlaybook,
  playbookOffer,
  onDraft,
  title,
  fallbackTitle,
}: Props) {
  const { t: tr, chinese, system } = usePreferences();
  const [items, setItems] = useState<Row[]>([]);
  const current: AgentKind = agents?.current ?? 'built-in';
  const currentProtocol = agents?.harnesses.find((h) => h.kind === current)?.protocol;
  const [queue, setQueue] = useState<MessageQueueState>({ items: [], canSteer: false });
  const [editingQueue, setEditingQueue] = useState(false);
  const [mode, setMode] = useState<SendMode>('queue');
  const [submitting, setSubmitting] = useState(false);
  const activeId = useRef<string | undefined>(undefined);
  const interrupting = useRef(false);
  const [undoing, setUndoing] = useState(false);
  /** Whether the person asked to see the turns before the last few, by the button or by scrolling to the top. */
  const [showEarlier, setShowEarlier] = useState(false);
  /** The log's height from its foot when the earlier turns were asked for, so what was in view stays where it was. */
  const fromFoot = useRef<number | null>(null);
  const showEarlierTurns = () => {
    const el = log.current;
    if (el) fromFoot.current = el.scrollHeight - el.scrollTop;
    setShowEarlier(true);
  };
  useLayoutEffect(() => {
    const el = log.current;
    if (!showEarlier || !el || fromFoot.current === null) return;
    el.scrollTop = el.scrollHeight - fromFoot.current;
    fromFoot.current = null;
  }, [showEarlier]);
  /** The film when the last message went, which the turn's end keeps. */
  const filmAtSend = useRef<FilmInfo | null>(null);
  /** An asset is being dragged over the composer, which says it will take it. */
  const [dropping, setDropping] = useState(false);
  /** The + menu is open. */
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (!adding) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.add-picker'))) setAdding(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && setAdding(false);
    addEventListener('pointerdown', close);
    addEventListener('keydown', escape);
    return () => {
      removeEventListener('pointerdown', close);
      removeEventListener('keydown', escape);
    };
  }, [adding]);
  /** The project's turns added up, from its usage log, for the header. */
  const [usage, setUsage] = useState<UsageTotals | null>(null);
  const refreshUsage = () =>
    window.studio.projectUsage().then(setUsage, (e) => setItems((items) => [...items, { kind: 'notice', text: reason(e), error: true }]));
  useEffect(() => void refreshUsage(), []);
  const [entry, setEntry] = useState(kept);
  const [returnedEntry, setReturnedEntry] = useState<ComposerDraft>();
  const draft = entry.text;
  const quotes = entry.quotes;
  const setDraft = (text: string) => setEntry({ text, quotes });
  const builtins = BUILTIN_COMMANDS.filter(c => !c.requiresPlaybook || linkedPlaybook);
  const [commands, setCommands] = useState<SkillCommand[] | null>(null);
  const [taskSkill, setTaskSkill] = useState<TaskCommand>();
  useEffect(() => {
    let revision = 0;
    const read = async () => {
      const request = ++revision;
      try {
        const next = await window.studio.skillCommands();
        if (request === revision) setCommands(next);
      } catch (error) {
        if (request !== revision) return;
        setCommands([]);
        setItems(rows => [...rows, { kind: 'notice', text: reason(error), error: true }]);
      }
    };
    void read();
    const stop = window.studio.onSettingsChanged(() => void read());
    return () => { revision++; stop(); };
  }, []);
  const taskId = entry.task && commandId(entry.task.key);
  const prefix = taskId ? `/${taskId} ` : '';
  const body = draft.slice(prefix.length);
  useEffect(() => {
    onDraft(entry);
  }, [entry]);
  /** The question (its tool id) the person chose to answer in their own words. */
  const [answeringOwn, setAnsweringOwn] = useState<string | null>(null);
  /** Asks the agent menu to open, from an error card's Use another agent. */
  const [agentMenu, setAgentMenu] = useState<{ target: MenuDetail } | null>(null);
  /** Whether the empty conversation shows the brief. */
  const [briefing, setBriefing] = useState(false);
  /** The @ being typed in the draft (where it starts, what follows it), while the picker is open; the match in hand. */
  const [mention, setMention] = useState<{
    start: number; query: string; sign: '@' | '/';
    domain?: { name: string; label: string; at: number };
  } | null>(null);
  const [pickAt, setPickAt] = useState(0);
  const files = useProjectFiles(mention?.sign === '@');
  /** The skills the conversation names (ADR 0065): the chips, sent with every message; and those the Studio holds as named. */
  const [chips, setChips] = useState<string[]>([]);
  const [heldSkills, setHeldSkills] = useState<string[]>([]);
  const library = useSkillLibrary();
  const matches = !mention
    ? []
    : mention.sign === '/'
      ? slashPicks(entry.task ? [] : builtins, entry.task ? [] : commands ?? [],
          chips.length >= 3 ? [] : skillPicks(library.skills ?? [], chips), mention.query, chinese, mention.domain?.name)
      : matchPicks(pickables(film, files.assets, files.motions, files.references), mention.query);
  function typedCommand(text: string, literal?: boolean) {
    if (entry.task || literal || !text.startsWith('/')) return;
    const parsed = commandDraft(text, [...BUILTIN_COMMANDS, ...(commands ?? [])]);
    if (!parsed.id) return;
    const task = resolveCommand(parsed.id, BUILTIN_COMMANDS, commands ?? [], (library.skills ?? []).map(s => s.name));
    return { id: parsed.id, task, complete: !!parsed.prefix, body: parsed.prefix ? parsed.body : '' } as const;
  }
  const typed = typedCommand(draft, entry.literal);
  const needsPlaybook = (id: string) => !linkedPlaybook && BUILTIN_COMMANDS.some(c => c.id === id && c.requiresPlaybook);
  const changed = tr('This command changed or is unavailable. Select a command again.');
  const noPlaybook = tr('This command needs a project made from a playbook.');
  const problem = entry.task && commands && !commandAvailable(entry.task, builtins, commands)
    ? taskId && needsPlaybook(taskId) ? noPlaybook : changed
    : typed?.task === 'ambiguous' ? tr('Choose the source of this command from the list.')
    : typed && needsPlaybook(typed.id) ? noPlaybook : null;
  function backToGroups() {
    if (!mention?.domain) return;
    setPickAt(mention.domain.at);
    setMention({ ...mention, domain: undefined });
  }
  function pick(chosen: Pickable) {
    if (!mention) return;
    if ('domain' in chosen) {
      setMention({ ...mention, domain: { name: chosen.domain, label: chosen.label, at: matches.indexOf(chosen) } });
      setPickAt(0);
      return;
    }
    const rest = typed?.id === mention.query && mention.start === 0 ? typed.body
      : body.slice(0, mention.start) + body.slice(mention.start + 1 + mention.query.length);
    if ('task' in chosen) setEntry({ quotes, text: '/' + chosen.skill + ' ' + rest, task: chosen.task });
    else {
      setEntry({ ...entry, text: prefix + rest });
      if ('ref' in chosen) onReference(chosen.ref);
      else setChips(current => current.includes(chosen.skill) || current.length >= 3 ? current : [...current, chosen.skill]);
    }
    setMention(null);
    composer.current?.focus();
  }
  /** Why a chip's skill cannot be sent: not among the person's skills any more, or broken. */
  const chipProblem = (name: string): string | null => {
    if (!library.skills) return null;
    const found = library.skills.find((s) => s.name === name);
    return !found ? tr('Not among your skills any more.') : found.broken ?? null;
  };
  /** Opens the picker from its button: an @ where the caret is, as if typed. */
  function startMention() {
    const field = composer.current;
    const draft = body;
    const at = field?.selectionStart ?? draft.length;
    const spaced = at > 0 && !/\s/.test(draft[at - 1]!) ? ' @' : '@';
    const next = draft.slice(0, at) + spaced + draft.slice(at);
    setEntry({ ...entry, text: prefix + next });
    setMention({ start: at + spaced.length - 1, query: '', sign: '@' });
    setPickAt(0);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(at + spaced.length, at + spaced.length);
    });
  }
  const [following, setFollowing] = useState(true);
  const [working, setWorking] = useState(false);
  /** The running turn is the person's Compress, with no message of theirs. */
  const [compressing, setCompressing] = useState(false);
  /** How full the model's context window is, as the conversation's latest turn last reported it. */
  const [context, setContext] = useState<Omit<Extract<AgentEvent, { type: 'context' }>, 'type'> | null>(null);
  const [elapsed, setElapsed] = useState(0);
  /** A call to one of the person's MCP servers under way, and what it last reported. */
  const [calling, setCalling] = useState<Extract<AgentEvent, { type: 'progress' }> | null>(null);
  /** What the agent is thinking now, its latest stretch only: gone once it speaks, calls a tool or ends the turn. */
  const [thought, setThought] = useState('');
  /** The agent asks its model again after a reply broke off (`retrying`), and why, until it next hears from it. */
  const [retrying, setRetrying] = useState<{ why?: string } | null>(null);
  // The message the agent offers to send next (`suggestion`), shown in the empty composer and taken with Tab or →.
  const [suggestion, setSuggestion] = useState('');
  // Where ↑ and ↓ are in the person's sent messages, and what they had written before they began.
  const recall = useRef<{ at: number; draft: ComposerDraft } | null>(null);
  useEffect(() => {
    if (!working) return;
    const start = Date.now();
    setRetrying(null);
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [working]);
  useEffect(() => onWorking(working), [working, onWorking]);
  const [shown, setShown] = useState<{ image: string; caption: string } | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const notes = useRef<(HTMLInputElement | null)[]>([]);
  // The selection goes with the message as a reference, unless it is one already or there is no room.
  const selectionRef = selection && !refs.some((r) => same(r, selection)) && refs.length < 8 ? selection : null;
  const sending = selectionRef ? [...refs, selectionRef] : refs;
  /** How many marks and references the next message carries. */
  const tray = marks.length + sending.length;
  const trayElement = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const last = trayElement.current?.querySelector<HTMLElement>('.reference-cards > li:last-child');
    if (last && focusRequest) last.scrollIntoView({ block: 'nearest' });
  }, [focusRequest]);

  useEffect(() => {
    if (noteRequest.n) notes.current[noteRequest.index]?.focus();
  }, [noteRequest]);

  useEffect(() => {
    if (focusRequest) composer.current?.focus();
  }, [focusRequest]);

  useEffect(() => {
    const field = composer.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(COMPOSER_MAX, field.scrollHeight)}px`;
  }, [draft]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && setShown(null);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [shown]);

  // Both direct and automatic starts draw one user row, before the workspace streams its first reply.
  function startTurn({ text, marks, refs, version, skills, task }: MessageDraft) {
    const shown: SentMark[] = marks.map(({ t, end, note }) => ({ t, ...(end !== undefined ? { end } : {}), note }));
    filmAtSend.current = film;
    setTaskSkill(task);
    setReturnedEntry(undefined);
    setWorking(true);
    setSuggestion('');
    setFollowing(true);
    setMode('queue');
    recall.current = null;
    const named = skills.filter(name => !heldSkills.includes(name));
    const removed = heldSkills.filter(name => !skills.includes(name));
    const skillsSaid = named.length || removed.length ? { skills: { ...(named.length ? { named } : {}), ...(removed.length ? { removed } : {}) } } : {};
    setItems(rows => [...rows, { kind: 'user', text, at: Date.now(), marks: shown, refs, version, ...skillsSaid }]);
    setHeldSkills(skills);
  }
  const workspaceLabels = useWorkspaceLabels();
  const receiveWorkspace = useEffectEvent((request: WorkspaceRequest) => onWorkspaceRequest(request, false));
  const queuedStart = useEffectEvent((item: QueuedMessage) => {
    startTurn(item);
  });
  function notice(error: unknown) {
    setItems(rows => [...rows, { kind: 'notice', text: reason(error), error: true }]);
  }
  useEffect(() => {
    let live = true;
    let events = 0;
    let queueUpdates = 0;
    const stopQueue = window.studio.onMessageQueue(state => {
      queueUpdates++;
      setQueue(state);
      if (activeId.current === state.active?.id) return;
      events++;
      activeId.current = state.active?.id;
      if (state.active) queuedStart(state.active);
      else {
        setWorking(false);
        void refreshUsage();
        // A rejected start was put back in the queue and never became a conversation item.
        if (state.error) {
          const revision = events;
          window.studio.conversation().then(result => {
            if (live && events === revision) {
              setItems(result.items);
              setSuggestion(result.suggestion ?? '');
            }
          }, notice);
        }
      }
    });
    window.studio.messageQueue().then(state => {
      if (!live || queueUpdates) return;
      // A remounted editor reads an already active message from conversation(), not twice.
      activeId.current = state.active?.id;
      setQueue(state);
    }, notice);
    const stop = window.studio.onAgentEvent((event) => {
      events++;
      if (event.type === 'workspace-request') receiveWorkspace(event.request);
      if (event.type === 'retrying') {
        setRetrying({ ...(event.why ? { why: event.why } : {}) });
        return;
      }
      setRetrying(null);
      if (event.type === 'thinking') {
        setThought((was) => (was + event.text).slice(-THOUGHT_KEPT));
        return;
      }
      if (event.type === 'builtin-task') {
        setTaskSkill(builtinTask(event.id));
        return;
      }
      if (event.type === 'suggestion') {
        setSuggestion(event.text);
        return;
      }
      if (event.type === 'text' || event.type === 'tool' || event.type === 'end') setThought('');
      const before = filmAtSend.current;
      setItems((current) => apply(current, event, before));
      if (event.type === 'end') {
        setMode('queue');
        setWorking(false);
        setCalling(null);
      }
      if (event.type === 'progress') setCalling(event.label ? event : null);
      if (event.type === 'context') setContext({ used: event.used, window: event.window });
      // What the model last read is no longer what it holds; the next call says how full it is.
      if (event.type === 'marker' && event.marker === 'compacted') setContext(null);
    });
    window.studio.conversation().then(
      ({ items, running, skills, suggestion }) => {
        if (!live || events > 0) return;
        setItems(items);
        if (!running) setSuggestion(suggestion ?? '');
        setChips(skills);
        setHeldSkills(skills);
        // A turn already running (this panel drawn again while it ran) is taken up here, until its end event.
        if (running) setWorking(true);
      },
      (e) => {
        if (live) setItems((current) => [...current, { kind: 'notice', text: reason(e), error: true }]);
      },
    );
    return () => {
      live = false;
      stop();
      stopQueue();
    };
  }, []);

  useEffect(() => {
    if (following) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [items, following]);

  // What the last turn changed: the film when its message went against the film the preview has now.
  const lastTurn = [...items].reverse().find((item) => item.kind === 'turn');
  const lastChanges = lastTurn?.kind === 'turn' && lastTurn.before && film ? filmChanges(lastTurn.before, film) : [];
  const lastKeys = lastChanges.map((c) => changeKey(c.ref)).join('|');
  useEffect(() => {
    if (lastKeys && !working) onFresh(lastKeys.split('|'));
  }, [lastKeys, working]);

  // The brief waits in the composer, where the person sees it, and goes by itself once the agent and the film are ready.
  useEffect(() => {
    if (brief) setEntry(current => current.text ? current : { ...current, text: brief, literal: true });
  }, [brief]);
  useEffect(() => {
    if (brief && ready && !disabled && !working && version > 0) void sendText(brief, [], refs);
  }, [brief, ready, disabled, working, version, refs]);

  const stale = (item: QueuedMessage) => !!item.task && !!commands && !commandAvailable(item.task, builtins, commands);
  const canSteer = queue.canSteer && !compressing && !entry.task && !typed?.task && !tray &&
    chips.length === heldSkills.length && chips.every((name, i) => name === heldSkills[i]);
  const sendMode = mode === 'steer' && !canSteer ? 'queue' : mode;
  const latest = useRef({ draft, version, tray, quotes });
  useLayoutEffect(() => { latest.current = { draft, version, tray, quotes }; }, [draft, version, tray, quotes]);
  const hasMessage = !!(draft.trim() || tray || quotes?.length);
  useEffect(() => { if (!hasMessage) setMode('queue'); }, [hasMessage]);
  const canSubmit = ready && !disabled && !submitting && !editingQueue && hasMessage;

  function showSteered(text: string) {
    setItems(rows => [...rows, { kind: 'user', text, at: Date.now(), marks: [], steered: true }]);
    setFollowing(true);
  }

  async function send(event?: FormEvent, interrupt = false, retry = false) {
    event?.preventDefault();
    if (typed?.task === 'ambiguous') {
      setMention({ start: 0, query: typed.id, sign: '/' });
      setPickAt(-1);
      composer.current?.focus();
      return;
    }
    if (problem || (typed && !library.skills) || ((typed || entry.task) && !commands)) return;
    const original = typed?.task ? { task: typed.task, text: `/${typed.id} ${typed.body}`, quotes } : entry;
    const task = original.task;
    const excerpts = quotes?.map(({ heading, text }) => `${tr('Playbook excerpt: {0}', { 0: heading })}\n${text.replace(/^/gm, '> ')}`) ?? [];
    const text = excerpts.length ? [original.text.trim(), ...excerpts].filter(Boolean).join('\n\n') : original.text;
    setMention(null);
    if (!canSubmit) return;
    if (!working && (!queue.items.length || pendingAsk || retry)) {
      await sendText(text, marks, sending, task ?? continuing, chips, original);
      return;
    }
    const action = !working ? 'queue' : interrupt ? 'interrupt' : sendMode;
    const message: MessageDraft = { text, task, literal: entry.literal, marks, refs: sending, version, skills: chips };
    setSubmitting(true);
    try {
      if (action === 'steer' && await window.studio.steerAgent(text.trim())) {
        showSteered(text.trim());
      } else {
        if (action === 'interrupt') interrupting.current = true;
        await window.studio.changeQueue({ type: action === 'interrupt' ? 'interrupt' : 'add', message });
        if (action === 'steer') setItems(rows => [...rows, { kind: 'notice', error: false, text: 'Queued instead: the agent could not take this message mid-turn.' }]);
        onSent(marks, sending);
      }
      setMode('queue');
      setEntry(current => current === entry ? { text: '' } : current);
      recall.current = null;
    } catch (error) {
      interrupting.current = false;
      notice(error);
    } finally { setSubmitting(false); }
  }

  async function sendText(text: string, sent: Mark[], refsSent: Reference[], skill?: TaskCommand, sentChips = chips, original?: ComposerDraft) {
    if (working || !ready || disabled) return;
    if (skill && !commandAvailable(skill, builtins, commands ?? [])) {
      setItems(rows => [...rows, { kind: 'notice', text: changed, error: true }]);
      return;
    }
    text = text.trim();
    if (brief) onBriefTaken();
    interrupting.current = false;
    startTurn({ text, marks: sent, refs: refsSent, version, skills: sentChips, task: skill });
    onSent(sent, refsSent);
    if (original || (brief && draft.trim() === text)) {
      setEntry(current => current !== entry ? current : original ? { text: '' } : { text: '', quotes });
    }
    const giveBack = () => {
      if (interrupting.current || activeId.current || latest.current.draft || latest.current.tray || latest.current.quotes?.length) return;
      setTaskSkill(undefined);
      const returned = original ?? (skill ? { text: `/${commandId(skill.key)} ${text}`, task: skill } : { text, literal: true });
      setReturnedEntry(returned);
      setEntry(current => current.text ? current : returned);
      if (version === latest.current.version) onRestore(sent, refsSent, version);
      else onRestore([], refsSent.filter(ref => !ofPicture(ref)), latest.current.version);
    };
    try {
      const outcome = await window.studio.sendMessage(text, sent, refsSent, version, sentChips, skill?.key);
      if (!outcome.ok) giveBack();
      void refreshUsage();
      return outcome.ok;
    } catch (e) {
      giveBack();
      setHeldSkills(heldSkills);
      try {
        const conversation = await window.studio.conversation();
        if (!activeId.current) setItems(conversation.items);
      } catch {
        /* Keep the visible conversation when the disk is unavailable. */
      }
      notice(e);
    } finally {
      if (!activeId.current) setWorking(false);
    }
  }

  /** The person's Compress: the agent compacts its conversation as a turn of its own, between turns. */
  async function compress() {
    if (working || !ready || disabled) return;
    setFollowing(true);
    setWorking(true);
    setCompressing(true);
    try {
      await window.studio.compactConversation();
      void refreshUsage();
    } catch (e) {
      setItems((current) => [...current, { kind: 'notice', text: reason(e), error: true }]);
    } finally {
      if (!activeId.current) setWorking(false);
      setCompressing(false);
    }
  }

  // Workspace actions use the same conversation, progress and error handling as a message from the composer.
  const prefill = (text: string) => {
    setDraft(text);
    requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelectionRange(text.length, text.length);
    });
  };
  useImperativeHandle(ref, () => ({
    send: (text: string) => void sendText(text, [], []),
    checklist: async (text: string, review: boolean) => !!(await sendText(text, [], [], review ? builtinTask('review') : undefined, [])),
    quotePlaybook: (heading, text) => {
      if (!text.trim()) return;
      if (asking && pendingAsk) setAnsweringOwn(pendingAsk.tool.id);
      setEntry(current => current.quotes?.some(q => q.heading === heading && q.text === text) ? current
        : { ...current, quotes: [...(current.quotes ?? []), { heading, text }] });
      setMention(null);
      requestAnimationFrame(() => composer.current?.focus());
    },
    updatePlaybook: () => {
      if (!linkedPlaybook) return notice(noPlaybook);
      if (!ready) return notice(tr('Connect an assistant before updating the playbook.'));
      if (working || disabled || submitting || pendingAsk || queue.items.length) return notice(tr('Finish the current conversation task before updating the playbook.'));
      void sendText(tr('Compare this film with its playbook. Propose reusable improvements for my review. Keep film-specific content out and leave this film unchanged.'), [], [], builtinTask('playbook-update'), []);
    },
    submit: () => void send(),
    prefill,
    ask: (text: string) => (working || !ready || disabled ? prefill(text) : void sendText(text, [], [])),
  }));

  const offered = suggestion && !draft && !quotes?.length && !working && !disabled ? suggestion : '';

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (mention && !event.nativeEvent.isComposing) {
      if (mention.domain && (event.key === 'ArrowLeft' || event.key === 'Backspace')) {
        event.preventDefault();
        backToGroups();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMention(null);
        return;
      }
      if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        setPickAt(at => event.key === 'ArrowDown' ? (at + 1) % matches.length : (Math.max(0, at) + matches.length - 1) % matches.length);
        return;
      }
      const current = matches[Math.min(pickAt, matches.length - 1)];
      if (current && (event.key === 'Enter' || event.key === 'Tab' || (event.key === 'ArrowRight' && 'domain' in current))) {
        event.preventDefault();
        pick(current);
        return;
      }
      if (event.key === 'Enter' && mention.sign === '/') {
        event.preventDefault();
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(undefined, working && (event.ctrlKey || event.metaKey));
      return;
    }
    if (mention || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    // The agent's suggestion, while the composer is empty: Tab or → takes it in to be read and sent, Escape sets it aside.
    if (offered && !event.shiftKey && (event.key === 'Tab' || event.key === 'ArrowRight')) {
      event.preventDefault();
      setDraft(suggestion);
      setSuggestion('');
      return;
    }
    if (offered && event.key === 'Escape') {
      event.preventDefault();
      setSuggestion('');
      return;
    }
    // ↑ on the first line goes to the start of the text, and from there back through what the person sent; ↓ on the
    // last goes to its end, and from there forward, past the newest to what they had been writing. A message brought
    // back puts the caret where the next press in that direction goes on.
    const field = event.currentTarget;
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && field.selectionStart === field.selectionEnd) {
      const sent = sentMessages(items);
      const caret = field.selectionStart;
      const show = (text: string, at: 'start' | 'end') => {
        setDraft(text);
        requestAnimationFrame(() => field.setSelectionRange(at === 'start' ? 0 : text.length, at === 'start' ? 0 : text.length));
      };
      if (event.key === 'ArrowUp' && !field.value.slice(0, caret).includes('\n')) {
        if (caret > 0) {
          event.preventDefault();
          field.setSelectionRange(0, 0);
          return;
        }
        const at = Math.min(recall.current?.at ?? sent.length, sent.length) - 1;
        if (at < 0) return;
        event.preventDefault();
        recall.current = { at, draft: recall.current?.draft ?? entry };
        show(sent[at]!, 'start');
        return;
      }
      if (event.key === 'ArrowDown' && recall.current && !field.value.slice(caret).includes('\n')) {
        event.preventDefault();
        if (caret < field.value.length) {
          field.setSelectionRange(field.value.length, field.value.length);
          return;
        }
        const at = recall.current.at + 1;
        if (at < sent.length) {
          recall.current = { ...recall.current, at };
          show(sent[at]!, 'end');
        } else {
          const restored = recall.current.draft;
          setEntry(restored);
          requestAnimationFrame(() => field.setSelectionRange(restored.text.length, restored.text.length));
          recall.current = null;
        }
        return;
      }
    }
  }

  async function undo(checkpoint: string) {
    if (working || undoing) return;
    setUndoing(true);
    try {
      const { text } = await window.studio.undoTurn(checkpoint);
      setSuggestion('');
      setItems((await window.studio.conversation()).items);
      // The message comes back to the composer, to change and send again.
      setEntry(current => current.text || current.quotes?.length ? current : { text });
      composer.current?.focus();
      onUndone();
    } catch (e) {
      setItems((current) => [...current, { kind: 'notice', text: reason(e), error: true }]);
    } finally {
      setUndoing(false);
    }
  }

  const drawn = blocks(items);
  /** Where the running turn's rows begin: its plan shows as the card in the progress row, not in the log. */
  const turnFrom = working ? turnStart(items) : items.length;
  const livePlan = items.slice(turnFrom).find((item) => item.kind === 'plan')?.plan;
  /** What the agent is doing now, from what it last reported: its words, a call under way, its plan's step, or thinking. */
  const lastTool = items.slice(turnFrom).findLast((item) => item.kind === 'tool');
  const activity = compressing
    ? tr("Compressing the conversation")
    : retrying
      ? tr("Reconnecting to the model")
    : items.length > turnFrom && items[items.length - 1]!.kind === 'assistant'
      ? tr("Writing")
      : lastTool && !lastTool.result
        ? system(lastTool.summary)
        : (livePlan?.steps.find((step) => step.status === 'active')?.text ?? tr("Thinking"));
  /** Where the person's last message is drawn: what follows it is the turn that runs while the agent works. */
  const lastAsked = drawn.findLastIndex((block) => block.kind === 'item' && block.item.kind === 'user');
  // The last turns are drawn whole; earlier ones wait behind a button.
  const asked = drawn.flatMap((block, b) => (block.kind === 'item' && block.item.kind === 'user' && !block.item.steered ? [b] : []));
  const firstShown = showEarlier || asked.length <= RECENT_TURNS ? 0 : asked[asked.length - RECENT_TURNS]!;
  const earlier = asked.filter((b) => b < firstShown).length;
  const failing = working ? failingRun(items) : null;
  /** The agent's question still waiting for its answer, whatever the agent said or did after asking it. */
  const liveQuestion = working && items.slice(turnFrom).find((row): row is Tool => row.kind === 'tool' && !!row.interview && !row.result);
  const unanswered = working ? undefined : openQuestion(items.filter(row => row.kind !== 'workspace-request'))?.id;
  const pendingAsk = (unanswered && drawn.find((block): block is Extract<typeof block, { kind: 'ask' }> => block.kind === 'ask' && block.tool.id === unanswered)) || null;
  /** Whether the person chose to write their own answer to it, which brings the composer back. */
  const continuing = pendingAsk ? taskSkill : undefined;
  const ownAnswer = !!pendingAsk && answeringOwn === pendingAsk.tool.id;
  /** The question's options stand in the composer's place, the conversation dimmed behind them. */
  const asking = !!pendingAsk && pendingAsk.tool.ask.options.length > 0 && !ownAnswer;
  const enqueuing = !!queue.items.length && !pendingAsk && !working;

  /** Whether there is anything for a reset to forget: a conversation with no reset as its last word. */
  const final = items.at(-1);
  const resettable = !!final && !(final.kind === 'marker' && final.marker === 'reset');

  async function reset() {
    try {
      await window.studio.resetConversation();
      setSuggestion('');
      // The main process keeps the items and adds the divider; the panel reads them back as they now stand.
      setItems((await window.studio.conversation()).items);
      setContext(null);
    } catch (e) {
      setItems((current) => [...current, { kind: 'notice', text: reason(e), error: true }]);
    }
  }

  return (
    <>
      <div className="head">
        <button type="button" className="icon-button" aria-label={tr("Hide assistant")} data-tip={tr("Hide assistant")} data-key="[" onClick={onHide}>
          <PanelLeftClose size={15} />
        </button>
        <h2 className="visually-hidden"><Translated text="Assistant" /></h2>
        {projectTask && <TaskRing task={projectTask} />}
        <button
          type="button"
          className="icon-button"
          aria-label={tr("Follow the agent")}
          data-tip={tr("Follow the agent")}
          aria-pressed={followingAgent}
          onClick={() => onFollow(!followingAgent)}
        >
          <ScanEye size={15} />
        </button>
        <span className="spacer" />
        {/* The context the conversation fills, where the agent says how much its model holds; a bare count would read as
            the project's tokens beside it. Compress follows it, for an agent that compacts on request. */}
        {context?.window ? (
          <span className="context-meter">
            <span
              className="meter"
              role="meter"
              aria-label={tr("Context")}
              aria-valuemin={0}
              aria-valuemax={context.window}
              aria-valuenow={Math.min(context.used, context.window)}
              title={tr("Context: {0} of the {1} tokens the model holds ({2}%)", {0: context.used.toLocaleString('en'), 1: context.window.toLocaleString('en'), 2: Math.round((context.used / context.window) * 100)})}
            >
              <span className={context.used / context.window >= 0.8 ? 'full' : undefined} style={{ width: `${Math.min(100, (context.used / context.window) * 100)}%` }} />
            </span>
            <span className="mono">
              {tokenCount(context.used)}/{tokenCount(context.window)}
            </span>
          </span>
        ) : null}
        {agents?.compact && items.some((item) => item.kind === 'user') && (
          <button
            type="button"
            className="icon-button"
            aria-label={tr("Compress")}
            data-tip={tr("Compress: a summary takes the place of the older turns in what the agent reads, freeing its context. The conversation here stays whole.")}
            disabled={working || !ready || !!disabled}
            onClick={() => void compress()}
          >
            <FoldVertical size={15} />
          </button>
        )}
        {/* An agent that reports no tokens (Kimi Code, Antigravity CLI) leaves nothing to count, not a zero. */}
        {usage && usage.turns > 0 && allTokens(usage) > 0 && (
          <span
            className="usage-total"
            title={tr("This project, {0} {1}: {2}{3}", {0: usage.turns, 1: usage.turns === 1 ? 'turn' : 'turns', 2: tokenParts(usage, tr), 3: `${usage.voicedCharacters ? tr(". Voiced {0} characters, {1} s of speech", {0: usage.voicedCharacters, 1: usage.voicedSeconds.toFixed(1)}) : ''}${usage.transcribedSeconds ? tr(". Transcribed {0} s of takes", {0: usage.transcribedSeconds.toFixed(1)}) : ''}`})}
          >
            {tokenCount(allTokens(usage))} {tr("tokens")}
          </span>
        )}

        <button
          type="button"
          className="icon-button"
          aria-label={tr("Reset")}
          data-tip={tr("Reset: the agent starts afresh, remembering nothing said above. The conversation here stays.")}
          onClick={reset}
          disabled={working || !resettable}
        >
          <ListRestart size={15} />
        </button>
      </div>
      <div
        className={`log${asking ? ' dimmed' : ''}`}
        ref={log}
        aria-live="polite"
        onScroll={(event) => {
          const el = event.currentTarget;
          setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 64);
          // Scrolled to the top, the earlier turns come in above, so scrolling goes on into them.
          if (el.scrollTop < 8 && !showEarlier && earlier > 0) showEarlierTurns();
        }}
      >
        {items.length === 0 && (
          <div className="starts">
            <h3>{tr("What should this film do?")}</h3>
            {!ready && (
              <p className="note">
                {tr("First,")}{' '}
                <button type="button" className="link" onClick={() => onSettings()}>
                  {tr("set up a model")}
                </button>
                {tr(", or pick your own agent above.")}
              </p>
            )}
            <div className="start-grid">
              {STARTS.map((start) => (
                <button
                  key={tr(start.title)}
                  type="button"
                  className={`start${start.draft === undefined && !start.panel && briefing ? ' selected' : ''}`}
                  onClick={() => {
                    if (start.panel) return onOpenPanel(start.panel);
                    if (start.draft === undefined) return setBriefing(!briefing);
                    setDraft(tr(start.draft));
                    requestAnimationFrame(() => {
                      composer.current?.focus();
                      composer.current?.setSelectionRange(start.draft!.length, start.draft!.length);
                    });
                  }}
                >
                  <strong>{tr(start.title)}</strong>
                  <span>{tr(start.line)}</span>
                </button>
              ))}
            </div>
            {briefing && (
              <Brief
                onUse={(text) => {
                  setDraft(text);
                  setBriefing(false);
                  composer.current?.focus();
                }}
              />
            )}
            <p className="hint point-hint">
              {tr("Point at the picture:")} <kbd>C</kbd> {tr("picks a thing on it, and a drag along the timeline's Marks row marks a stretch. @ in the box points at a scene, a layer, a line, an asset or a motion.")}
            </p>
          </div>
        )}
        {earlier > 0 && (
          <button type="button" className="button earlier-turns" onClick={showEarlierTurns}>
            {tr(earlier === 1 ? "Show {0} earlier turn" : "Show {0} earlier turns", { 0: earlier })}
          </button>
        )}
        {drawn.map((block, b) => {
          if (b < firstShown) return null;
          if (block.kind === 'work')
            return (
              <Work
                key={block.tools[0]!.id}
                steps={block.steps}
                tools={block.tools}
                live={working && b > lastAsked}
                onStill={(tool) => {
                  if (tool.at !== undefined) onSeek(tool.at);
                  setShown({ image: tool.result!.image!, caption: tool.result!.text });
                }}
              />
            );
          if (block.kind === 'ask') {
            // Answered by the person's next message; until then its options take the composer's place.
            const reply = drawn.slice(b + 1).find((next) => next.kind === 'item' && next.item.kind === 'user');
            return (
              <div key={block.tool.id} className="ask-card" role="group" aria-label={tr("The agent asks")}>
                <span className="eyebrow">{tr("The agent asks")}</span>
                <p>{block.tool.ask.question}</p>
                {reply?.kind === 'item' && reply.item.kind === 'user' ? (
                  <small>{tr("Answered:")} {reply.item.text}</small>
                ) : (
                  block === pendingAsk && <small>{ownAnswer ? tr("Write your answer below.") : tr("Answer below.")}</small>
                )}
              </div>
            );
          }
          const { item, index: i } = block;
          if (item.kind === 'plan') return i < turnFrom ? <PlanCard key={i} plan={item.plan} /> : null;
          if (item.kind === 'marker') return <Marker key={i} item={item} />;
          if (item.kind === 'title-proposal')
            return <TitleCard key={i} item={item} current={title} fallbackTitle={fallbackTitle} onError={(e) => setItems((items) => [...items, { kind: 'notice', text: reason(e), error: true }])} />;
          if (item.kind === 'title')
            return <TitleMarker key={i} item={item} current={title} onError={(e) => setItems((items) => [...items, { kind: 'notice', text: reason(e), error: true }])} />;
          if (item.kind === 'playbook-draft') return <DraftCard key={i} item={item} />;
          if (item.kind === 'skill-draft') return <SkillDraftCard key={i} item={item} />;
          if (item.kind === 'turn') {
            // What this turn changed: the film when its message went against the film when the next one went, or now.
            const nextTurn = items.slice(i + 1).find((row) => row.kind === 'turn');
            const after = nextTurn?.kind === 'turn' ? nextTurn.before : film;
            const changes = item.before && after ? filmChanges(item.before, after) : [];
            const latest = item === lastTurn;
            // Only the last turn can be undone from here, and not while another is changing the film: History has the rest.
            const undoable = latest && !working && item.checkpoint;
            // Every turn says what it took; one that changed nothing and cannot be undone says only that.
            if ((latest && working) || (!changes.length && !undoable && !item.usage)) return null;
            const { answer, check } = turnFacts(items, i);
            // The film's length, where the turn changed it.
            const longer = item.before && after && Math.abs(after.seconds - item.before.seconds) >= 0.05 ? after.seconds - item.before.seconds : 0;
            return (
              <div key={`turn-${i}`} className={`turn-card ${item.outcome}`}>
                <div className="turn-head">
                <div className="turn-line">
                  {item.outcome === 'done' ? <Check size={13} className="turn-mark" /> : item.outcome === 'stopped' ? <Square size={11} className="turn-mark" /> : <X size={13} className="turn-mark" />}
                  <strong>{item.outcome === 'done' ? tr("Done") : item.outcome === 'stopped' ? tr("Stopped") : tr("Failed")}</strong>
                  {item.usage && allTokens(item.usage) > 0 && (
                    <span className="turn-took" title={tokenParts(item.usage, tr)}>
                      {tokenCount(allTokens(item.usage))} {tr("tokens")}
                    </span>
                  )}
                  {!!item.files && <span>{item.files === 1 ? tr("1 file") : tr("{0} files", {0: item.files})}</span>}
                  {check !== undefined && (
                    <span className={check ? 'pass' : 'fail'}>{check ? tr("✓ Check: no problems") : tr("✕ Check: problems left")}</span>
                  )}
                  {longer !== 0 && after && (
                    <span>
                      {tr("film")} {after.seconds.toFixed(1)} {tr('s')} ({longer > 0 ? '+' : '−'}
                      {Math.abs(longer).toFixed(1)})
                    </span>
                  )}
                </div>
                {(undoable || answer) && (
                  <div className="turn-actions">
                    {undoable && (
                      <button
                        type="button"
                        className="quiet"
                        disabled={working || undoing}
                        data-tip={tr("Put the files back as they were before this turn, take the turn out of the conversation, and put your message back to change. History can undo this too.")}
                        onClick={() => void undo(item.checkpoint!)}
                      >
                        <RotateCcw size={12} />
                        {tr("Go back to before this")}
                      </button>
                    )}
                    {answer && <CopyButton text={answer} />}
                  </div>
                )}
                </div>
                {/* What the turn changed, as one line to open: each change a chip that selects it, under it. */}
                {changes.length > 0 && (
                  <details className="turn-changes-box">
                    <summary>
                      <ChevronRight size={12} aria-hidden="true" />
                      {tr("Changed {0}", { 0: changeLine(changes, tr) })}
                    </summary>
                    <div className="turn-changes">
                      {changes.slice(0, 30).map((change, n) => (
                        <button
                          key={n}
                          type="button"
                          className={`change ${change.change}`}
                          title={`${tr(change.ref.kind)} · ${change.ref.label}`}
                          disabled={change.change === 'removed'}
                          onClick={() => onSelect(change.ref)}
                        >
                          {tr(change.ref.kind)} · {change.ref.label}
                        </button>
                      ))}
                      {changes.length > 30 && <span className="note">{tr("and {0} more", { 0: changes.length - 30 })}</span>}
                    </div>
                  </details>
                )}
              </div>
            );
          }
          if (item.kind === 'assistant')
            return (
              <div key={i} className="message assistant">
                <Markdown source={item.text} />
              </div>
            );
          if (item.kind === 'workspace-request') {
            const { request } = item;
            return (
              <div key={i} className="approval-card">
                {request.participation && <div className="approval-head"><Translated text="Your input is needed" /></div>}
                {request.message && <p className="approval-reason">{request.message}</p>}
                <button type="button" className="button" onClick={() => onWorkspaceRequest(request, true)}>
                  {tr("Open {0}", { 0: workspaceLabels[request.workspace] })}
                  <ChevronRight size={14} />
                </button>
              </div>
            );
          }
          if (item.kind === 'approval')
            return (
              <ApprovalCard
                key={item.approval.id}
                item={item}
                working={working}
                onError={(text) => setItems((items) => [...items, { kind: 'notice', text, error: true }])}
              />
            );
          if (item.kind === 'notice' && item.error) {
            // Only the last turn's failure offers what to do (its outcome card may follow); an earlier one is history.
            // What the Studio could not keep after a finished turn is followed by that turn's row: no model or agent to fix.
            const next = items[i + 1];
            const last = !working && items.slice(i + 1).every((row) => row.kind === 'turn') && !(next?.kind === 'turn' && next.outcome !== 'failed');
            const returned = last && entry === returnedEntry && draft.trim() !== '';
            if (item.limit || (!item.need && isRateLimit(item.text))) {
              const limit = item.limit;
              const choice = current === 'built-in' ? active?.model : agents?.settings[current]?.model;
              const changed = !!limit && (current !== limit.agent || !!(limit.model && choice && choice !== limit.model));
              const original = last ? items.slice(0, i).findLast(row => row.kind === 'user') : undefined;
              const unchanged = original?.kind === 'user' && original.text === draft && !original.marks?.length && !original.refs?.length;
              const canRetry = returned && ready && !disabled && !editingQueue;
              return <RateLimitCard key={i} text={item.text} limit={limit} last={last} changed={changed} grok={(limit?.agent ?? current) === 'grok'}
                retry={canRetry ? () => void send(undefined, false, true) : undefined}
                schedule={!!limit?.canSchedule && !!choice && choice === limit.model && unchanged && !marks.length && !sending.length}
                switchModel={() => setAgentMenu({ target: current === 'built-in' ? (active ? {service: active.id} : null) : {agent: current} })} />;
            }
            const models = item.need !== undefined || current === 'built-in';
            return (
              <div key={i} className="error-card" role="alert">
                <p><SystemMessage text={item.text} error /></p>
                {returned && <small>{tr("Your message is back in the box below.")}</small>}
                {last && (
                  <div className="ask-options">
                    {models && (
                      <button type="button" className="button primary" onClick={() => onSettings(current === 'built-in' ? (active ? { provider: active.id } : undefined) : { agent: current })}>
                        {item.need === 'sign-in' && currentProtocol === 'codex-app-server' ? tr("Sign in") : item.need === 'cap' ? tr("Change the cap") : tr("Open Models")}
                      </button>
                    )}
                    {(item.need === 'sign-in' || item.need === 'setup') && (
                      <button type="button" className="button" onClick={() => setAgentMenu({ target: null })}>
                        {tr("Use another agent")}
                      </button>
                    )}
                    {returned && (
                      <button type="button" className={`button${models ? '' : ' primary'}`} disabled={!ready || disabled} onClick={() => void send(undefined, false, true)}>
                        {tr("Try again")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          }
          const said = (
            <p key={i} className={`message ${item.kind}`}>
                {item.kind === 'notice' ? <SystemMessage text={item.text} /> : item.text}
                {item.kind === 'user' &&
                  item.refs?.map((ref, n) => (
                    <span key={n} className="sent-ref" title={[ref.source, ref.detail ?? ref.path].filter(Boolean).join(' · ')}>
                      {tr(ref.kind)} · {ref.label}
                    </span>
                  ))}
                {item.kind === 'user' && item.marks.length > 0 && (
                  <span className="sent-marks">
                    {item.marks.map((mark, n) => (
                      <button
                        key={n}
                        type="button"
                        className="sent-mark"
                        title={mark.image ? tr("Open the frame sent, and go to {0}", {0: when(mark)}) : tr("Go to {0}", {0: when(mark)})}
                        onClick={() => {
                          onSeek(mark.t);
                          if (mark.image) setShown({ image: mark.image, caption: tr("Mark {0}{1}", {0: n + 1, 1: mark.note ? ` · ${mark.note}` : ''}) });
                        }}
                      >
                        {mark.image && <img src={mark.image} alt={tr("Mark {0}", {0: n + 1})} />}
                        <span className="number">{n + 1}</span>
                        <span className="sent-mark-text">
                          <small className="mono">{when(mark)}</small>
                          {mark.note && <span>{mark.note}</span>}
                        </span>
                      </button>
                    ))}
                  </span>
                )}
              </p>
          );
          if (item.kind !== 'user') return said;
          // The person's message, with when it was sent and its copy under it.
          return (
            <div key={i} className="user-message">
              {said}
              {item.skills && (
                <p className="sent-skills hint">
                  {[
                    item.skills.named?.length ? tr('Using {0}', { 0: item.skills.named.join(', ') }) : '',
                    item.skills.removed?.length ? tr('Stopped {0}', { 0: item.skills.removed.join(', ') }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              <div className="message-foot">
                {item.at !== undefined && <time dateTime={new Date(item.at).toISOString()}>{sentAt(item.at)}</time>}
                <CopyButton text={item.text} tip={tr("Copy the message")} bare />
              </div>
            </div>
          );
        })}
        {playbookOffer && !working && (
          <div className="book-offer" role="status">
            <strong><BookOpen size={15} />{tr('Make more films like this one')}</strong>
            <p className="note">{tr('The assistant will draft a playbook with your method and starting files. Review it before saving.')}</p>
            <div>
              <button type="button" className="quiet" onClick={playbookOffer.dismiss}>{tr('Not now')}</button>
              <button type="button" className="button" disabled={disabled} onClick={playbookOffer.create}>{tr('Draft a playbook')}</button>
            </div>
          </div>
        )}
        {working && (
          <div className="agent-progress" role="status">
            {livePlan && <PlanCard plan={livePlan} live />}
            <div className="agent-status">
              <Busy size={14} />
              <strong>{activity}</strong>
              <span className="mono">
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
              </span>
            </div>
            {/* Faded at the top only once it is long enough to have lines clipped away there. */}
            {retrying?.why && <p className="agent-waiting hint">{system(retrying.why)}</p>}
            {thought && <p className={`agent-thought${thought.length > 240 || thought.split('\n').length > 5 ? ' long' : ''}`}>{thought}</p>}
            {calling?.label && (
              <p className="mcp-progress">
                {calling.unit === 'bytes' ? tr('Downloading {0}', { 0: calling.label }) : tr('Waiting for {0}', { 0: calling.label })}
                {calling.unit === 'bytes'
                  ? ` · ${megabytes(calling.progress ?? 0)}${calling.total ? ` / ${megabytes(calling.total)} MB · ${Math.min(100, Math.round(((calling.progress ?? 0) / calling.total) * 100))}%` : ' MB'}`
                  : calling.total
                  ? calling.unit === 'frames'
                    ? ` · ${tr('{0} of {1} frames', { 0: calling.progress ?? 0, 1: calling.total })}`
                    : ` · ${Math.min(100, Math.round(((calling.progress ?? 0) / calling.total) * 100))}%`
                  : ''}
                {calling.message ? ` · ${calling.unit === 'bytes' || !calling.total ? system(calling.message) : calling.message}` : ''}
              </p>
            )}
            {failing && failing.times >= 3 && (
              <p className="warning">
                <AlertTriangle size={13} /> {failing.name} {tr("has failed")} {failing.times} {tr("times in a row. You can stop it and say what to try instead.")}
              </p>
            )}
          </div>
        )}
      </div>
      {!following && (
        <button type="button" className="latest-messages quiet" onClick={() => setFollowing(true)}>
          {tr("Back to latest ↓")}
        </button>
      )}
      {chips.length > 0 && (
        // The skills the conversation names (ADR 0065): sent with every message until removed here.
        <ul className="skill-chips" aria-label={tr('Skills this conversation names')}>
          {chips.map((name) => {
            const problem = chipProblem(name);
            const description = library.skills?.find((s) => s.name === name)?.description;
            return (
              <li key={name} className={problem ? 'skill-chip broken' : 'skill-chip'} data-skill={name} title={problem ? undefined : description}>
                <span className="mono">/{name}</span>
                {problem && <small><SystemMessage text={problem} error /></small>}
                <button type="button" aria-label={tr('Stop using {0}', { 0: name })} onClick={() => setChips((current) => current.filter((n) => n !== name))}>
                  <X size={12} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {addingFiles && <div className="attachment-progress" role="status">
        <Loader size={16} className="spin" />
        <span>{addingFiles.length === 1 ? tr('Preparing {0}…', {0: addingFiles[0]}) : addingFiles.length
          ? tr('Preparing {0} files…', {0: addingFiles.length}) : tr('Preparing attachments…')}</span>
      </div>}
      {tray > 0 && (
        <div ref={trayElement} className="tray" aria-label={tr("What the next message carries")}>
          <div className="tray-head">
            <span className="label">{tr("With the next message")}</span>
            <span className="mono">{tray}</span>
          </div>
      {sending.length > 0 && (
        <ul className="reference-cards" aria-label={tr("References for the next message")}>
          {sending.map((ref, i) => {
            const file = ref.kind === 'reference' && referenceFiles.find(item => item.id === ref.path && !item.missing);
            return <li key={file ? file.id : i} className={file ? 'attachment-card' : ref === selectionRef ? 'selection' : undefined}>
              {file ? <Attachment file={file} preview={onPreviewFile} /> : <button
                type="button"
                className="reference-locate"
                onClick={() => ref.time !== undefined && onSeek(ref.time)}
                title={ref.detail ?? ref.path ?? ref.label}
              >
                <span className="eyebrow">
                  {ref === selectionRef ? tr("Selected · ") : ''}
                  {tr(ref.kind)}
                  {ref.scene && (
                    <>
                      {' · '}
                      <span className="verbatim">{ref.scene}</span>
                    </>
                  )}
                </span>
                <strong>{ref.label}</strong>
                {ref.time !== undefined && <small className="mono">{timecode(ref.time)}</small>}
              </button>}
              <button
                type="button"
                className="icon-button"
                disabled={submitting}
                aria-label={tr("Remove reference {0}", {0: ref.label})}
                onClick={() => (ref === selectionRef ? onDropSelection() : onRemoveRef(i))}
              >
                <X size={12} />
              </button>
            </li>;
          })}
        </ul>
      )}
      {marks.length > 0 && (
        <ul className="mark-tray" aria-label={tr("Marks for the next message")} onPointerLeave={() => onLight(null)}>
          {marks.map((mark, i) => (
            <li key={i} onPointerEnter={() => onLight(i)} onFocus={() => onLight(i)}>
              <button type="button" className="mark-locate" title={tr("Go to {0}", {0: when(mark)})} onClick={() => onSeek(mark.t)}>
                <span className="number">{i + 1}</span>
                <span className="mark-what">
                  <small className="mono">{when(mark)}</small>
                  <strong>
                    {mark.element ? markLabel(mark) : tr(markLabel(mark))}
                    {mark.changes?.length ? ` · ${tr("{0} changes", {0: mark.changes.length})}` : ''}
                  </strong>
                </span>
              </button>
              <input
                ref={(field) => {
                  notes.current[i] = field;
                }}
                value={mark.note}
                maxLength={MARK_NOTE}
                disabled={submitting}
                aria-label={tr("What should change at mark {0}", {0: i + 1})}
                placeholder={tr("What should change here?")}
                onChange={(e) => onNoteMark(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    composer.current?.focus();
                  }
                }}
              />
              <button
                type="button"
                className="quiet mark-remove"
                disabled={submitting}
                aria-label={tr("Remove mark {0}", {0: i + 1})}
                onClick={() => onRemoveMark(i)}
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
        </div>
      )}
      {!queue.items.length && queue.error && <SystemMessage text={queue.error} error />}
      {queue.items.length > 0 && (
        <MessageQueue queue={queue} stale={stale} onEditing={setEditingQueue}
          working={working} heldSkills={heldSkills} onSteered={showSteered} onInterrupt={value => { interrupting.current = value; }}
          canResume={ready && !disabled && !pendingAsk && !submitting}
          agent={agents?.harnesses.find(h => h.kind === current)?.name ?? tr('Built-in agent')}
          takeBack={draft || quotes?.length || tray || submitting ? undefined : item => {
            setEntry({ text: item.text, task: item.task, literal: item.literal });
            setChips(item.skills);
            const staleFrame = item.staleFrame || version !== item.version;
            onRestore(staleFrame ? [] : item.marks, item.refs.filter(ref => !staleFrame || !ofPicture(ref)), item.version);
            composer.current?.focus();
          }} />
      )}
      {taskSkill && (working || pendingAsk) && (
        <div className="command-status" role="status">
          <span>/{commandId(taskSkill.key)}</span>
          {!working && <button type="button" onClick={() => {
            setTaskSkill(undefined);
            if (pendingAsk) setAnsweringOwn(pendingAsk.tool.id);
          }}>{tr('Exit command')}</button>}
        </div>
      )}
      {liveQuestion && <InterviewCard key={liveQuestion.id} id={liveQuestion.id} questions={liveQuestion.interview!} />}
      {asking && pendingAsk && (
        <div className="question-sheet" role="group" aria-label={tr("The agent asks")}>
          <span className="eyebrow">{tr("The agent asks")}</span>
          <p>{pendingAsk.tool.ask.question}</p>
          <div className="question-options">
            {pendingAsk.tool.ask.options.map((option, n) => (
              <button key={option} type="button" disabled={!ready || disabled} onClick={() => void sendText(option, [], [], continuing)}>
                <span>{option}</span>
                {n === 0 && <small>{tr("Recommended")}</small>}
              </button>
            ))}
            <button
              type="button"
              className="own"
              onClick={() => {
                setAnsweringOwn(pendingAsk.tool.id);
                requestAnimationFrame(() => composer.current?.focus());
              }}
            >
              <span>{tr("Something else…")}</span>
            </button>
          </div>
        </div>
      )}
      <form
        data-update-draft={!!(draft || quotes?.length || submitting || addingFiles || refs.length || marks.length)}
        className={`composer${dropping ? ' dropping' : ''}`}
        onSubmit={send}
        hidden={asking}
        onDragOver={(event) => {
          if (!carriesAsset(event) || disabled) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDropping(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(event) => {
          setDropping(false);
          const asset = droppedAsset(event);
          if (!asset || disabled) return;
          event.preventDefault();
          onDropAsset(assetReference(asset));
        }}
      >
        {!!quotes?.length && (
          <ul className="composer-quotes" aria-label={tr('Playbook excerpts')}>
            {quotes.map((quote, i) => (
              <li key={i}>
                <BookOpen size={14} />
                <details>
                  <summary>{quote.heading}</summary>
                  <p>{quote.text}</p>
                </details>
                <button type="button" className="icon-button" aria-label={tr('Remove excerpt from {0}', { 0: quote.heading })} onClick={() => {
                  setEntry(current => ({ ...current, quotes: current.quotes?.filter(q => q !== quote) }));
                  composer.current?.focus();
                }}><X size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        {taskId && <button type="button" className="command-chip" onClick={() => {
          setEntry({ quotes, text: body, literal: body.startsWith('/') });
          composer.current?.focus();
        }} aria-label={tr('Remove command {0}', { 0: taskId })}>/{taskId} <X size={12} /></button>}
        {problem && <p role="status" className="note">{problem}</p>}
        {mention && (
          <ReferencePicker
            matches={matches}
            active={Math.min(pickAt, matches.length - 1)}
            loading={mention.sign === '@' ? files.loading : !library.skills && !library.error}
            error={mention.sign === '@' ? files.error : library.error}
            onPick={pick}
            onHover={setPickAt}
            {...(mention.sign === '/'
              ? {
                  label: tr('Commands and skills'),
                  back: mention.domain ? { label: mention.domain.label, click: backToGroups } : undefined,
                  empty: needsPlaybook(mention.query) ? noPlaybook : chips.length >= 3 ? tr('At most three skills at once.') : tr('Nothing here by that name.'),
                }
              : {})}
          />
        )}
        <textarea
          ref={composer}
          value={body}
          rows={1}
          className={offered ? 'suggesting' : undefined}
          placeholder={
            offered ||
            (working
              ? tr('Write another message')
              : marks.length
                ? tr("Anything else? Refer to marks by number (1, 2…)")
                : tr("Ask for a film, or a change to this one"))
          }
          aria-label={tr("Message")}
          onChange={(e) => {
            setSuggestion('');
            const value = e.target.value;
            const pasted = ['insertFromPaste', 'insertFromDrop'].includes((e.nativeEvent as InputEvent).inputType);
            const literal = value.startsWith('/') && (pasted || !!entry.literal);
            let next = pasted ? null : mentionAt(value, e.target.selectionStart);
            const parsed = typedCommand(value, literal);
            if (parsed?.task === 'ambiguous') next = { start: 0, query: parsed.id, sign: '/' };
            if (commands && library.skills && parsed?.complete && parsed.task && parsed.task !== 'ambiguous' && !needsPlaybook(parsed.id)) {
              setEntry({ quotes, text: `/${parsed.id} ${parsed.body}`, task: parsed.task });
              next = mentionAt(parsed.body, Math.max(0, e.target.selectionStart - parsed.id.length - 2));
            } else setEntry({ quotes, text: prefix + value, task: entry.task, literal });
            setMention(next);
            setPickAt(parsed?.task === 'ambiguous' ? -1 : 0);
          }}
          onBlur={() => { setMention(null); }}
          onKeyDown={onKey}
          onPaste={(event) => {
            // Words paste as words; files alone (copied from the computer, or a screenshot) go to the next message.
            const files = [...event.clipboardData.files];
            if (!files.length || event.clipboardData.getData('text/plain') || disabled) return;
            event.preventDefault();
            onPasteFiles(files);
          }}
        />
        {offered && (
          <span className="composer-take" aria-hidden="true">
            <kbd>Tab</kbd>
          </span>
        )}
        <div className="composer-actions">
          {/* What can go with a message: a file from the computer, one of the project's, or a look from the library. */}
          <span className="add-picker">
            <button
              type="button"
              className="icon-button"
              aria-label={tr("Add to the message")}
              aria-haspopup="menu"
              aria-expanded={adding}
              data-tip={tr("Add files, assets or a motion")}
              disabled={disabled}
              onClick={() => setAdding(!adding)}
            >
              <Plus size={15} />
            </button>
            {adding && (
              <span className="menu add-menu" role="menu">
                {(
                  [
                    ['Add reference files…', 'Videos, images, fonts and audio from your computer', () => onAddReference()],
                    ['From the assets', 'Drag one onto the picture or the message', () => onOpenPanel('assets')],
                    ['From the motion library', 'A look from motionhub to apply', () => onOpenPanel('motions')],
                  ] as const
                ).map(([label, line, act]) => (
                  <button
                    key={label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAdding(false);
                      act();
                    }}
                  >
                    {tr(label)}
                    <span>{tr(line)}</span>
                  </button>
                ))}
              </span>
            )}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={tr("Point at a scene, layer, line, asset, motion or reference")}
            data-tip={tr("Point at something")}
            data-key="@"
            disabled={disabled}
            onPointerDown={(e) => e.preventDefault()}
            onClick={startMention}
          >
            <AtSign size={15} />
          </button>
          <span className="spacer" />
          {/* What the message goes to, beside the button that sends it. */}
          <AgentChip
            active={active}
            providers={providers}
            catalogue={catalogue}
            onPickModel={onPickModel}
            agents={agents}
            disabled={working || editingQueue || submitting}
            onUseAgent={onUseAgent}
            onRefreshAgents={onRefreshAgents}
            onAgentSettings={onAgentSettings}
            onSettings={onSettings}
            openRequest={agentMenu}
          />
          {working && (
            <button type="button" className="icon-button stop" data-action="stop" aria-label={tr('Stop')} data-tip={tr('Stop')}
              onClick={() => {
                interrupting.current = true;
                void window.studio.stopAgent().catch(error => { interrupting.current = false; notice(error); });
              }}>
              <Square size={11} fill="currentColor" />
            </button>
          )}
          {working ? hasMessage && (
            <SendPicker mode={sendMode} canSteer={canSteer} disabled={!canSubmit || !!problem}
              onChange={next => { setMode(next); composer.current?.focus(); }} />
          ) : (
            <button type="submit" data-action="send" aria-label={tr(enqueuing ? 'Queue message' : 'Send')}
              data-tip={tr(enqueuing ? 'Queue message' : 'Send')} data-key="Enter"
              className={tray && !enqueuing ? 'send with-tray' : 'send'} disabled={!canSubmit || !!problem}>
              {tray > 0 && !enqueuing && <span>{tr('Send')} {tray}</span>}
              {enqueuing ? <ListEnd size={16} /> : <ArrowUp size={16} />}
            </button>
          )}
        </div>
      </form>
      {shown && (
        <div className="dialog-backdrop dim" role="presentation" onClick={() => setShown(null)}>
          <figure className="lightbox" role="dialog" aria-modal="true" aria-label={tr("Still")} onClick={(e) => e.stopPropagation()}>
            <img src={shown.image} alt={shown.caption} />
            <figcaption>{shown.caption}</figcaption>
            <button type="button" className="icon-button" aria-label={tr("Close")} data-tip={tr("Close")} data-key="Esc" onClick={() => setShown(null)}>
              <X size={16} />
            </button>
          </figure>
        </div>
      )}
    </>
  );
}

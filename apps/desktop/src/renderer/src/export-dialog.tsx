import { SystemMessage, Translated, usePreferences } from './preferences';
import { Check, ChevronRight, Circle, Download, FolderOpen, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { EXPORT_STEPS, type ChecklistItem, type ExportProgress, type ExportStep, type FilmReview } from '../../shared/api';
import { EXPORT_PRESETS } from '../../shared/export-presets';
import { useEffect, useRef, useState } from 'react';
import { Dialog } from './dialog';
import { Select } from './select';
/** Where the dialog keeps the preset last exported with. */
const PRESET_KEY = 'oms.exportPreset';

export function ExportDialog({
  review,
  checking,
  stale,
  error,
  onCheck,
  onClose,
  onExport,
  onIssues,
}: {
  review: FilmReview | null;
  checking: boolean;
  stale: boolean;
  error: string;
  onCheck(): void;
  onClose(): void;
  /** Exports with the preset chosen, which the dialog remembers for the next export. */
  onExport(preset: string): void;
  onIssues(): void;
}) {
  const { t: tr } = usePreferences();
  const [preset, setPreset] = useState(() => {
    const kept = localStorage.getItem(PRESET_KEY);
    return EXPORT_PRESETS.some((p) => p.id === kept) ? kept! : 'original';
  });
  // The playbook's Checklist, each item with the agent's last check: the person ticks it; the export never waits on it.
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  useEffect(() => {
    window.studio.filmChecklist().then(
      (items) => {
        setChecklist(items);
        setTicked(new Set(items.flatMap((item, index) => (item.ok ? [index] : []))));
      },
      (e: unknown) => console.error('Reading the playbook’s checklist failed:', e),
    );
  }, []);
  // Only a check of this build that found an error holds the export back: while one runs, or after the film changed,
  // the export checks the film itself as the person chooses where to save it (workspace.ts, exportTo).
  const blocked = !!review && !stale && review.issues.some((i) => i.severity === 'error');
  const chosen = EXPORT_PRESETS.find((p) => p.id === preset) ?? EXPORT_PRESETS[0]!;
  // What the MP4's sound track holds: the export mixes the voiced lines with the <Sound>s (film/capture.ts).
  const sounds = review?.film?.sounds.length ?? 0;
  const narrated = !!review?.film?.narration.length;
  const kind = sounds === 1 ? 'sound' : 'sounds';
  // Until the check has read the film, its sound is not known: say so rather than "picture only".
  const audio = !review?.film
    ? tr("sound: checking…")
    : narrated
    ? sounds
      ? tr("AAC sound: the narration and {0} {1} mixed", {0: sounds, 1: kind})
      : tr("AAC sound: the narration")
    : sounds
      ? tr("AAC sound, {0} {1} mixed", {0: sounds, 1: kind})
      : tr("picture only");
  return (
    <Dialog label={tr("Export your film")} onClose={onClose} dismissible>
      <div className="panel-head">
        <h2>{tr("One last look.")}</h2>
        <button className="icon-button" aria-label={tr("Close export")} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <p className="export-lede">{tr("Your film, ready to leave the studio.")}</p>
      <div className="export-spec">
        <Download size={20} />
        <div>
          <strong>{tr("MP4 video")}</strong>
          <p>
            H.264 ·{' '}
            {audio}{' '}
            {tr("· original film size")}
          </p>
          {review?.film && review.film.scenes.some((scene) => scene.lines.length > 0) && (
            <p>
              {review.film.captions
                ? tr("Captions in the picture, and the lines in an .srt file beside it")
                : tr("The lines as subtitles: a track in the video and an .srt file beside it")}
            </p>
          )}
          {review?.film && (sounds > 0 || narrated) && (
            // The sound's loudness for where the film plays: most keep it as mixed, so it waits folded.
            <details className="export-preset">
              <summary>
                <ChevronRight size={12} />
                {tr("Sound loudness: {0}", {0: tr(chosen.name)})}
              </summary>
              <div>
                <span>{tr("Made for")}</span>
                <Select
                  aria-label={tr("Made for")}
                  value={preset}
                  options={EXPORT_PRESETS.map((p) => ({ value: p.id, label: p.loudness === null ? tr(p.name) : `${tr(p.name)} · ${p.loudness} LUFS` }))}
                  onValueChange={(value) => {
                    setPreset(value);
                    localStorage.setItem(PRESET_KEY, value);
                  }}
                />
              </div>
            </details>
          )}
          {review?.film && (
            <span className="mono">
              {review.film.width} × {review.film.height} · {review.film.fps} {tr('fps')} · {review.film.seconds.toFixed(1)} {tr("s")}
            </span>
          )}
        </div>
      </div>
      {checking ? (
        <p className="note working" role="status">
          <RefreshCw size={14} className="spin" />
          {tr("Checking the build and sampling your scenes…")}
        </p>
      ) : error ? (
        <p className="callout" role="alert">
          <SystemMessage text={error} error />
        </p>
      ) : stale ? (
        <p className="note">{tr("The film changed since its check: the export checks it again.")}</p>
      ) : (
        review && (
          <div className="export-check">
            <Check size={14} />
            <p>
              {blocked ? tr("Some issues need attention before export.") : tr("{0} sampled frames draw successfully.", {0: review.checkedFrames})} {tr("Play the film to review the full motion.")}
            </p>
          </div>
        )
      )}
      {checklist.length > 0 && (
        <div className="export-checklist">
          <strong>{tr("The playbook's checklist")}</strong>
          {checklist.map((item, index) => (
            <label key={index}>
              <input
                type="checkbox"
                checked={ticked.has(index)}
                onChange={(event) =>
                  setTicked((was) => {
                    const next = new Set(was);
                    if (event.target.checked) next.add(index);
                    else next.delete(index);
                    return next;
                  })
                }
              />
              <span>
                <span className="verbatim">{item.item}</span>
                {item.ok !== undefined && (
                  <span className="note">
                    {' · '}
                    {item.ok ? tr("the agent found it met") : tr("the agent found it not met")}
                    {item.note ? <span className="verbatim">{`: ${item.note}`}</span> : null}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="dialog-actions">
        <button className="button" onClick={onClose}>
          {tr("Keep creating")}
        </button>
        {error && !checking ? (
          <button className="button" onClick={onCheck}>
            <Translated text="Check again" />
          </button>
        ) : blocked ? (
          <button className="button primary" onClick={onIssues}>
            {tr("Review issues")}
          </button>
        ) : (
          // A film with no sound ignores the preset (capture.ts): the one kept is passed whatever the check has read.
          <button className="button accent" onClick={() => onExport(preset)}>
            <Download size={14} />
            {tr("Choose where to save")}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** Each step of an export as the dialog names it. */
const STEP_NAMES: Record<ExportStep, string> = {
  check: 'Check the film',
  clips: 'Prepare the clips',
  open: 'Start the renderers',
  draw: 'Draw the frames',
  join: 'Join the segments',
  sound: 'Mix the sound and finish',
};

/**
 * The running export, over the whole window until it ends: nothing else can be done meanwhile but cancelling it. Each
 * step with what it took, the frames drawn and their rate, the time left, and at its end the file written or why it
 * failed. An export the agent started shows here too.
 */
export function ExportProgressDialog({
  progress,
  onCancel,
  onShow,
  onClose,
}: {
  progress: ExportProgress;
  onCancel(): void;
  onShow(): void;
  onClose(): void;
}) {
  const { t: tr } = usePreferences();
  const ended = progress.ended;
  const failed = !!ended && 'error' in ended;
  // The clock runs between reports: from the seconds of the last one, as it arrived.
  const heard = useRef({ seconds: progress.seconds, at: Date.now() });
  heard.current = heard.current.seconds === progress.seconds ? heard.current : { seconds: progress.seconds, at: Date.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    if (ended) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [ended]);
  const elapsed = ended ? progress.seconds : heard.current.seconds + (Date.now() - heard.current.at) / 1000;
  /** A time as the dialog says it: seconds, or minutes and seconds. */
  const clock = (seconds: number) => {
    const whole = Math.max(0, Math.round(seconds));
    return whole < 60 ? tr('{0} s', { 0: whole }) : tr('{0} min {1} s', { 0: Math.floor(whole / 60), 1: whole % 60 });
  };
  // The check is a step only where the export ran one.
  const steps = EXPORT_STEPS.filter((step) => step !== 'check' || progress.took.check !== undefined || progress.step === 'check');
  const at = EXPORT_STEPS.indexOf(progress.step);
  const state = (step: ExportStep) =>
    step === progress.step ? (failed ? 'failed' : ended ? 'done' : 'running') : EXPORT_STEPS.indexOf(step) < at ? 'done' : 'waiting';
  const frames = progress.frames;
  const left =
    progress.left !== undefined
      ? tr('About {0} left', { 0: clock(progress.left) })
      : at <= EXPORT_STEPS.indexOf('draw')
        ? tr('Reckoning the time left…')
        : tr('Finishing…');
  return (
    <Dialog label={tr('Exporting your film')} onClose={onClose} dismissible={!!ended}>
      <div className="panel-head">
        <h2>{failed ? tr('The export stopped') : ended ? tr('Your film is exported') : tr('Exporting your film')}</h2>
      </div>
      {!failed && (
        <div className="export-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.done * 100)}>
          <div className="export-bar">
            <span style={{ width: `${progress.done * 100}%` }} />
          </div>
          <p className="mono">
            <span>{Math.round(progress.done * 100)}%</span>
            <span>{ended ? tr('in {0}', { 0: clock(elapsed) }) : `${left} · ${tr('{0} elapsed', { 0: clock(elapsed) })}`}</span>
          </p>
        </div>
      )}
      <ol className="export-steps">
        {steps.map((step) => {
          const now = state(step);
          return (
            <li key={step} className={now}>
              {now === 'done' ? <Check size={14} /> : now === 'running' ? <RefreshCw size={14} className="spin" /> : now === 'failed' ? <TriangleAlert size={14} /> : <Circle size={14} />}
              <span>{tr(STEP_NAMES[step])}</span>
              <span className="mono">
                {step === 'draw' && frames && (now === 'running' || now === 'failed')
                  ? tr('{0} of {1} frames · {2} a second · {3} at once', { 0: frames.drawn, 1: frames.of, 2: frames.perSecond, 3: frames.stages })
                  : progress.took[step] !== undefined && now === 'done'
                    ? clock(progress.took[step]!)
                    : ''}
              </span>
            </li>
          );
        })}
      </ol>
      {progress.redrawn > 0 && (
        <p className="note">{tr("Chrome's GPU crashed {0} times; the frames it was drawing were drawn again in a new one.", { 0: progress.redrawn })}</p>
      )}
      {ended && 'error' in ended && (
        <p className="callout" role="alert">
          <SystemMessage text={ended.error} error />
        </p>
      )}
      {ended && 'file' in ended && (
        <p className="note">
          <span className="verbatim">{ended.file.split(/[/\\]/).pop()}</span>
          {' · '}
          {ended.gpu ? tr('drawn on the GPU ({0})', { 0: ended.renderer }) : tr('drawn on the CPU ({0})', { 0: ended.renderer })}
        </p>
      )}
      <div className="dialog-actions">
        {!ended ? (
          <button className="button" onClick={onCancel}>
            <X size={14} />
            {tr('Cancel the export')}
          </button>
        ) : (
          <>
            {'file' in ended && (
              <button className="button" onClick={onShow}>
                <FolderOpen size={14} />
                {tr('Show in folder')}
              </button>
            )}
            <button className="button primary" onClick={onClose}>
              {tr('Close')}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

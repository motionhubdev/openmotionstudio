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
  version,
  canAsk,
  onChecklist,
  error,
  onCheck,
  onClose,
  onExport,
  onIssues,
}: {
  review: FilmReview | null;
  checking: boolean;
  stale: boolean;
  version?: number;
  canAsk: boolean;
  onChecklist(selected: string[]): void;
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
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [readFailed, setReadFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setChecklist([]);
    setReadFailed(false);
    setSelected(new Set());
    window.studio.filmChecklist().then(
      (items) => { if (live) setChecklist(items); },
      (e: unknown) => {
        console.error('Reading the playbook’s checklist failed:', e);
        if (live) setReadFailed(true);
      },
    );
    return () => { live = false; };
  }, [version]);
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
      {readFailed && <p role="alert" className="note">{tr('Could not load the checklist. Reopen export to try again.')}</p>}
      {checklist.length > 0 && (
        <div className="export-checklist">
          <div className="checklist-heading">
            <strong>{tr('Agent checklist')}</strong>
            <button className="button" disabled={!canAsk} onClick={() => onChecklist([])}>
              {tr('Check without editing')}
            </button>
          </div>
          {checklist.map(({ item, ok, note }, index) => {
            const status = ok ? tr('Passed') : ok === false ? tr('Needs attention') : tr('Not checked');
            const Icon = ok ? Check : ok === false ? TriangleAlert : Circle;
            const chosen = selected.has(index);
            return (
              <div className="checklist-item" key={index}>
                <span className={ok ? 'passed' : ok === false ? 'attention' : ''}>
                  <Icon size={15} aria-hidden="true" />{status}
                </span>
                <div className="verbatim">{item}{note && <div className="note">{note}</div>}</div>
                <button type="button" aria-pressed={chosen} aria-label={tr('Select for improvement: {0}', {0: item})}
                  onClick={() => setSelected((was) => {
                    const next = new Set(was);
                    if (next.has(index)) next.delete(index);
                    else next.add(index);
                    return next;
                  })}>
                  {chosen ? tr('Selected') : tr('Select')}
                </button>
              </div>
            );
          })}
          {selected.size > 0 && (
            <button className="button primary" disabled={!canAsk}
              onClick={() => onChecklist(checklist.filter((_, i) => selected.has(i)).map(({ item }) => item))}>
              {tr('Improve selected ({0})', {0: selected.size})}
            </button>
          )}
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

/** What an MP4 export writes, a format's name, never translated. */
const MP4_FORMAT = 'H.264 MP4';

/** Each step of an export as the dialog names it. */
const STEP_NAMES: Record<ExportStep, string> = {
  check: 'Check the film',
  clips: 'Prepare the clips',
  open: 'Start the renderers',
  draw: 'Draw the frames',
  join: 'Join the segments',
  sound: 'Mix the sound and finish',
  collect: "Read the project's files",
  compress: 'Compress them',
  write: 'Write the film file',
};

/**
 * The running export, an MP4 or a film file, over the whole window until it ends: nothing else can be done meanwhile
 * but cancelling it. Each step with what it took, the frames drawn and their rate or the files read, the time left, and
 * at its end the file written or why it failed. An export the agent started shows here too.
 */
export function ExportProgressDialog({
  progress,
  film,
  onCancel,
  onShow,
  onClose,
}: {
  progress: ExportProgress;
  /** The film shown in the editor, the build the export draws (it refuses one changed since). */
  film?: { width: number; height: number; fps: number; seconds: number };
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
  const sound = EXPORT_PRESETS.find((preset) => preset.id === progress.preset);
  /** A file's size as the dialog says it. */
  const megabytes = (bytes: number) =>
    bytes >= 1024 ** 3 ? tr('{0} GB', { 0: (bytes / 1024 ** 3).toFixed(2) }) : tr('{0} MB', { 0: (bytes / 1024 ** 2).toFixed(1) });
  const mp4 = progress.kind === 'mp4';
  const order: readonly ExportStep[] = EXPORT_STEPS[progress.kind];
  // The check is a step only where the export ran one.
  const steps = order.filter((step) => step !== 'check' || progress.took.check !== undefined || progress.step === 'check');
  const at = order.indexOf(progress.step);
  const state = (step: ExportStep) =>
    step === progress.step ? (failed ? 'failed' : ended ? 'done' : 'running') : order.indexOf(step) < at ? 'done' : 'waiting';
  const frames = progress.frames;
  const files = progress.files;
  // An MP4's time left is reckoned by its drawing; a film file's takes seconds, and says only how long it has.
  const left = !mp4
    ? ''
    : progress.left !== undefined
      ? tr('About {0} left', { 0: clock(progress.left) })
      : at <= order.indexOf('draw')
        ? tr('Reckoning the time left…')
        : tr('Finishing…');
  const title = mp4
    ? failed ? tr('The export stopped') : ended ? tr('Your film is exported') : tr('Exporting your film')
    : failed ? tr('The film file was not saved') : ended ? tr('Your film file is saved') : tr('Saving the film file');
  return (
    <Dialog label={title} onClose={onClose} dismissible={!!ended}>
      <div className="panel-head">
        <h2>{title}</h2>
      </div>
      {!failed && (
        <div className="export-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.done * 100)}>
          <div className="export-bar">
            <span style={{ width: `${progress.done * 100}%` }} />
          </div>
          <p className="mono">
            <span>{Math.round(progress.done * 100)}%</span>
            <span>{ended ? tr('in {0}', { 0: clock(elapsed) }) : [left, tr('{0} elapsed', { 0: clock(elapsed) })].filter(Boolean).join(' · ')}</span>
          </p>
        </div>
      )}
      <dl className="export-specs">
        {progress.file && (
          <>
            <dt>{tr('Save to')}</dt>
            <dd className="verbatim" title={progress.file}>
              {progress.file}
            </dd>
          </>
        )}
        {!mp4 && files && (
          <>
            <dt>{tr('Holds')}</dt>
            <dd>{tr('{0} files · {1}', { 0: files.of, 1: megabytes(files.ofBytes) })}</dd>
          </>
        )}
        {mp4 && film && (
          <>
            <dt>{tr('Picture')}</dt>
            <dd>
              {[`${film.width} × ${film.height}`, `${film.fps} ${tr('fps')}`, clock(film.seconds), MP4_FORMAT].join(' · ')}
            </dd>
          </>
        )}
        {sound && (
          <>
            <dt>{tr('Sound')}</dt>
            <dd>{tr(sound.name)}</dd>
          </>
        )}
        <dt>{tr('File size')}</dt>
        <dd>{ended && 'bytes' in ended ? megabytes(ended.bytes) : failed ? '—' : tr('Known once it is written')}</dd>
      </dl>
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
                  : step === 'collect' && files && (now === 'running' || now === 'failed')
                    ? tr('{0} of {1} files · {2} of {3}', { 0: files.done, 1: files.of, 2: megabytes(files.bytes), 3: megabytes(files.ofBytes) })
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
      {ended && 'file' in ended && ended.renderer && (
        <p className="note">
          {ended.gpu ? tr('drawn on the GPU ({0})', { 0: ended.renderer }) : tr('drawn on the CPU ({0})', { 0: ended.renderer })}
        </p>
      )}
      {ended && 'file' in ended && !!ended.leftOut?.length && (
        <p className="note">
          {tr('Left out {0}: a film keeps nothing in a folder whose name starts with a dot.', {
            0: ended.leftOut.map((folder) => `${folder.path} (${megabytes(folder.bytes)})`).join(', '),
          })}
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

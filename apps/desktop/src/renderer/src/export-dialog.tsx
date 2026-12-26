import { SystemMessage, usePreferences } from './preferences';
import { Check, ChevronRight, Circle, Download, FolderOpen, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { EXPORT_STEPS, type ExportProgress, type ExportStep, type FilmReview } from '../../shared/api';
import { defaultPreferences, estimateMB, EXPORT_PRESETS, frameRates, readPreferences, resolutionPresets, resolveExport, type ExportPreferences, type ExportSettings } from '../../shared/export-presets';
import { useEffect, useRef, useState } from 'react';
import { Dialog } from './dialog';
import { Select } from './select';
const PREFERENCES_KEY = 'oms.exportPreferences';
function lastExport() {
  const stored = localStorage.getItem(PREFERENCES_KEY);
  if (!stored) return readPreferences({ ...defaultPreferences, preset: localStorage.getItem('oms.exportPreset') ?? 'original' });
  try { return readPreferences(JSON.parse(stored)); }
  catch { return defaultPreferences; }
}

export function ExportDialog({
  review,
  checking,
  checkError,
  onReview,
  onClose,
  onExport,
}: {
  review: FilmReview | null;
  checking: boolean;
  checkError: string;
  onReview(): void;
  onClose(): void;
  onExport(preferences: ExportPreferences): void;
}) {
  const { t: tr } = usePreferences();
  const [preferences, setPreferences] = useState(lastExport);
  const patch = (values: Partial<ExportPreferences>) => setPreferences(prev => ({ ...prev, ...values }));
  const film = review?.film;
  const audio = !!film && (film.sounds.length > 0 || film.narration.length > 0);
  const lines = film?.scenes.some(scene => scene.lines.length > 0);
  const pending = checking || (!review && !checkError);
  const blocked = !!checkError || review?.issues.some(issue => issue.severity === 'error');
  const warnings = review?.issues.filter(issue => issue.severity === 'warning').length ?? 0;
  let output: ExportSettings | undefined;
  let error = '';
  if (film) {
    try { output = resolveExport(film, preferences); }
    catch (e) { error = e instanceof Error ? e.message : String(e); }
  }
  const size = output && film ? estimateMB(output, film.seconds, audio) : 0;
  const codec = preferences.codec === 'hevc' ? tr('H.265') : tr('H.264');
  const soundtrack = audio ? preferences.muted ? tr('Muted') : tr('AAC audio') : tr('picture only');
  function submit() {
    if (!output || blocked || pending) return;
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    onExport(preferences);
  }
  function choice<K extends keyof ExportPreferences>(key: K, label: string, options: [ExportPreferences[K], string][], value = preferences[key]) {
    return (
      <div className="export-field" data-setting={key}>
        <span>{label}</span>
        <Select aria-label={label} value={String(value)} options={options.map(([id, label]) => ({ value: String(id), label }))}
          onValueChange={id => {
            const selected = options.find(([option]) => String(option) === id);
            if (!selected) return;
            if (key === 'resolution' && error) patch({ customWidth: defaultPreferences.customWidth });
            patch({ [key]: selected[0] });
          }} />
      </div>
    );
  }
  return (
    <Dialog label={tr('Export your film')} onClose={onClose} dismissible>
      <div className="panel-head">
        <h2>{tr('Export your film')}</h2>
        <button className="icon-button" aria-label={tr('Close export')} onClick={onClose}><X size={16} /></button>
      </div>
      <div className="export-spec">
        <div className="export-summary" aria-live="polite">
          <div>
            <strong>{tr('MP4 video')}</strong>
            <span>{codec}{film && ` · ${soundtrack}`}</span>
          </div>
          {output && film && <div>
            <span>{output.width} × {output.height} · {output.fps} {tr('fps')} · {film.seconds.toFixed(1)} {tr('s')}</span>
            <span>{tr('About {0}', {0: size >= 1000 ? tr('{0} GB', {0: (size / 1000).toFixed(2)}) : tr('{0} MB', {0: Math.max(size, 0.1).toFixed(1)})})}</span>
          </div>}
        </div>
        {film && <>
          <div className="export-fields">
            {choice('resolution', tr('Resolution'), [
              ['original', tr('Original')], ...resolutionPresets.map((r): [typeof r, string] => [r, r === '2160' ? '4K · 2160p' : r === '1440' ? '2K · 1440p' : `${r}p`]), ['custom', tr('Custom')],
            ])}
            {choice('fps', tr('Frame rate'), [[0, tr('Original')], ...frameRates.map((f): [number, string] => [f, `${f} ${tr('fps')}`])])}
            {choice('quality', tr('Video quality'), [['standard', tr('Standard')], ['high', tr('High')], ['ultra', tr('Ultra')]])}
          </div>
          {preferences.resolution === 'custom' && <label className="export-width">
            {tr('Width in pixels')}
            <input type="number" min={16} max={8192} step={2} value={preferences.customWidth || ''}
              onChange={e => patch({ customWidth: Number(e.target.value) })} aria-invalid={!!error} />
            <span>{output ? tr('Height: {0} px', {0: output.height}) : '—'}</span>
          </label>}
          {error && <p className="callout" role="alert"><SystemMessage text={error} error /></p>}
          <details className="export-more-settings">
            <summary><ChevronRight size={14} />{tr('More settings')}</summary>
            {choice('codec', tr('Video codec'), [['h264', tr('H.264')], ['hevc', tr('H.265')]])}
            {audio && choice('muted', tr('Audio'), [[false, tr('Include audio')], [true, tr('Muted')]])}
            {audio && !preferences.muted && choice('preset', tr('Loudness'), EXPORT_PRESETS.map(p => [p.id, p.loudness === null ? tr(p.name) : `${tr(p.name)} · ${p.loudness} LUFS`]))}
            {lines && choice('subtitles', tr('Subtitles'), film.captions
              ? [['srt', tr('SRT file only')], ['none', tr('None')]]
              : [['both', tr('Subtitle track and SRT file')], ['track', tr('Subtitle track only')], ['srt', tr('SRT file only')], ['none', tr('None')]], output?.subtitles)}
            {film.captions && <p className="note">{tr('Captions drawn in the picture stay visible.')}</p>}
          </details>
        </>}
      </div>
      {pending ? (
        <p className="note working" role="status">
          <RefreshCw size={14} className="spin" />
          {tr('Checking…')}
        </p>
      ) : checkError ? (
        <p className="callout" role="alert">
          <SystemMessage text={checkError} error />
        </p>
      ) : blocked ? (
        <p className="callout" role="alert">{tr('Fix the errors before exporting.')}</p>
      ) : warnings ? (
        <p className="note" role="status">
          {tr('Warnings: {0}. You can still export.', {0: warnings})}{' '}
          <button className="quiet" onClick={onReview}>{tr('Review issues')}</button>
        </p>
      ) : (
        <div className="export-check" role="status">
          <Check size={14} />
          <p>{tr('Technical checks passed')}</p>
        </div>
      )}
      <div className="dialog-actions">
        <button className="button" onClick={onClose}>{tr('Cancel')}</button>
        {!pending && blocked ? (
          <button className="button primary" onClick={onReview}>{tr('View checks')}</button>
        ) : (
          <button className="button accent" disabled={pending || !output} onClick={submit}>
            <Download size={14} />
            {tr('Choose where to save')}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** Each step of an export as the dialog names it. */
const STEP_NAMES: Record<ExportStep, string> = {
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
  const picture = progress.settings ?? film;
  const sound = !progress.settings?.muted && EXPORT_PRESETS.find((preset) => preset.id === progress.preset);
  /** A file's size as the dialog says it. */
  const megabytes = (bytes: number) =>
    bytes >= 1024 ** 3 ? tr('{0} GB', { 0: (bytes / 1024 ** 3).toFixed(2) }) : tr('{0} MB', { 0: (bytes / 1024 ** 2).toFixed(1) });
  const mp4 = progress.kind === 'mp4';
  const order: readonly ExportStep[] = EXPORT_STEPS[progress.kind];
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
        {mp4 && film && picture && (
          <>
            <dt>{tr('Picture')}</dt>
            <dd>
              {[`${picture.width} × ${picture.height}`, `${picture.fps} ${tr('fps')}`, clock(film.seconds), progress.settings?.codec === 'hevc' ? 'H.265 MP4' : 'H.264 MP4'].join(' · ')}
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
        {order.map((step) => {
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

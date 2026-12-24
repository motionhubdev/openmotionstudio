import { ImageOff, Minus, Plus, Scan, Type, AudioLines } from 'lucide-react';
import { type SyntheticEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Asset } from '../../shared/api';
import { usePreferences } from './preferences';
import './asset-preview.css';

export const assetSource = (asset: Pick<Asset, 'path'>) =>
  `oms-preview://film/project/${asset.path.split('/').map(encodeURIComponent).join('/')}`;

interface Props {
  asset: Asset;
  compact: boolean;
  playing?: boolean;
  onPlaying?(playing: boolean): void;
  onMetadata?(metadata: { width?: number; height?: number; duration?: number }): void;
  onBroken?(): void;
}

export function AssetThumb(props: Props) {
  return <Visual {...props} detail={false} key={props.asset.path} />;
}

export function AssetPreview(props: Props) {
  // Keep a title and its scale while comparing typefaces.
  const [text, setText] = useState('');
  const [size, setSize] = useState(42);
  return <Visual {...props} detail key={props.asset.path} specimen={{ text, setText, size, setSize }} />;
}

interface VisualProps extends Props {
  detail: boolean;
  specimen?: { text: string; size: number; setText(value: string): void; setSize(value: number): void };
}

function Visual(props: VisualProps) {
  const { t } = usePreferences();
  const { asset, detail, compact, onBroken, onPlaying } = props;
  const [broken, setBroken] = useState(false);
  const fail = () => {
    setBroken(true);
    onBroken?.();
    if (props.playing) onPlaying?.(false);
  };
  return (
    <span className={detail ? 'asset-visual-detail' : 'asset-visual'} data-compact={compact} data-kind={asset.kind}>
      {broken ? <span className="av-failed" title={t('Cannot preview this file.')}><ImageOff size={20} />{detail && t('Cannot preview this file.')}</span>
        : asset.kind === 'image' ? <Picture {...props} onBroken={fail} />
        : asset.kind === 'font' ? <Typeface {...props} onBroken={fail} />
        : <Player {...props} onBroken={fail} />}
    </span>
  );
}

function Picture({ asset, detail, onMetadata, onBroken }: VisualProps) {
  const { t } = usePreferences();
  const [zoom, setZoom] = useState(1);
  const view = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = view.current!;
    el.scrollTo((el.scrollWidth - el.clientWidth) / 2, (el.scrollHeight - el.clientHeight) / 2);
  }, [zoom]);
  return <>
    <span className="av-picture" ref={view}>
      <img src={assetSource(asset)} alt={detail ? asset.name : ''} draggable={false} loading={detail ? 'eager' : 'lazy'}
        onLoad={({ currentTarget: image }) => onMetadata?.({ width: image.naturalWidth, height: image.naturalHeight })}
        onError={onBroken} style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }} />
    </span>
    {detail && <span className="av-tools">
      <button type="button" className="icon-button" aria-label={t('Zoom out')} disabled={zoom <= 1} onClick={() => setZoom(zoom / 2)}><Minus size={15} /></button>
      <button type="button" className="icon-button" aria-label={t('Fit image')} data-tip={t('Fit image')} onClick={() => setZoom(1)}><Scan size={15} /></button>
      <button type="button" className="icon-button" aria-label={t('Zoom in')} disabled={zoom >= 8} onClick={() => setZoom(zoom * 2)}><Plus size={15} /></button>
    </span>}
  </>;
}

function Typeface({ asset, specimen, onBroken }: VisualProps) {
  const { t } = usePreferences();
  const family = `oms-face-${useId().replace(/[^a-z0-9]/gi, '')}`;
  const [ready, setReady] = useState(false);
  const src = assetSource(asset);
  useEffect(() => {
    let live = true;
    const face = new FontFace(family, `url("${src}")`);
    void face.load().then(loaded => {
      if (!live) return;
      document.fonts.add(loaded);
      setReady(true);
    }, () => { if (live) onBroken?.(); });
    return () => { live = false; document.fonts.delete(face); };
  }, [family, src]);
  if (!ready) return <Type size={20} />;
  return specimen ? <>
    <textarea className="av-type" aria-label={t('Preview text')} spellCheck={false} placeholder={t('Aa Bb 123')}
      value={specimen.text} onChange={event => specimen.setText(event.target.value)} style={{ fontFamily: family, fontSize: specimen.size }} />
    <label className="av-size"><Type size={14} />
      <input type="range" min={12} max={96} step={1} value={specimen.size} aria-label={t('Font size')} onChange={event => specimen.setSize(event.target.valueAsNumber)} />
      <span className="mono">{t('{0} px', { 0: specimen.size })}</span>
    </label>
  </> : <span className="av-sample" style={{ fontFamily: family }}>{t('Aa Bb')}</span>;
}

function Player({ asset, detail, compact, playing, onPlaying, onMetadata, onBroken }: VisualProps) {
  const { t } = usePreferences();
  const player = useRef<HTMLMediaElement | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [blocked, setBlocked] = useState(false);
  useLayoutEffect(() => {
    const media = player.current!;
    return () => media.pause();
  }, []);
  useEffect(() => {
    const media = player.current!;
    if (playing === false) media.pause();
    if (!playing || !media.paused) return;
    let live = true;
    void media.play().catch(() => {
      if (!live) return;
      setBlocked(true);
      onPlaying?.(false);
    });
    return () => { live = false; };
  }, [playing]);
  const common = {
    ref: (node: HTMLMediaElement | null) => { player.current = node; },
    src: assetSource(asset), controls: detail, controlsList: 'nodownload noremoteplayback',
    onError: onBroken,
    onPlay: () => { setBlocked(false); onPlaying?.(true); },
    onPause: () => onPlaying?.(false),
    onLoadedMetadata: ({ currentTarget: media }: SyntheticEvent<HTMLMediaElement>) => {
      const length = Number.isFinite(media.duration) ? media.duration : undefined;
      setDuration(length ?? 0);
      onMetadata?.(media instanceof HTMLVideoElement ? { duration: length, width: media.videoWidth, height: media.videoHeight } : { duration: length });
    },
  };
  return <>
    {asset.kind === 'audio' ? <>
      <Waveform path={asset.path} compact={compact && !detail} detail={detail} elapsed={elapsed} duration={duration} />
      <audio {...common} preload="metadata" onTimeUpdate={event => setElapsed(event.currentTarget.currentTime)} />
    </> : <video {...common} playsInline preload="metadata" draggable={false} disablePictureInPicture />}
    {blocked && <span role="alert" className="av-blocked">{t('Playback failed.')}</span>}
  </>;
}

// A tile and its inspector can request the same file during a single decode. Keep just that in-flight request.
const requests = new Map<string, ReturnType<typeof window.studio.soundPeaks>>();
function waveFor(path: string) {
  const pending = requests.get(path);
  if (pending) return pending;
  const request = window.studio.soundPeaks(path).finally(() => requests.delete(path));
  requests.set(path, request);
  return request;
}

function Waveform({ path, compact, detail, elapsed, duration }: { path: string; compact: boolean; detail: boolean; elapsed: number; duration: number }) {
  const { t } = usePreferences();
  const element = useRef<HTMLSpanElement>(null);
  const [wave, setWave] = useState<{ drawing: string; seconds: number } | null>();
  const count = detail ? 112 : compact ? 32 : 56;
  useEffect(() => {
    let live = true;
    const observer = new IntersectionObserver(entries => {
      if (!live || !entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void waveFor(path).then(({ peaks, seconds }) => {
        if (!live) return;
        const stride = peaks.length / count;
        const drawing = Array.from({ length: count }, (_, i) => {
          const start = Math.floor(i * stride);
          const end = Math.max(start + 1, Math.floor((i + 1) * stride));
          let energy = 0;
          for (let j = start; j < end; j++) energy += (peaks[j] ?? 0) ** 2;
          const h = Math.round(46 * (energy / (end - start)) ** 0.35);
          return `M${i * 4 + 2} ${50 - h}v${2 * h}`;
        }).join('');
        setWave({ drawing, seconds });
      }, () => { if (live) setWave(null); });
    });
    observer.observe(element.current!);
    return () => { live = false; observer.disconnect(); };
  }, [path, count]);
  return <span ref={element} className="av-wave">
    {wave ? <>
      <svg viewBox={`0 0 ${count * 4} 100`} preserveAspectRatio="none" aria-hidden="true">
        <path d={wave.drawing} />
        {elapsed > 0 && wave.seconds > 0 && <path d={wave.drawing} style={{ clipPath: `inset(0 ${Math.max(0, 100 - 100 * elapsed / wave.seconds)}% 0 0)` }} />}
      </svg>
      {duration > wave.seconds + 1 && detail && <small>{t('Waveform shows the first 30 minutes.')}</small>}
    </> : wave === null ? <span title={t('Waveform unavailable')}><AudioLines size={20} />{detail && t('Waveform unavailable')}</span> : <span className="av-loading" />}
  </span>;
}

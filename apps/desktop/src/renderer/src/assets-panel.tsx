import type { AssetLocation } from '../../shared/preview';
// One project collection: browse and manage in the workspace, preview or drag directly beside the film.
import { AtSign, Check, ChevronLeft, ChevronRight, Expand, Image, LayoutGrid, List, Pause, Pencil, Play, Plus, Replace, Search, Trash2, X } from 'lucide-react';
import { type DragEvent, type KeyboardEvent, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Asset, Reference } from '../../shared/api';
import { AssetPreview, AssetThumb } from './asset-preview';
import { Dialog } from './dialog';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import { Select } from './select';
import { timecode } from './preview';
import './assets-panel.css';

const ASSET_DRAG = 'application/x-oms-asset';
const kinds: Asset['kind'][] = ['image', 'clip', 'audio', 'font'];

/** The composer and picture marks refer to paths, never to bytes. */
export const assetReference = (asset: { path: string; name: string; kind: Asset['kind'] | 'model' }): Reference => ({
  kind: 'asset', label: asset.name, path: asset.path, detail: `Use this local ${asset.kind}: ${asset.path}`,
});

export function droppedAsset(event: DragEvent): Pick<Asset, 'path' | 'name' | 'kind'> | null {
  try {
    const asset = JSON.parse(event.dataTransfer.getData(ASSET_DRAG)) as Partial<Asset>;
    return typeof asset.path === 'string' && asset.path.startsWith('media/') && !asset.path.split('/').includes('..') &&
      typeof asset.name === 'string' && asset.kind && kinds.includes(asset.kind)
      ? { path: asset.path, name: asset.name, kind: asset.kind } : null;
  } catch { return null; }
}
export const carriesAsset = (event: DragEvent) => event.dataTransfer.types.includes(ASSET_DRAG);
// During dragover Chromium exposes only the types, not the payload.
export const draggedAssetKind = (event: DragEvent) => kinds.find(kind => event.dataTransfer.types.includes(`${ASSET_DRAG}-${kind}`));

const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const timed = (asset: Asset) => asset.kind === 'audio' || asset.kind === 'clip';
type Metadata = { width?: number; height?: number; duration?: number };
const dimensions = (info: Metadata) => info.width && info.height ? `${info.width} × ${info.height}` : '';

export interface AssetsPanelHandle { importFiles(files?: File[]): void }
interface Props {
  ref?: Ref<AssetsPanelHandle>;
  disabled: boolean;
  expanded?: boolean;
  focusTarget?: { id: string; preview?: boolean };
  revision: number;
  usage: Map<string, AssetLocation[]>;
  attached: Set<string>;
  replaceKind?: Asset['kind'];
  onReference(ref: Reference): void;
  onReferences(refs: Reference[]): void;
  onBusy(value: boolean): void;
  onAssets(assets: Asset[]): void;
  onLocate(seconds: number): void;
  onCancelReplace(): void;
}

export function AssetsPanel({ ref, disabled, revision, expanded = false, focusTarget, usage, attached, replaceKind, onReference, onReferences, onBusy, onAssets, onLocate, onCancelReplace }: Props) {
  const { t } = usePreferences();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  const [list, setList] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const [info, setInfo] = useState<{ path: string; meta: Metadata }>();
  const [playing, setPlaying] = useState('');
  const [dropping, setDropping] = useState(false);
  const [rename, setRename] = useState<Asset>();
  const [name, setName] = useState('');
  const [trash, setTrash] = useState<Asset[]>([]);
  const [broken, setBroken] = useState(new Set<string>());
  const fileKey = (asset: Asset) => `${asset.path}:${asset.importedAt}:${asset.bytes}`;
  const [menu, setMenu] = useState<{ asset: Asset; x: number; y: number }>();
  const grid = useRef<HTMLUListElement>(null);
  const anchor = useRef('');
  const located = useRef<Props['focusTarget']>(undefined);
  const request = useRef(0);
  const locked = disabled || changing;
  const multiple = expanded && !replaceKind;
  const used = (asset: Asset) => asset.used || !!usage.get(asset.path)?.length;
  const protectedFile = (asset: Asset) => used(asset) || attached.has(asset.path);
  const term = query.trim().toLowerCase();
  const shown = assets.filter(asset => (replaceKind ? asset.kind === replaceKind : kind === 'all' || asset.kind === kind) &&
    (!expanded || replaceKind || filter === 'all' || used(asset) === (filter === 'used')) && asset.name.toLowerCase().includes(term));
  if (sort === 'recent') shown.sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
  if (sort === 'size') shown.sort((a, b) => b.bytes - a.bytes);
  const picked = new Set(selection);
  const selected = shown.filter(asset => picked.has(asset.path));
  const current = selected.length === 1 ? selected[0] : undefined;
  const metadata = info && current?.path === info.path ? info.meta : {};
  const removable = selected.filter(asset => !protectedFile(asset));
  const mark = (paths: string[]) => {
    setSelection(paths);
    anchor.current = paths[0] ?? '';
    setPlaying('');
    setPreview(false);
  };
  const publish = (items: Asset[]) => {
    setAssets(items);
    setBroken(old => old.size ? new Set(items.map(fileKey).filter(key => old.has(key))) : old);
    onAssets(items);
    setLoading(false);
  };
  // A focus event from a native file picker can race the import or a newer build.
  useEffect(() => {
    if (changing) return;
    const read = async () => {
      const id = ++request.current;
      try {
        const items = await window.studio.projectAssets();
        if (id === request.current) publish(items);
      } catch (e) {
        if (id === request.current) { setError(reason(e)); setLoading(false); }
      }
    };
    void read();
    window.addEventListener('focus', read);
    return () => { request.current++; window.removeEventListener('focus', read); };
  }, [revision, changing]);
  useEffect(() => () => { setPlaying(''); setDropping(false); setMenu(undefined); }, [expanded]);
  useLayoutEffect(() => {
    if (replaceKind) { mark([]); setQuery(''); }
  }, [replaceKind]);
  const focus = (path: string) => {
    const card = grid.current?.querySelectorAll<HTMLElement>('.asset-card')[shown.findIndex(item => item.path === path)];
    card?.scrollIntoView({ block: 'nearest' });
    card?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!focusTarget || loading || located.current === focusTarget) return;
    const path = focusTarget.id;
    if (!assets.some(asset => asset.path === path)) {
      located.current = focusTarget;
      setError(t('Asset not found: {0}', { 0: path }));
      return;
    }
    if (!shown.some(asset => asset.path === path)) {
      setQuery(''); setKind('all'); setFilter('all');
      return;
    }
    located.current = focusTarget;
    setError(''); mark([path]); focus(path); setPreview(!!focusTarget.preview);
  }, [focusTarget, loading, shown]);
  const pending = useRef('');
  useLayoutEffect(() => {
    if (pending.current && shown.some(asset => asset.path === pending.current)) {
      focus(pending.current); pending.current = '';
    }
  });
  const offsets = useRef([0, 0]);
  useLayoutEffect(() => {
    const browser = grid.current!.parentElement!;
    const index = Number(expanded);
    browser.scrollTop = offsets.current[index]!;
    return () => { offsets.current[index] = browser.scrollTop; };
  }, [expanded]);
  async function change(action: () => Promise<void>) {
    if (locked) return;
    setError(''); setChanging(true); onBusy(true);
    try { await action(); }
    catch (e) { setError(reason(e)); }
    finally { setChanging(false); onBusy(false); }
  }
  const importFiles = (files?: File[]) => void change(async () => {
    const { assets: items, taken } = await window.studio.importAssets(files);
    publish(items);
    if (!taken.length) return;
    setQuery(''); setKind('all'); setFilter('all'); setSort('recent');
    const added = taken.filter(path => !replaceKind || items.some(asset => asset.path === path && asset.kind === replaceKind));
    mark(multiple ? added : added.slice(0, 1));
    pending.current = added[0] ?? '';
  });
  useImperativeHandle(ref, () => ({ importFiles }));
  const choose = (asset: Asset, toggle = false, range = false) => {
    const path = asset.path;
    const from = shown.findIndex(item => item.path === anchor.current);
    if (multiple && range && from >= 0) {
      const to = shown.indexOf(asset);
      setSelection(shown.slice(Math.min(from, to), Math.max(from, to) + 1).map(item => item.path));
      setPlaying('');
    } else if (multiple && toggle) {
      mark(picked.has(path) ? selection.filter(item => item !== path) : [...selection, path]);
      anchor.current = path;
    } else {
      mark([path]);
      setPreview(!expanded);
    }
  };
  const open = (asset: Asset) => { mark([asset.path]); setPreview(true); };
  const useAsset = (asset: Asset) => {
    setPlaying(''); setPreview(false); setMenu(undefined);
    onReference(assetReference(asset));
  };
  const move = (asset: Asset, step: number, range = false) => {
    const next = shown[shown.indexOf(asset) + step];
    if (!next) return;
    if (preview) open(next);
    else { choose(next, false, range); focus(next.path); }
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input,textarea,select,audio,video,[role=combobox]') || rename || trash.length) return;
    const card = target.closest<HTMLElement>('.asset-card');
    const asset = card ? shown.find(item => item.path === card.dataset.path) : current;
    const mod = event.metaKey || event.ctrlKey;
    if (event.key === 'Escape' && menu) setMenu(undefined);
    else if (event.key === 'Escape' && preview) { setPreview(false); setPlaying(''); }
    else if (event.key === 'Escape' && selection.length) mark([]);
    else if (event.key === 'Escape' && replaceKind) onCancelReplace();
    else if (!preview && multiple && mod && event.key.toLowerCase() === 'a') mark(shown.map(item => item.path));
    else if (asset && (card || preview) && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const columns = preview ? 1 : getComputedStyle(grid.current!).gridTemplateColumns.split(' ').length;
      move(asset, event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' ? -columns : columns, event.shiftKey && !preview);
    } else if (asset && card && event.key === ' ') {
      if (mod && multiple) choose(asset, true);
      else if (timed(asset) && !broken.has(fileKey(asset))) setPlaying(playing === asset.path ? '' : asset.path);
      else open(asset);
    } else return;
    event.preventDefault(); event.stopPropagation();
  };
  const beginRename = (asset: Asset) => {
    setMenu(undefined); setPlaying(''); setError(''); setRename(asset); setName(asset.name.replace(/\.[^.]+$/, ''));
  };
  const remove = (items: Asset[]) => { setMenu(undefined); setPlaying(''); setError(''); setTrash(items); };
  const referenceLabel = replaceKind ? t('Replace') : t('Quote in chat');
  const useButton = (asset: Asset) => <button className="button primary" disabled={locked} onClick={() => useAsset(asset)}>
    {replaceKind ? <Replace size={14} /> : <AtSign size={14} />}{referenceLabel}
  </button>;
  const manage = (asset: Asset) => !protectedFile(asset) && !replaceKind && <>
    <button className="quiet" disabled={locked} onClick={() => beginRename(asset)}><Pencil size={13} />{t('Rename')}</button>
    <button className="quiet asset-trash" disabled={locked} onClick={() => remove([asset])}><Trash2 size={13} />{t('Move to trash')}</button>
  </>;
  const failure = error && <p role="alert" className="callout"><SystemMessage text={error} error /></p>;
  const detail = current && (expanded || preview) && <div className="asset-inspector">
    <div className="asset-head">
      <strong className="verbatim">{current.name}</strong>
      {!preview && <button className="icon-button" aria-label={t('Preview')} onClick={() => open(current)}><Expand size={15} /></button>}
      <button className="icon-button" aria-label={t('Close asset')} onClick={() => { if (preview) { setPreview(false); setPlaying(''); } else mark([]); }}><X size={16} /></button>
    </div>
    <div className="asset-stage">
      <AssetPreview asset={current} compact={!preview} onMetadata={meta => setInfo({ path: current.path, meta })} playing={playing === `view:${current.path}`}
        onPlaying={active => setPlaying(old => active ? `view:${current.path}` : old === `view:${current.path}` ? '' : old)} />
    </div>
    <div className="asset-step">
      <button className="icon-button" aria-label={t('Previous asset')} disabled={current === shown[0]} onClick={() => move(current, -1)}><ChevronLeft size={16} /></button>
      <span>{shown.indexOf(current) + 1} / {shown.length}</span>
      <button className="icon-button" aria-label={t('Next asset')} disabled={current === shown.at(-1)} onClick={() => move(current, 1)}><ChevronRight size={16} /></button>
    </div>
    <div className="asset-caption"><span>{[current.kind === 'clip' ? t('Videos') : t(current.kind), dimensions(metadata), metadata.duration !== undefined ? timecode(metadata.duration) : '', size(current.bytes)].filter(Boolean).join(' · ')}</span>
      {used(current) && <span className="asset-used">{t('In use')}</span>}
    </div>
    <span className="asset-path mono">{current.path}</span>
    {attached.has(current.path) && <span className="note">{t('Attached to a message')}</span>}
    {!!usage.get(current.path)?.length && <div className="asset-positions">
      <strong>{t('Seen in the preview')}</strong>
      {usage.get(current.path)!.map(({ t: seconds, scene }) => <button key={seconds} className="quiet mono" onClick={() => { setPreview(false); setPlaying(''); onLocate(seconds); }}><Play size={12} />{scene} {timecode(seconds)}</button>)}
    </div>}
    <div className="asset-controls">{useButton(current)}{manage(current)}</div>
  </div>;
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.asset-menu'))) setMenu(undefined); };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', close);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('blur', close); };
  }, [menu]);
  const types = [['all', t('All')], ['image', t('Images')], ['clip', t('Videos')], ['audio', t('Audio')], ['font', t('Fonts')]] as const;
  const drop = (event: DragEvent) => event.dataTransfer.types.includes('Files') && !carriesAsset(event);
  return <div className="body assets-panel" data-expanded={expanded} onKeyDown={keys}
    onDragOver={event => {
      if (!drop(event)) return;
      event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = locked ? 'none' : 'copy'; setDropping(!locked);
    }}
    onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false); }}
    onDrop={event => {
      if (!drop(event)) return;
      event.preventDefault(); event.stopPropagation(); setDropping(false);
      if (event.dataTransfer.files.length) importFiles(Array.from(event.dataTransfer.files));
    }}>
    {dropping && <div className="asset-drop">{t('Drop to import into this project')}</div>}
    <div className="asset-tools">
      <div className="asset-actions">
        <label className="asset-search"><Search size={14} /><input type="search" value={query} placeholder={t('Search assets')} aria-label={t('Search assets')}
          onChange={event => { mark([]); setQuery(event.target.value); }} /></label>
        {!expanded && <button className="icon-button" aria-label={t('Import assets')} data-tip={t('Import assets')} disabled={locked} onClick={() => importFiles()}><Plus size={17} /></button>}
      </div>
      {replaceKind ? <div className="asset-replace"><span>{t('Choose a replacement')}</span><button className="quiet" onClick={onCancelReplace}>{t('Cancel')}</button></div> :
        <div className="asset-kinds">{types.map(([id, label]) => <button type="button" key={id} className="quiet" aria-pressed={kind === id} onClick={() => { mark([]); setKind(id); }}>{label}</button>)}</div>}
      {expanded && <div className="asset-options">
        {!replaceKind && <Select aria-label={t('Usage')} value={filter} options={[{ value: 'all', label: t('All statuses') }, { value: 'used', label: t('In use') }, { value: 'unused', label: t('Unused') }]} onValueChange={value => { mark([]); setFilter(value); }} />}
        <Select aria-label={t('Sort by')} value={sort} options={[{ value: 'recent', label: t('Recently imported') }, { value: 'name', label: t('Name') }, { value: 'size', label: t('File size') }]} onValueChange={setSort} />
        <button className="icon-button" aria-label={t('Grid view')} data-tip={t('Grid view')} aria-pressed={!list} onClick={() => setList(false)}><LayoutGrid size={15} /></button>
        <button className="icon-button" aria-label={t('List view')} data-tip={t('List view')} aria-pressed={list} onClick={() => setList(true)}><List size={16} /></button>
      </div>}
    </div>
    {!rename && !trash.length && failure}
    <div className="asset-main">
      <div className="asset-browser" onClick={event => { if (event.target === event.currentTarget || event.target === grid.current) mark([]); }}>
        {loading ? <p className="note">{t('Looking for your files…')}</p> : !assets.length ? <div className="asset-empty">
          <Image size={32} /><strong>{t('Drop files here to import')}</strong><p>{t('Videos, images, audio and fonts')}</p>
        </div> : !shown.length && <p className="note" role="status">{t('No matching assets')}</p>}
        <ul className="asset-grid" data-list={expanded && list} ref={grid}>
          {shown.map(asset => {
            const path = asset.path;
            const active = playing === path;
            const selectedCard = picked.has(path);
            const row = expanded ? list : asset.kind === 'audio' || asset.kind === 'font';
            return <li key={fileKey(asset)} data-row={row} data-kind={asset.kind} data-picked={selectedCard} draggable={!locked}
              onDragStart={event => {
                event.dataTransfer.setData(ASSET_DRAG, JSON.stringify({ path, name: asset.name, kind: asset.kind }));
                event.dataTransfer.setData(`${ASSET_DRAG}-${asset.kind}`, '1');
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onContextMenu={event => {
                event.preventDefault(); event.currentTarget.querySelector('button')?.focus();
                setMenu({ asset, x: Math.min(innerWidth - 215, event.clientX), y: Math.min(innerHeight - 188, event.clientY) });
              }}>
              <button className="asset-card" data-path={path} aria-pressed={selectedCard} data-tip={asset.name}
                onClick={event => { event.currentTarget.focus({ preventScroll: true }); choose(asset, event.ctrlKey || event.metaKey, event.shiftKey); }} onDoubleClick={() => open(asset)}>
                <Tile onBroken={() => setBroken(old => new Set(old).add(fileKey(asset)))} asset={asset} compact={!expanded || row} playing={active} used={used(asset)} expanded={expanded}
                  onPlaying={value => setPlaying(old => value ? path : old === path ? '' : old)} />
              </button>
              {timed(asset) && !broken.has(fileKey(asset)) && <button type="button" className="icon-button asset-play" aria-pressed={active}
                aria-label={active ? t('Pause {0}', { 0: asset.name }) : t('Play {0}', { 0: asset.name })}
                data-tip={active ? t('Pause') : t('Play')} onClick={() => setPlaying(active ? '' : path)}>
                {active ? <Pause size={13} /> : <Play size={13} />}
              </button>}
              {multiple && <button className="icon-button asset-tick" aria-pressed={selectedCard} aria-label={t('Select {0}', { 0: asset.name })} onClick={event => choose(asset, true, event.shiftKey)}>{selectedCard && <Check size={13} />}</button>}
              <button type="button" className="icon-button asset-use" aria-label={replaceKind ? t('Replace with {0}', { 0: asset.name }) : t('Add {0} to the message', { 0: asset.name })}
                data-tip={referenceLabel} disabled={locked} onClick={() => useAsset(asset)}>{replaceKind ? <Replace size={14} /> : <AtSign size={14} />}</button>
            </li>;
          })}
        </ul>
      </div>
      {!preview && detail}
    </div>
    {multiple && selected.length > 1 && <div className="asset-batch">
      <strong>{t('{0} selected', { 0: selected.length })}</strong>
      <button className="quiet" onClick={() => mark(shown.map(item => item.path))}>{t('Select all')}</button>
      <button className="button" disabled={locked} onClick={() => onReferences(selected.map(assetReference))}><AtSign size={14} />{referenceLabel}</button>
      {!!removable.length && <button className="quiet asset-trash" disabled={locked} onClick={() => remove(removable)}><Trash2 size={14} />{t('Move unused to trash ({0})', { 0: removable.length })}</button>}
      <button className="icon-button" aria-label={t('Clear selection')} onClick={() => mark([])}><X size={15} /></button>
    </div>}
    {menu && createPortal(<div className="asset-menu" style={{ left: menu.x, top: menu.y }}>
      <button className="quiet" onClick={() => { setMenu(undefined); open(menu.asset); }}><Expand size={13} />{t('Preview')}</button>
      <button className="quiet" disabled={locked} onClick={() => useAsset(menu.asset)}><AtSign size={13} />{referenceLabel}</button>
      {manage(menu.asset)}
    </div>, document.body)}
    {preview && current && <Dialog label={current.name} onClose={() => { setPreview(false); setPlaying(''); }}>{detail}</Dialog>}
    {rename && <Dialog label={t('Rename')} dismissible={!changing} onClose={() => { setRename(undefined); setError(''); }}>
      <form className="asset-rename" data-update-draft={name !== rename.name.replace(/\.[^.]+$/, '')} onSubmit={event => {
        event.preventDefault();
        const next = name.trim() + rename.name.match(/\.[^.]+$/)?.[0];
        void change(async () => {
          const items = await window.studio.renameAsset(rename.path, next);
          publish(items); setRename(undefined); setQuery('');
          const path = rename.path.slice(0, -rename.name.length) + next;
          mark([path]); pending.current = path;
        });
      }}>
        <label><span>{t('Name')}</span><input data-autofocus value={name} maxLength={120} onChange={event => setName(event.target.value)} /><span className="mono">{rename.name.match(/\.[^.]+$/)?.[0]}</span></label>
        <button type="submit" className="button" disabled={locked || protectedFile(rename) || !name.trim() || name.trim() === rename.name.replace(/\.[^.]+$/, '')}>{t('Rename')}</button>
        <button type="button" className="quiet" disabled={changing} onClick={() => { setRename(undefined); setError(''); }}>{t('Cancel')}</button>
      </form>{failure}
    </Dialog>}
    {!!trash.length && <Dialog label={t('Move to trash')} dismissible={!changing} onClose={() => { setTrash([]); setError(''); }}>
      <h3>{trash.length === 1 ? t('Move this unused asset to the trash?') : t('Move {0} unused assets to the trash?', { 0: trash.length })}</h3>
      <ul className="asset-trash-list">{trash.map(asset => <li key={asset.path} className="verbatim">{asset.path}</li>)}</ul>
      {failure}
      <div className="dialog-actions">
        <button className="button" disabled={changing} onClick={() => { setTrash([]); setError(''); }}>{t('Cancel')}</button>
        <button className="button primary" disabled={locked || trash.some(protectedFile)} onClick={() => void change(async () => {
          publish(await window.studio.trashAsset(trash.map(item => item.path))); setTrash([]); mark([]);
        })}>{t('Move to trash')}</button>
      </div>
    </Dialog>}
  </div>;
}

function Tile({ asset, playing, compact, used, expanded, onPlaying, onBroken }: {
  asset: Asset; playing: boolean; compact: boolean; used: boolean; expanded: boolean; onPlaying(value: boolean): void; onBroken(): void;
}) {
  const { t } = usePreferences();
  const [info, setInfo] = useState<Metadata>({});
  return <>
    <span className="asset-cover"><AssetThumb asset={asset} compact={compact} playing={playing} onPlaying={onPlaying} onMetadata={setInfo} onBroken={onBroken} />
      {info.duration !== undefined && <span className="asset-duration mono">{clock(info.duration)}</span>}
    </span>
    <span className="asset-description"><strong>{asset.name}</strong>
      {expanded && <small>{used && <span className="asset-used">{t('In use')}</span>}{dimensions(info) || (asset.kind === 'clip' ? t('Videos') : t(asset.kind))} · {size(asset.bytes)}</small>}
    </span>
  </>;
}

import { ArrowDown, ArrowUp, FileText, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BuildResult, Checkpoint, HistoryPreview } from '../../shared/api';
import { Dialog } from './dialog';
import { ExampleStage } from './playbook-page';
import { SystemMessage, usePreferences } from './preferences';
import { silence } from './preview';
import { reason } from './reason';
import './history-dialog.css';

export function HistoryPanel({ busy, build, onRestored, onClose }: {
  busy: boolean;
  build: BuildResult | null;
  onRestored(): void;
  onClose(): void;
}) {
  const { t, chinese } = usePreferences();
  const active = useRef<HTMLButtonElement>(null);
  const [entries, setEntries] = useState<Checkpoint[]>();
  const [selected, select] = useState<string>();
  const [before, setBefore] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [preview, setPreview] = useState<{ target: Checkpoint; data?: HistoryPreview; problem?: string }>();
  const index = Math.max(0, entries?.findIndex(item => item.id === selected) ?? 0);
  const entry = entries?.[index];
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [entry]);
  // A checkpoint rolls back its own change. The state after it is the one before the next newer change.
  const target = before ? entry : entries?.[index - 1];
  const snapshot = preview?.target === target ? preview : undefined;
  const data = snapshot?.data;
  const changes = data?.changes ?? [];
  const shown = target ? data?.build : build;
  const impact = !data ? '' : changes.length === 0 ? t('Files match the current film')
    : changes.length === 1 ? t('Restoring affects 1 file') : t('Restoring affects {0} files', {0: changes.length});
  const locale = chinese ? 'zh-CN' : 'en';
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const label = (item: Checkpoint) => item.restored ? t('Restored before “{0}”', {0: item.label}) : item.label;
  const count = (n: number) => n === 1 ? t('1 file changed') : t('{0} files changed', {0: n});

  useEffect(() => {
    let live = true;
    setConfirm(false);
    setError('');
    setEntries(undefined);
    window.studio.history().then(
      list => { if (live) setEntries(list); },
      e => { if (live) setError(reason(e)); },
    );
    return () => { live = false; };
  }, [build?.version, busy]);

  useEffect(() => {
    if (!target) return;
    let live = true;
    window.studio.previewHistory(target.id).then(
      data => { if (live) setPreview({ target, data }); },
      e => { if (live) setPreview({ target, problem: reason(e) }); },
    );
    return () => {
      live = false;
      setPreview(undefined);
      void window.studio.closeHistoryPreview().catch(e => console.error('Closing version preview failed:', e));
    };
  }, [target]);

  async function restore() {
    if (!target || busy || restoring || !changes.length) return;
    setRestoring(true);
    setError('');
    try {
      await window.studio.restoreCheckpoint(target.id);
      onRestored();
      onClose();
    } catch (e) {
      setError(reason(e));
    } finally {
      setRestoring(false);
    }
  }
  function cancel() {
    setConfirm(false);
    setError('');
  }
  const title = t('Version history');
  const problem = snapshot?.problem || (shown === null ? t('This version has no film to preview.') : '');
  const alert = error && <p role="alert" className="callout"><SystemMessage text={error} error /></p>;
  return (
    <Dialog label={title} onClose={onClose} dismissible={!restoring}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button className="icon-button" disabled={restoring} aria-label={t('Close')} onClick={onClose}><X size={16} /></button>
      </div>
      {!entry || !entries ? alert || <p className="note">{entries ? t('Versions are saved automatically when the agent changes files.') : t('Loading versions…')}</p> : (
        <div className="history-browser">
          <ol className="version-timeline" aria-label={title}>
            {entries.map((item, i) => {
              const at = new Date(item.createdAt);
              const date = day.format(at);
              return (
                <li key={item.id}>
                  {(!i || day.format(new Date(entries[i - 1]!.createdAt)) !== date) && <h3>{date}</h3>}
                  <button ref={item === entry ? active : undefined} aria-current={item === entry ? 'true' : undefined} onClick={() => { select(item.id); setBefore(false); }}>
                    <span><time dateTime={item.createdAt}>{clock.format(at)}</time>{i === 0 && <b>{t('Latest change')}</b>}</span>
                    <strong>{label(item)}</strong>
                    <small>{count(item.files.length)}</small>
                  </button>
                </li>
              );
            })}
          </ol>
          <section className="version-detail">
            <div className="version-toolbar">
              <div role="group" aria-label={t('Version preview')}>
                <button aria-pressed={before} onClick={() => setBefore(true)}>{t('Before')}</button>
                <button aria-pressed={!before} onClick={() => setBefore(false)}>{index === 0 ? t('Current film') : t('After')}</button>
              </div>
              <div className="version-step">
                <time dateTime={entry.createdAt}>{day.format(new Date(entry.createdAt))} · {clock.format(new Date(entry.createdAt))}</time>
                <button className="icon-button" aria-label={t('Newer change')} data-tip={t('Newer change')} disabled={!index} onClick={() => select(entries[index - 1]!.id)}><ArrowUp size={15} /></button>
                <button className="icon-button" aria-label={t('Older change')} data-tip={t('Older change')} disabled={index === entries.length - 1} onClick={() => select(entries[index + 1]!.id)}><ArrowDown size={15} /></button>
              </div>
            </div>
            <ExampleStage source={target ? 'history' : 'film'} example={shown ? { build: shown, key: data?.key ?? shown.version } : null} problem={problem} />
            <div className="version-context" key={entry.id}>
              <h3>{entry.restored ? t('Restoration') : t('Original request')}</h3>
              <p>{label(entry)}{!entry.restored && entry.label.length === 160 && '…'}</p>
              <details>
                <summary>{count(entry.files.length)}<span>{entry.files.map(file => file.path).join(' · ')}</span></summary>
                <ul>{entry.files.map(file => <li key={file.path}><FileText size={14} /><span>{file.path}</span><b data-kind={file.kind}>{file.kind === 'added' ? t('Added') : file.kind === 'removed' ? t('Removed') : t('Modified')}</b></li>)}</ul>
              </details>
            </div>
            <footer>
              <span>{impact}</span>
              {target ? <button className="button primary" disabled={busy || !changes.length} onClick={() => { silence(); setConfirm(true); }}>
                <RotateCcw size={14} />{t('Restore this version')}
              </button> : <button className="button" onClick={onClose}>{t('Back to editing')}</button>}
            </footer>
          </section>
        </div>
      )}
      {confirm && target && entry && (
        <Dialog label={t('Restore this version?')} dismissible={!restoring} onClose={cancel}>
          <section className="restore-dialog">
            <div className="panel-head">
              <h2>{t('Restore this version?')}</h2>
              <button className="icon-button" aria-label={t('Close')} disabled={restoring} onClick={cancel}><X size={16} /></button>
            </div>
            <p>{before ? t('Undo “{0}” and all later changes.', {0: label(entry)}) : t('Keep “{0}” and undo all later changes.', {0: label(entry)})}</p>
            <p className="note">{t('Imported media and Motion libraries stay as they are.')}</p>
            <ul className="restore-files">{changes.map(change => (
              <li key={change.path}><span>{change.path}</span><b data-kind={change.kind}>{change.kind === 'added' ? t('Add') : change.kind === 'removed' ? t('Remove') : t('Modify')}</b></li>
            ))}</ul>
            {!shown?.ok && <p className="callout">{shown ? t('This version could not be built.') : t('This version has no film to preview.')}</p>}
            <p className="note">{t('You can undo the file changes, but the current conversation will be cleared.')}</p>
            {alert}
            <div className="dialog-actions">
              <button data-autofocus className="button" disabled={restoring} onClick={cancel}>{t('Cancel')}</button>
              <button className="button primary" disabled={restoring || busy} onClick={() => void restore()}>
                {restoring ? t('Restoring…') : t('Restore files')}
              </button>
            </div>
          </section>
        </Dialog>
      )}
    </Dialog>
  );
}

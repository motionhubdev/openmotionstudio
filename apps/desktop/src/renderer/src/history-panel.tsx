import { SystemMessage, usePreferences } from './preferences';
import { RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Checkpoint } from '../../shared/api';
import { Dialog } from './dialog';
import { reason } from './reason';
import './history-dialog.css';

export function HistoryPanel({ busy, revision, onRestored, onClose }: {
  busy: boolean;
  revision: number;
  onRestored(): void;
  onClose(): void;
}) {
  const { t: tr, chinese } = usePreferences();
  const [entries, setEntries] = useState<Checkpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<Checkpoint | null>(null);
  const [restoring, setRestoring] = useState(false);
  useEffect(() => {
    let live = true;
    setError('');
    setChosen(null);
    setLoading(true);
    window.studio.history().then(
      (items) => {
        if (live) {
          setEntries(items);
          setLoading(false);
        }
      },
      (e) => {
        if (live) {
          setError(reason(e));
          setLoading(false);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [revision, busy]);
  async function restore() {
    if (!chosen || busy || restoring) return;
    setRestoring(true);
    setError('');
    try {
      await window.studio.restoreCheckpoint(chosen.id);
      onRestored();
      onClose();
    } catch (e) {
      setError(reason(e));
    } finally {
      setRestoring(false);
    }
  }
  const title = tr('Version history');
  const date = new Intl.DateTimeFormat(chinese ? 'zh-CN' : 'en', { dateStyle: 'medium', timeStyle: 'short' });
  const label = (entry: Checkpoint) => entry.restored ? tr('Restored before “{0}”', {0: entry.label}) : entry.label;
  const alert = error && <p role="alert" className="callout"><SystemMessage text={error} error /></p>;
  function cancel() {
    setChosen(null);
    setError('');
  }
  return (
    <Dialog label={title} onClose={onClose} dismissible={!restoring}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button className="icon-button" aria-label={tr('Close')} onClick={onClose}><X size={16} /></button>
      </div>
      {!chosen && alert}
      {loading ? (
        <p className="note">{tr('Loading versions…')}</p>
      ) : !entries.length ? (
        !error && <p className="note">{tr('Versions are saved automatically when the agent changes files.')}</p>
      ) : (
        <ol className="version-timeline">
          {entries.map((entry) => (
            <li key={entry.id}>
              <div>
                <time dateTime={entry.createdAt}>{date.format(new Date(entry.createdAt))}</time>
                <strong>{label(entry)}</strong>
                <details>
                  <summary>{entry.files.length === 1 ? tr('1 file changed') : tr('{0} files changed', {0: entry.files.length})}</summary>
                  <ul>{entry.files.map((file) => <li key={file} className="mono">{file}</li>)}</ul>
                </details>
              </div>
              <button className="button" disabled={busy || restoring} onClick={() => setChosen(entry)}>
                <RotateCcw size={13} />
                {tr('Restore before this change')}
              </button>
            </li>
          ))}
        </ol>
      )}
      {chosen && (
        <Dialog label={tr('Restore before this change?')} dismissible={!restoring} onClose={cancel}>
          <section className="restore-dialog">
            <div className="panel-head">
              <h2>{tr('Restore before this change?')}</h2>
              <button className="icon-button" aria-label={tr('Close')} disabled={restoring} onClick={cancel}><X size={16} /></button>
            </div>
            <p>{tr('Undo “{0}” and all later changes in this list. Imported media and Motion libraries stay as they are.', {0: label(chosen)})}</p>
            <p className="note">{tr('You can undo the file changes, but the current conversation will be cleared.')}</p>
            {alert}
            <div className="dialog-actions">
              <button data-autofocus className="button" disabled={restoring} onClick={cancel}>{tr('Cancel')}</button>
              <button className="button primary" disabled={restoring || busy} onClick={() => void restore()}>
                {restoring ? tr('Restoring…') : tr('Restore files')}
              </button>
            </div>
          </section>
        </Dialog>
      )}
    </Dialog>
  );
}

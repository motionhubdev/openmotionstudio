import { ArrowUp, ArrowUpToLine, Check, ChevronDown, ChevronRight, GripVertical, ListEnd, Plus, Pause, Pencil, Play, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { canAppendMessage, type MessageQueueState, type QueueAction, type QueuedMessage } from '../../shared/api';
import { commandId } from '../../shared/skill-commands';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';

const sendModes = { queue: 'Queue message', steer: 'Add to this turn', interrupt: 'Stop and send' } as const;
export type SendMode = keyof typeof sendModes;

/** The mode applies to just one submission. Choosing it does not send the draft. */
export function SendPicker({ mode, canSteer, disabled, onChange }: { mode: SendMode; canSteer: boolean; disabled: boolean; onChange(next: SendMode): void }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function close(event: PointerEvent) { if (!picker.current?.contains(event.target as Node)) setOpen(false); }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') setOpen(false); }
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <div className="send-picker" ref={picker} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button type="submit" className={mode === 'interrupt' ? 'send interrupt' : 'send'} disabled={disabled}
        data-action="send" aria-label={t(sendModes[mode])} data-tip={t(sendModes[mode])} data-key="Enter">
        {mode === 'queue' ? <ListEnd size={16} /> : mode === 'steer' ? <Plus size={16} /> : t(sendModes.interrupt)}
      </button>
      <button type="button" className="send-toggle" aria-label={t('Send mode')} disabled={disabled} data-action="send-mode" aria-haspopup="menu" aria-expanded={open}
        data-tip={t('Send mode')} onClick={() => setOpen(!open)}>
        <ChevronDown size={14} />
      </button>
      {open && <div role="menu" className="menu" aria-label={t('Send mode')}>
        {(['queue', 'steer', 'interrupt'] as const).map(next => (next !== 'steer' || canSteer) && (
          <button type="button" role="menuitemradio" key={next} aria-checked={next === mode} data-mode={next}
            onClick={() => { setOpen(false); onChange(next); }}>
            <span>{t(sendModes[next])}</span>
            {mode === next && <Check size={14} />}
            {next === 'interrupt' && <kbd>{navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'}↵</kbd>}
          </button>
        ))}
      </div>}
    </div>
  );
}

const pauseLabels = {
  agent: 'The agent changed.', restart: 'Review before resuming.', waiting: 'Answer the question to continue.',
  failed: 'The last task failed.', stopped: 'The last task was stopped.', changed: 'Check the queued message.', manual: '',
};

interface Props {
  queue: MessageQueueState;
  agent: string;
  canResume: boolean;
  working: boolean;
  heldSkills: string[];
  onSteered(text: string): void;
  onInterrupt(value: boolean): void;
  stale(item: QueuedMessage): boolean;
  takeBack?: (item: QueuedMessage) => void;
  onEditing(editing: boolean): void;
}

export function MessageQueue({ queue, agent, canResume, working, heldSkills, onSteered, onInterrupt, stale, takeBack, onEditing }: Props) {
  const { t } = usePreferences();
  const { items, paused } = queue;
  const [folded, setFolded] = useState(false);
  const [edit, setEdit] = useState<{ id: string; text: string; prefix: string; resume: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<string>();
  const [over, setOver] = useState<string>();
  const list = useRef<HTMLOListElement>(null);
  const last = items.at(-1)?.id;
  useEffect(() => {
    if (list.current && !edit && !busy) list.current.scrollTop = paused ? 0 : list.current.scrollHeight;
  }, [last, paused]);

  async function change(action: QueueAction, after?: () => void) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action.type === 'sendNow' && action.mode === 'interrupt') onInterrupt(true);
      await window.studio.changeQueue(action);
      after?.();
    } catch (e) {
      if (action.type === 'sendNow' && action.mode === 'interrupt') onInterrupt(false);
      setError(reason(e));
    }
    finally { setBusy(false); }
  }

  function begin(item: QueuedMessage) {
    const prefix = item.task ? `/${commandId(item.task.key)} ` : '';
    const pause = !paused || paused === 'waiting';
    const start = () => {
      onEditing(true);
      setEdit({ id: item.id, prefix, text: item.text.slice(prefix.length), resume: pause });
    };
    // Keep a message being edited out of the agent's hands even if the current turn finishes now.
    if (pause) void change({ type: 'pause', id: item.id }, start);
    else start();
  }
  async function finish(save: boolean) {
    if (!edit || busy) return;
    setBusy(true);
    setError('');
    try {
      if (save) await window.studio.changeQueue({ type: 'edit', id: edit.id, text: edit.prefix + edit.text });
      setEdit(undefined);
      onEditing(false);
      if (edit.resume && paused === 'manual') await window.studio.changeQueue({ type: 'resume', onlyManual: true });
    } catch (e) { setError(reason(e)); }
    finally { setBusy(false); }
  }

  const locked = busy || !!edit;
  const resume = paused === 'agent' ? t('Resume with {0}', { 0: agent }) : t('Resume queue');
  return (
    <section className="message-queue" data-update-draft={!!edit}>
      <div className="queue-head">
        <button type="button" className="quiet" data-action="toggle-queue" aria-expanded={!folded} disabled={!!edit} onClick={() => setFolded(!folded)}>
          {folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          {t(paused ? 'Paused · {0}' : 'Queued · {0}', { 0: items.length })}
        </button>
        {paused ? (
          <button type="button" className="icon-button" data-action="resume-queue" disabled={locked || !canResume || paused === 'waiting'}
            onClick={() => void change({ type: 'resume' })} aria-label={resume} data-tip={resume}>
            <Play size={14} />
          </button>
        ) : (
          <button type="button" className="icon-button" data-action="pause-queue" disabled={locked} aria-label={t('Pause queue')} data-tip={t('Pause queue')}
            onClick={() => void change({ type: 'pause' })}><Pause size={14} /></button>
        )}
      </div>
      {(error || queue.error) ? <p role="alert"><SystemMessage text={error || queue.error!} error /></p>
        : paused && pauseLabels[paused] && <p role="status">{t(pauseLabels[paused])}</p>}
      {!folded && <ol ref={list}>
        {items.map((item, index) => {
          const { id, text, marks, refs } = item;
          const unavailable = stale(item);
          const blocked = unavailable || item.staleFrame;
          const mode = !working ? 'send' : queue.canSteer && canAppendMessage(item, heldSkills) ? 'steer' : 'interrupt';
          const label = t(mode === 'send' ? 'Send now' : sendModes[mode]);
          const attachments = [...refs.map(ref => ref.label), ...marks.map((mark, i) => `${i + 1}. ${mark.note || mark.t + 's'}`)].join(' · ');
          if (edit?.id === id) return (
            <li key={id} data-queue-item={id} className="queue-edit">
              {edit.prefix && <span>{edit.prefix}</span>}
              <textarea autoFocus rows={2} value={edit.text} aria-label={t('Edit queued message')} disabled={busy}
                onChange={e => setEdit({ ...edit, text: e.target.value })}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') { e.stopPropagation(); void finish(false); }
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void finish(true); }
                }} />
              <button type="button" className="icon-button" data-action="save-queued" disabled={busy || !(edit.prefix || edit.text.trim() || attachments)}
                aria-label={t('Save')} data-tip={t('Save')} onClick={() => void finish(true)}><Check size={14} /></button>
              <button type="button" className="icon-button" disabled={busy} aria-label={t('Cancel')} data-tip={t('Cancel')} onClick={() => void finish(false)}><X size={14} /></button>
            </li>
          );
          return (
            <li key={id} data-queue-item={id} className={over === id ? 'queue-target' : undefined}
              onDragOver={e => {
                if (!drag || locked) return;
                e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(id);
              }}
              onDrop={e => {
                if (!drag || locked) return;
                e.preventDefault();
                if (drag !== id) void change({ type: 'move', id: drag, index });
                setDrag(undefined); setOver(undefined);
              }}>
              <button type="button" className="icon-button queue-grip" draggable={!locked && items.length > 1} disabled={locked || items.length < 2}
                aria-label={t('Move queued message')} data-tip={t('Move queued message')} data-key="↑ ↓"
                onDragStart={e => { e.dataTransfer.setData('application/x-oms-queued-message', id); e.dataTransfer.effectAllowed = 'move'; setDrag(id); }}
                onDragEnd={() => { setDrag(undefined); setOver(undefined); }}
                onKeyDown={e => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  const to = index + (e.key === 'ArrowUp' ? -1 : 1);
                  if (to >= 0 && to < items.length) void change({ type: 'move', id, index: to });
                }}><GripVertical size={14} /></button>
              <span className="queue-text" title={[text, attachments].filter(Boolean).join('\n')}>
                <span>{text}</span>
                {attachments && <small aria-label={t('Message attachments')}>{attachments}</small>}
                {unavailable && <small>{t('This command changed or is unavailable. Select a command again.')}</small>}
              </span>
              {!blocked && <button type="button" className={mode === 'interrupt' ? 'quiet queue-interrupt' : 'icon-button'}
                disabled={locked || !canResume || paused === 'waiting'} data-action="send-queued" aria-label={label} data-tip={label}
                onClick={() => void change({ type: 'sendNow', id, mode }, () => { if (mode === 'steer') onSteered(text.trim()); })}>
                {mode === 'interrupt' ? label : <ArrowUp size={15} />}
              </button>}
              {index > 0 && <button type="button" className="icon-button" data-action="prioritize-queued" disabled={locked}
                aria-label={t('Send next')} data-tip={t('Send next')} onClick={() => void change({ type: 'first', id })}><ArrowUpToLine size={14} /></button>}
              {blocked ? (
                <button type="button" className="icon-button" disabled={locked || !takeBack} aria-label={t('Take the waiting message back')} data-tip={t('Take it back')}
                  onClick={() => void change({ type: 'remove', id }, () => takeBack?.(item))}><RotateCcw size={14} /></button>
              ) : (
                <button type="button" className="icon-button" data-action="edit-queued" disabled={locked} aria-label={t('Edit queued message')}
                  data-tip={t('Edit queued message')} onClick={() => begin(item)}><Pencil size={13} /></button>
              )}
              <button type="button" className="icon-button" data-action="remove-queued" disabled={locked} aria-label={t('Remove queued message')}
                data-tip={t('Remove queued message')} onClick={() => void change({ type: 'remove', id })}><X size={14} /></button>
            </li>
          );
        })}
      </ol>}
    </section>
  );
}

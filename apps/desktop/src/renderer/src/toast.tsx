// A message that floats over the page's top centre and leaves by itself: fades and slides in, and fades out after
// `duration` (paused while the pointer or focus is on it), or when dismissed. One that needs the person (an error, a
// choice) has no duration and stays until they act. Saves, tests, a project's export and errors use it.
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePreferences } from './preferences';

/** How long the fade out takes; the stylesheet's .toast.leaving animation is as long. */
const LEAVE_MS = 180;

/** One transient result per view. Even the same action twice gets a fresh dismissal timer. */
export function useToast() {
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'error'; id: number }>();
  const notify = (text: string, tone: 'info' | 'error' = 'info') =>
    setNotice(previous => ({ text, tone, id: (previous?.id ?? 0) + 1 }));
  const dismiss = () => setNotice(undefined);
  const toast = notice && <Toast key={notice.id} tone={notice.tone} duration={notice.tone === 'info' ? 4000 : undefined}
    onClose={dismiss}>{notice.text}</Toast>;
  return { notify, dismiss, toast };
}

export function Toast({
  tone = 'info',
  duration,
  onClose,
  children,
  actions,
}: {
  tone?: 'info' | 'error';
  /** Milliseconds it stays; none, and it stays until dismissed. */
  duration?: number;
  /** Called once it has faded out. */
  onClose(): void;
  children: ReactNode;
  /** Buttons beside the message, as "Show in folder". */
  actions?: ReactNode;
}) {
  const { t } = usePreferences();
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState(false);
  const closed = useRef(onClose);
  closed.current = onClose;
  // Its time runs while nothing holds it; held, it starts again in full when let go.
  useEffect(() => {
    if (duration === undefined || held || leaving) return;
    const timer = setTimeout(() => setLeaving(true), duration);
    return () => clearTimeout(timer);
  }, [duration, held, leaving]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => closed.current(), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  // Native modal dialogs make the body inert. Keep the toast above the active dialog, outside its scrolling content.
  const [host, setHost] = useState<HTMLElement>(document.body);
  useLayoutEffect(() => {
    const sync = () => setHost(Array.from(document.querySelectorAll<HTMLDialogElement>('dialog.modal-shell[open]')).at(-1) ?? document.body);
    sync();
    document.addEventListener('toggle', sync, true);
    return () => document.removeEventListener('toggle', sync, true);
  }, []);
  return createPortal(
    <div
      className={`toast${tone === 'error' ? ' bad' : ''}${leaving ? ' leaving' : ''}`}
      role={tone === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span>{children}</span>
      {actions}
      <button type="button" className="icon-button toast-close" aria-label={t('Dismiss')} onClick={() => setLeaving(true)}>
        <X size={14} />
      </button>
    </div>,
    host,
  );
}

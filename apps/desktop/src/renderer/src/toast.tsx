// A message that floats over the page's top centre and leaves by itself: fades and slides in, and fades out after
// `duration` (paused while the pointer or focus is on it), or when dismissed. One that needs the person (an error, a
// choice) has no duration and stays until they act. Settings' "Settings saved.", a project's export and errors use it.
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePreferences } from './preferences';

/** How long the fade out takes; the stylesheet's .toast.leaving animation is as long. */
const LEAVE_MS = 180;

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
  // On the document's body: a page that moves or contains what it holds would otherwise carry the toast with it.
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
    document.body,
  );
}

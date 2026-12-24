import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BookOpen, Code2, Film, Globe, Images, LayoutGrid, Mic, Sparkles, X } from 'lucide-react';
import { usePreferences } from './preferences';
import './workspace-nav.css';

export type Workspace = import('../../shared/api').WorkspaceRequest['workspace'];

const icons = { edit: Film, assets: Images, motions: Sparkles, voice: Mic, browser: Globe, code: Code2, playbook: BookOpen };

interface Props {
  active: Workspace;
  tabs: Workspace[];
  fixed: Workspace[];
  playbook?: string;
  available: Workspace[];
  activity: Partial<Record<Workspace, string>>;
  recording: boolean;
  failed?: boolean;
  pending: Workspace | null;
  onOpen(id: Workspace): void;
  onClose(id: Workspace): void;
}

export function useWorkspaceLabels(): Record<Workspace, string> {
  const { t } = usePreferences();
  return {
    edit: t('Video editor'), assets: t('Asset library'), motions: t('Motions'), voice: t('Voice'),
    browser: t('Browser'), code: t('Code'), playbook: t('Playbook'),
  };
}

export function WorkspaceTitle({ id }: { id: Exclude<Workspace, 'edit'> }) {
  const labels = useWorkspaceLabels();
  return <h2 className="workspace-title">{labels[id]}</h2>;
}

export function WorkspaceNav({ active, fixed, playbook, tabs, available, activity, recording, failed, pending, onOpen, onClose }: Props) {
  const { t } = usePreferences();
  const labels = useWorkspaceLabels();
  const root = useRef<HTMLElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<'tools' | Workspace | null>(null);
  const open = menu !== null;
  const closable = tabs.filter(id => !fixed.includes(id));
  const context = menu && menu !== 'tools' ? menu : null;
  const others = closable.filter(id => id !== context);
  const modeButton = (id: Workspace) => root.current?.querySelector<HTMLButtonElement>(`[data-workspace="${id}"] .wn-open`);
  const [overflow, setOverflow] = useState<Workspace[]>([]);
  const priority = (id: Workspace) => id === active ? 0 : fixed.includes(id) ? 1 : id === pending ? 2
    : recording && id === 'browser' ? 3 : activity[id] ? 4 : 5;
  const order = [...tabs].sort((a, b) => priority(a) - priority(b)).join(' ');
  const keys = tabs.join(' ');

  // Hidden tabs retain their natural width so a translation, status change or resize can bring them back.
  useLayoutEffect(() => {
    const nav = root.current!;
    const tools = trigger.current!;
    const elements = Array.from(nav.querySelectorAll<HTMLElement>('[data-workspace]'));
    const measure = () => {
      // Reserve the track inset and the space before Tools, including at compact sizes.
      const track = slider.current!.parentElement!;
      const inset = parseFloat(getComputedStyle(track).paddingLeft);
      const gap = parseFloat(getComputedStyle(track).columnGap);
      let remaining = nav.clientWidth - tools.offsetWidth - parseFloat(getComputedStyle(nav).columnGap) - 2 * inset + gap;
      const hidden: Workspace[] = [];
      for (const id of order.split(' ') as Workspace[]) {
        const tab = elements.find((el) => el.dataset.workspace === id)!;
        const width = tab.getBoundingClientRect().width + gap;
        if (id !== active && id !== 'edit' && remaining < width) hidden.push(id);
        else remaining -= width;
      }
      const selected = elements.find(el => el.dataset.workspace === active)!;
      const bounds = selected.getBoundingClientRect();
      const marker = slider.current!;
      marker.style.transform = `translateX(${bounds.left - track.getBoundingClientRect().left}px)`;
      marker.style.width = `${bounds.width}px`;
      setOverflow((prev) => prev.join() === hidden.join() ? prev : hidden);
    };
    const observer = new ResizeObserver(measure);
    for (const el of [nav, tools, ...elements]) observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [keys, order, active, overflow]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useLayoutEffect(() => {
    if (!menu) return;
    const popup = root.current!.querySelector<HTMLElement>('[role=menu]')!;
    if (context) {
      const target = modeButton(context);
      if (!target || overflow.includes(context) || !closable.length) return setMenu(null);
      const rect = target.getBoundingClientRect();
      popup.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - popup.offsetWidth - 8))}px`;
      popup.style.top = `${rect.bottom + 7}px`;
    }
    popup.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus();
  }, [menu, keys, overflow]);

  const press = useRef<{ pointer: number; x: number; y: number; timer: number } | null>(null);
  const suppressTap = useRef(false);
  function endPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  function cancelPress() {
    if (press.current) suppressTap.current = true;
    endPress();
  }
  useEffect(() => {
    window.addEventListener('blur', cancelPress);
    return () => {
      window.removeEventListener('blur', cancelPress);
      endPress();
    };
  }, []);

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    const { key } = event;
    if (key === ' ' || open) event.stopPropagation();
    if (open && key === 'Escape') {
      setMenu(null);
      (context ? modeButton(context) : trigger.current)?.focus();
      return;
    }
    if (!open && event.target === trigger.current && key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      setMenu('tools');
      return;
    }
    const next = open ? 'ArrowDown' : 'ArrowRight';
    const prev = open ? 'ArrowUp' : 'ArrowLeft';
    if (![next, prev, 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    const targets = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(open
      ? '[role=menuitem]:not(:disabled)' : '[data-workspace]:not([aria-hidden]) .wn-open, .wn-tools'));
    const index = targets.indexOf(event.target as HTMLButtonElement);
    targets[key === 'Home' ? 0 : key === 'End' ? targets.length - 1
      : (index + (key === next ? 1 : -1) + targets.length) % targets.length]?.focus();
  }

  function state(id: Workspace) {
    if (id === 'edit' && failed) return 'failed';
    if (id === 'playbook' && activity[id]) return 'updated';
    return pending === id ? 'pending' : recording && id === 'browser' ? 'recording' : activity[id] ? 'busy' : undefined;
  }
  function status(id: Workspace) {
    return pending === id ? t('Waiting for you') : activity[id];
  }
  function show(id: Workspace) {
    setMenu(null);
    onOpen(id);
    if (open) requestAnimationFrame(() => modeButton(id)?.focus());
  }
  function close(ids: Workspace[], keep?: Workspace) {
    setMenu(null);
    const next = ids.includes(active) ? keep ?? 'edit' : active;
    for (const id of ids) onClose(id);
    if (next !== active && next !== 'edit') onOpen(next);
    requestAnimationFrame(() => modeButton(next)?.focus());
  }
  const choices = [...new Set([...overflow, ...available.filter(id => !fixed.includes(id))])];
  const alert = choices.find(id => (!tabs.includes(id) || overflow.includes(id)) && state(id));
  return (
    <nav ref={root} className="workspace-nav" aria-label={t('Workspace')} onKeyDown={keyboard}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null); }}>
      <div className="wn-track">
        <div className="wn-slider" ref={slider} aria-hidden="true" />
        {tabs.map((id) => {
          const Icon = icons[id];
          const message = id === 'playbook' && playbook ? [playbook, status(id)].filter(Boolean).join(' · ') : status(id);
          return (
            <div key={id} className="wn-tab" data-workspace={id} data-state={state(id)} aria-hidden={id !== active && overflow.includes(id) || undefined}>
              <button type="button" className="wn-open" aria-current={active === id ? 'page' : undefined}
                aria-label={labels[id]} aria-description={message}
                data-tip={message ? `${labels[id]} · ${message}` : labels[id]}
                onPointerDown={event => {
                  if (!event.isPrimary) return cancelPress();
                  endPress();
                  suppressTap.current = false;
                  if (event.pointerType !== 'touch' || !closable.length) return;
                  // Keep the release from moving focus out of the newly opened menu.
                  event.preventDefault();
                  const timer = window.setTimeout(() => {
                    suppressTap.current = true;
                    press.current = null;
                    setMenu(id);
                  }, 500);
                  press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, timer };
                }}
                onPointerMove={event => {
                  const hold = press.current;
                  if (hold?.pointer === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) cancelPress();
                }}
                onPointerCancel={cancelPress} onPointerUp={endPress} onLostPointerCapture={endPress}
                onClick={event => {
                  if (event.detail && suppressTap.current) return;
                  show(id);
                }}
                onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
                onAuxClick={event => {
                  if (event.button !== 1 || fixed.includes(id)) return;
                  event.preventDefault();
                  close([id]);
                }}
                onContextMenu={event => {
                  event.preventDefault();
                  // A native touch context menu must not bypass movement cancellation.
                  if ((event.nativeEvent as PointerEvent).pointerType === 'touch') return;
                  if (closable.length) setMenu(id);
                }}>
                <Icon size={15} />{state(id) && <i />}
                <span>{labels[id]}</span>
                {message && id !== 'playbook' && <small>{message}</small>}
              </button>
            </div>
          );
        })}
      </div>
      <div className="wn-anchor">
        <button ref={trigger} type="button" className="wn-tools" aria-haspopup="menu" aria-expanded={menu === 'tools'}
          aria-label={t('Tools')} data-tip={alert ? `${labels[alert]} · ${status(alert) ?? ''}` : t('Tools')}
          data-state={alert && state(alert)} onClick={() => setMenu(menu === 'tools' ? null : 'tools')}>
          <LayoutGrid size={15} />{alert && <i />}
        </button>
        {menu === 'tools' && (
          <div className="wn-menu" role="menu" aria-label={t('Tools')}>
            {choices.map((id) => {
              const Icon = icons[id];
              return (
                <div className="wn-row" role="none" key={id}>
                  <button type="button" role="menuitem" tabIndex={-1} data-state={state(id)} onClick={() => show(id)}>
                    <Icon size={15} />{labels[id]}
                    {state(id) && <i />}<small>{id === 'playbook' && playbook || status(id)}</small>
                  </button>
                  {closable.includes(id) && (
                    <button type="button" role="menuitem" tabIndex={-1} className="wn-close"
                      aria-label={t('Close {0}', { 0: labels[id] })} data-tip={t('Close {0}', { 0: labels[id] })}
                      onClick={() => close([id])}><X size={14} /></button>
                  )}
                </div>
              );
            })}
            {closable.length > 0 && <button type="button" className="wn-all" role="menuitem" tabIndex={-1}
              onClick={() => close(closable)}>{t('Close all workspaces')}</button>}
          </div>
        )}
      </div>
      {context && (
        <div className="wn-menu wn-context" role="menu" aria-label={labels[context]}>
          {closable.includes(context) && <>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => close([context])}>{t('Close workspace')}</button>
            <button type="button" role="menuitem" tabIndex={-1} disabled={!others.length}
              onClick={() => close(others, context)}>{t('Close other workspaces')}</button>
          </>}
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => close(closable)}>{t('Close all workspaces')}</button>
        </div>
      )}
    </nav>
  );
}

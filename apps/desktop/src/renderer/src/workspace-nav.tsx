import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BookOpen, Check, Code2, Film, Globe, Images, LayoutGrid, Mic, Sparkles, X } from 'lucide-react';
import { usePreferences } from './preferences';
import './workspace-nav.css';

export type Workspace = import('../../shared/api').WorkspaceRequest['workspace'];

const icons = { edit: Film, assets: Images, motions: Sparkles, voice: Mic, browser: Globe, code: Code2, playbook: BookOpen };

interface Props {
  active: Workspace;
  tabs: Workspace[];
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

export function WorkspaceNav({ active, tabs, available, activity, recording, failed, pending, onOpen, onClose }: Props) {
  const { t } = usePreferences();
  const labels = useWorkspaceLabels();
  const root = useRef<HTMLElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [overflow, setOverflow] = useState<Workspace[]>([]);
  const priority = (id: Workspace) => id === active ? 0 : id === 'edit' ? 1 : id === pending ? 2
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
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useLayoutEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
  }, [open]);

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    const { key } = event;
    if (key === ' ' || open) event.stopPropagation();
    if (open && key === 'Escape') {
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    if (!open && event.target === trigger.current && key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
      return;
    }
    const next = open ? 'ArrowDown' : 'ArrowRight';
    const prev = open ? 'ArrowUp' : 'ArrowLeft';
    if (![next, prev, 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    const targets = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(open
      ? '[role=menuitem]' : '[data-workspace]:not([aria-hidden]) .wn-open, .wn-tools'));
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
    setOpen(false);
    onOpen(id);
    if (open) root.current?.querySelector<HTMLButtonElement>(`[data-workspace="${id}"] .wn-open`)?.focus();
  }
  const choices = [...new Set([...overflow, ...available.filter((id) => id !== 'edit')])];
  const alert = choices.find(id => (!tabs.includes(id) || overflow.includes(id)) && state(id));
  return (
    <nav ref={root} className="workspace-nav" aria-label={t('Workspace')} onKeyDown={keyboard}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="wn-track">
        <div className="wn-slider" ref={slider} aria-hidden="true" />
        {tabs.map((id) => {
          const Icon = icons[id];
          const message = status(id);
          return (
            <div key={id} className="wn-tab" data-workspace={id} data-state={state(id)} aria-hidden={id !== active && overflow.includes(id) || undefined}>
              <button type="button" className="wn-open" aria-current={active === id ? 'page' : undefined}
                aria-label={labels[id]} aria-description={message}
                data-tip={message ? `${labels[id]} · ${message}` : labels[id]} onClick={() => show(id)}>
                <Icon size={15} />{state(id) && <i />}
                <span>{labels[id]}</span>
                {message && <small>{message}</small>}
              </button>
              {id !== 'edit' && (
                <button type="button" className="wn-close" data-tip={t('Close {0}', { 0: labels[id] })} aria-label={t('Close {0}', { 0: labels[id] })}
                  onClick={() => {
                    setOpen(false);
                    root.current?.querySelector<HTMLButtonElement>(`[data-workspace="${id === active ? 'edit' : active}"] .wn-open`)?.focus();
                    onClose(id);
                  }}><X size={13} /></button>
              )}
            </div>
          );
        })}
      </div>
      <div className="wn-anchor">
        <button ref={trigger} type="button" className="wn-tools" aria-haspopup="menu" aria-expanded={open}
          aria-label={t('Tools')} data-tip={alert ? `${labels[alert]} · ${status(alert) ?? ''}` : undefined}
          data-state={alert && state(alert)} onClick={() => setOpen(!open)}>
          <LayoutGrid size={15} /><span>{t('Tools')}</span>{alert && <i />}
        </button>
        {open && (
          <div className="wn-menu" role="menu" aria-label={t('Tools')}>
            {choices.map((id) => {
              const Icon = icons[id];
              return (
                <button type="button" key={id} role="menuitem" tabIndex={-1} data-state={state(id)} onClick={() => show(id)}>
                  <Icon size={15} />{labels[id]}
                  {state(id) && <i />}<small>{status(id)}</small>
                  {tabs.includes(id) && <Check size={14} />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );
}

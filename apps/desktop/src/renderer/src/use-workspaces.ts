import { useEffect, useRef, useState } from 'react';
import type { WorkspaceRequest } from '../../shared/api';
import type { Workspace } from './workspace-nav';
import { useWorkspaceActivity } from './use-workspace-activity';

/** Only a person's visit pins a live tool. Closing it hides the activity, never the job. */
export function useWorkspaces(available: Workspace[], locate: (request: WorkspaceRequest) => void, blocked: boolean, playbook?: string) {
  const { activity, recording } = useWorkspaceActivity();
  const [following, setFollowing] = useState(false);
  const [current, setCurrent] = useState<Workspace>('edit');
  const [pinned, pin] = useState<Workspace[]>(['edit']);
  const [hidden, hide] = useState<Workspace[]>([]);
  const [requests, setRequests] = useState<WorkspaceRequest[]>([]);
  const active = available.includes(current) ? current : 'edit';
  const live = available.filter(id => activity[id]);
  const previous = useRef<Workspace[]>([]);
  const dragging = useRef(false);
  useEffect(() => {
    const start = () => { dragging.current = true; };
    const stop = () => { dragging.current = false; };
    document.addEventListener('pointerdown', start, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    document.addEventListener('dragend', stop, true);
    window.addEventListener('blur', stop);
    return () => {
      document.removeEventListener('pointerdown', start, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      document.removeEventListener('dragend', stop, true);
      window.removeEventListener('blur', stop);
    };
  }, []);
  const safe = () => !blocked && !dragging.current && !document.querySelector('.voice-view[data-recording], dialog[open], [role=dialog], [role=menu], .menu, .studio-settings, .project-drop, input:focus, textarea:focus, [contenteditable=true]:focus');
  const pending = requests.find(r => r.participation && available.includes(r.workspace))?.workspace ?? null;
  const fixed: Workspace[] = playbook ? ['edit', 'playbook'] : ['edit'];
  const tabs = [...new Set([...fixed, ...pinned, ...live.filter(id => !hidden.includes(id)), ...requests.map(r => r.workspace), active])].filter(id => available.includes(id));

  function follow(enabled: boolean) {
    setFollowing(enabled);
    if (!enabled || !safe()) return;
    const next = requests[0];
    if (next && available.includes(next.workspace)) {
      setCurrent(next.workspace);
      locate(next);
      setRequests(items => items.filter(item => item !== next));
    } else {
      const running = live.find(id => !hidden.includes(id));
      if (running) setCurrent(running);
    }
  }
  function open(id: Workspace, target = requests.find(r => r.workspace === id)) {
    follow(false);
    if (target) locate(target);
    if (!available.includes(id)) return;
    setCurrent(id);
    pin(ids => ids.includes(id) ? ids : [...ids, id]);
    hide(ids => ids.filter(key => key !== id));
    setRequests(items => items.filter(r => r.workspace !== id));
  }
  function close(id: Workspace) {
    if (fixed.includes(id)) return;
    if (id === active) { follow(false); setCurrent('edit'); }
    pin(ids => ids.filter(key => key !== id));
    if (live.includes(id)) hide(ids => [...ids, id]);
    setRequests(items => items.filter(r => r.workspace !== id));
  }
  function request(r: WorkspaceRequest, manual: boolean) {
    if (manual) return open(r.workspace, r);
    if (!available.includes(r.workspace)) return;
    if (following && safe() && !hidden.includes(r.workspace)) {
      setCurrent(r.workspace);
      locate(r);
    } else if (r.participation || !hidden.includes(r.workspace)) {
      setRequests(items => [r, ...items.filter(item => item.workspace !== r.workspace)]);
    }
  }
  const liveKey = live.join(' ');
  useEffect(() => {
    const next = live.find(id => !previous.current.includes(id));
    previous.current = live;
    hide(ids => ids.filter(id => live.includes(id)));
    if (next && following && !hidden.includes(next) && safe()) setCurrent(next);
  }, [liveKey]);
  useEffect(() => {
    if (current !== active) setCurrent(active);
  }, [current, active]);
  return { active, fixed, playbook, pinned, tabs, available, activity, recording, pending, onOpen: open, onClose: close, following, follow, request };
}

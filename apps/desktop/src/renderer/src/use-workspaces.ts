import { useEffect, useState } from 'react';
import type { WorkspaceRequest } from '../../shared/api';
import type { Workspace } from './workspace-nav';
import { useWorkspaceActivity } from './use-workspace-activity';

/** Only a person's visit pins a live tool. Closing it hides the activity, never the job. */
export function useWorkspaces(available: Workspace[], locate: (request: WorkspaceRequest) => void, playbook?: string) {
  const { activity, recording } = useWorkspaceActivity();
  const [current, setCurrent] = useState<Workspace>('edit');
  const [pinned, pin] = useState<Workspace[]>(['edit']);
  const [hidden, hide] = useState<Workspace[]>([]);
  const [requests, setRequests] = useState<WorkspaceRequest[]>([]);
  const active = available.includes(current) ? current : 'edit';
  const live = available.filter(id => activity[id]);
  const pending = requests.find(r => r.participation && available.includes(r.workspace))?.workspace ?? null;
  const fixed: Workspace[] = playbook ? ['edit', 'playbook'] : ['edit'];
  const tabs = [...new Set([...fixed, ...pinned, ...live.filter(id => !hidden.includes(id)), ...requests.map(r => r.workspace), active])].filter(id => available.includes(id));

  function open(id: Workspace, target = requests.find(r => r.workspace === id)) {
    if (target) locate(target);
    if (!available.includes(id)) return;
    setCurrent(id);
    pin(ids => ids.includes(id) ? ids : [...ids, id]);
    hide(ids => ids.filter(key => key !== id));
    setRequests(items => items.filter(r => r.workspace !== id));
  }
  function close(id: Workspace) {
    if (fixed.includes(id)) return;
    if (id === active) setCurrent('edit');
    pin(ids => ids.filter(key => key !== id));
    if (live.includes(id)) hide(ids => [...ids, id]);
    setRequests(items => items.filter(r => r.workspace !== id));
  }
  function request(r: WorkspaceRequest, manual: boolean) {
    if (manual) return open(r.workspace, r);
    if (!available.includes(r.workspace)) return;
    if (r.participation || !hidden.includes(r.workspace)) {
      setRequests(items => [r, ...items.filter(item => item.workspace !== r.workspace)]);
    }
  }
  const liveKey = live.join(' ');
  useEffect(() => {
    hide(ids => ids.filter(id => live.includes(id)));
  }, [liveKey]);
  useEffect(() => {
    if (current !== active) setCurrent(active);
  }, [current, active]);
  return { active, fixed, playbook, pinned, tabs, available, activity, recording, pending, onOpen: open, onClose: close, request };
}

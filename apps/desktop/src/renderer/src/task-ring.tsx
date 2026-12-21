import { taskDescription } from '../../shared/i18n';
import type { ProjectTask } from '../../shared/api';
import { usePreferences } from './preferences';

export function TaskRing({ task }: { task: ProjectTask }) {
  const { t } = usePreferences();
  const { status, progress } = task;
  const percent = status === 'running' && progress !== undefined ? Math.round(progress * 100) : undefined;
  const description = taskDescription(task, t);
  const turning = status === 'running' && percent === undefined;
  return (
    <span className={`task-ring ${status}`} role="img" title={description} aria-label={description}>
      <svg viewBox="0 0 14 14" className={turning ? 'turning' : undefined} aria-hidden="true">
        <circle cx="7" cy="7" r="5.5" />
        {status === 'running' && <circle cx="7" cy="7" r="5.5" pathLength="100" strokeDasharray={`${percent ?? 35} 100`} />}
      </svg>
    </span>
  );
}

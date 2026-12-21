import type { ExportSnapshot } from './workspace';
import type { ProjectTask } from '../shared/api';

/** A closed editor can finish without keeping its renderer alive. Only keep the result until the person opens it. */
export class EditorTasks {
  private readonly last = new Map<string, Pick<ProjectTask, 'startedAt' | 'status'>>();
  private readonly results = new Map<string, { task: ProjectTask; output: ExportSnapshot | null }>();

  /** A notification belongs to a transition, not a progress tick, focus change or repeat of the same state. */
  observe(task: ProjectTask, focused: boolean): boolean {
    const { project: { path }, status, startedAt } = task;
    const previous = this.last.get(path);
    if (previous?.startedAt === startedAt && previous.status === status) return false;
    this.last.set(path, { startedAt, status });
    return !focused && (status === 'waiting' || status === 'done' || status === 'failed');
  }

  closed(path: string, task: ProjectTask | null, finishedInBackground: boolean, output: ExportSnapshot | null = null): void {
    this.last.delete(path);
    if (finishedInBackground && (task?.status === 'done' || task?.status === 'failed')) {
      this.results.set(path, {
        task: { ...task, background: true },
        output: task.kind === 'export' && task.status === 'done' ? output : null,
      });
    }
  }

  result(path: string) { return this.results.get(path); }

  clear(path: string): void { this.results.delete(path); }

  rename(path: string, next: ProjectTask['project'], output: ExportSnapshot | null = null): void {
    const result = this.results.get(path);
    this.clear(path);
    if (result) this.results.set(next.path, { output, task: { ...result.task, project: next } });
  }

  list(live: ProjectTask[]): ProjectTask[] {
    const tasks = new Map(Array.from(this.results, ([path, result]) => [path, result.task]));
    for (const task of live) tasks.set(task.project.path, task);
    return [...tasks.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

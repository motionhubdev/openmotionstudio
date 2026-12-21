import { describe, expect, it } from 'vitest';
import type { ProjectTask } from '../../shared/api';
import { EditorTasks } from '../editor-tasks';

function task(status: ProjectTask['status'], path = '/film'): ProjectTask {
  return { status, project: { path, display: path, name: 'Same title', film: true }, kind: 'agent', title: 'Task', activity: '', startedAt: 1, updatedAt: 1, background: true };
}

describe('an editor without a window', () => {
  it('notifies only on a transition away from the focused editor, including a second approval', () => {
    const inbox = new EditorTasks();
    expect(inbox.observe(task('running'), false)).toBe(false);
    expect(inbox.observe(task('waiting'), false)).toBe(true);
    expect(inbox.observe({ ...task('waiting'), updatedAt: 2 }, false)).toBe(false);
    expect(inbox.observe(task('running'), false)).toBe(false);
    expect(inbox.observe(task('waiting'), false)).toBe(true);
    expect(inbox.observe(task('done'), true)).toBe(false);
    expect(inbox.observe(task('done'), false)).toBe(false);
    expect(inbox.observe({ ...task('done'), startedAt: 3 }, false)).toBe(true);
    expect(inbox.observe(task('failed', '/other'), false)).toBe(true);
  });

  it('keeps unread background results without a renderer, even for identically named projects', () => {
    const inbox = new EditorTasks();
    inbox.closed('/film', task('done'), true);
    inbox.closed('/other', task('failed', '/other'), true);
    expect(inbox.list([])).toHaveLength(2);
    expect(inbox.list([task('idle')]).map(t => t.status)).toEqual(['idle', 'failed']);
    inbox.clear('/film');
    inbox.rename('/other', task('idle', '/renamed').project);
    expect(inbox.list([])).toEqual([task('failed', '/renamed')]);
    inbox.clear('/renamed');
    expect(inbox.list([])).toEqual([]);
  });

  it('does not pin closed idle editors, stopped work or results seen in the editor', () => {
    const inbox = new EditorTasks();
    inbox.closed('/a', null, false);
    inbox.closed('/b', task('stopped', '/b'), true);
    inbox.closed('/c', task('done', '/c'), false);
    inbox.closed('/d', task('failed', '/d'), false);
    expect(inbox.list([])).toEqual([]);
  });
});

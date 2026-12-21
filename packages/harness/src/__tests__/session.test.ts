import { describe, expect, it } from 'vitest';
import { type SessionState, holdsQueue, nextAction } from '../session';

const next = (state: Partial<SessionState>) => nextAction({ turns: [], queue: [], paused: false, due: [], goal: false, ...state });
const waiting = { id: 'w', state: 'waiting' as const, waitingSince: 10 };

describe('what a conversation does next', () => {
  it('holds the goal with the queue, and a queued message behind a wait whose start is not known', () => {
    expect(next({ paused: true, goal: true })).toBeUndefined();
    expect(next({ turns: [{ id: 'w', state: 'waiting' }], queue: [{ id: 'q', at: 1 }] })).toBeUndefined();
  });

  it('runs one turn at a time', () => {
    expect(next({ turns: [{ id: 'a', state: 'running' }, { id: 'b', state: 'ready' }], queue: [{ id: 'q', at: 1 }], due: ['d'], goal: true })).toBeUndefined();
  });

  it('goes on with an answered turn, then the queue, then what is due, then the goal', () => {
    const all = { turns: [{ id: 'r', state: 'ready' as const }], queue: [{ id: 'q', at: 1 }], due: ['d'], goal: true };
    expect(next(all)).toEqual({ do: 'resume', turn: 'r' });
    expect(next({ ...all, turns: [] })).toEqual({ do: 'message', id: 'q' });
    expect(next({ ...all, turns: [], queue: [] })).toEqual({ do: 'scheduled', id: 'd' });
    expect(next({ goal: true })).toEqual({ do: 'round' });
    expect(next({})).toBeUndefined();
  });

  it('holds what was queued before a turn began to wait, and takes what was sent after', () => {
    expect(next({ turns: [waiting], queue: [{ id: 'before', at: 5 }] })).toBeUndefined();
    expect(next({ turns: [waiting], queue: [{ id: 'before', at: 5 }, { id: 'after', at: 11 }] })).toEqual({ do: 'message', id: 'after' });
    // Two turns wait: a message has to have been sent knowing of both.
    expect(next({ turns: [waiting, { ...waiting, id: 'x', waitingSince: 20 }], queue: [{ id: 'after', at: 11 }] })).toBeUndefined();
  });

  it('starts no round of a goal while a turn waits or a message is queued, and nothing queued while paused', () => {
    expect(next({ turns: [waiting], goal: true })).toBeUndefined();
    expect(next({ queue: [{ id: 'q', at: 1 }], paused: true, goal: true })).toBeUndefined();
    expect(next({ turns: [waiting], due: ['d'] })).toEqual({ do: 'scheduled', id: 'd' });
  });

  it('holds the queue behind a turn that failed or was stopped', () => {
    expect((['completed', 'waiting', 'stopped', 'failed'] as const).filter(holdsQueue)).toEqual(['stopped', 'failed']);
  });
});

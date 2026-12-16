import { describe, expect, it, vi } from 'vitest';
import type { Approval, ApprovalAnswer } from '../../shared/api';
import { keeping } from '../approvals';

const card = (scope?: string): Omit<Approval, 'id'> => ({ title: 'The agent asks', detail: 'x', ...(scope ? { scope } : {}) });

describe('what the person allowed for the session (ADR 0062)', () => {
  it('puts a card until its scope is allowed for the session, then answers once without one', async () => {
    const answers: ApprovalAnswer[] = ['once', 'session'];
    const put = vi.fn(async () => answers.shift() ?? 'deny');
    const allowed = new Set<string>();
    const ask = keeping(allowed, put);
    expect(await ask(card('commands'))).toBe('once');
    expect(allowed.size).toBe(0);
    expect(await ask(card('commands'))).toBe('session');
    expect(await ask(card('commands'))).toBe('once');
    expect(put).toHaveBeenCalledTimes(2);
    expect([...allowed]).toEqual(['commands']);
    // Another scope is its own question.
    expect(await ask(card('outside-edits'))).toBe('deny');
  });

  it('always puts a card that has no scope, and keeps nothing from it', async () => {
    const allowed = new Set<string>();
    const put = vi.fn(async () => 'session' as const);
    const ask = keeping(allowed, put);
    await ask(card());
    await ask(card());
    expect(put).toHaveBeenCalledTimes(2);
    expect(allowed.size).toBe(0);
  });
});

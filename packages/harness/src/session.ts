// What a conversation does next. A turn ends, or waits for the person without holding anything; several may wait at once
// while the person starts others, and one runs at a time. These are rules only: a host reads its records, asks, and
// writes what it does in the same transaction.

export type TurnState = 'ready' | 'running' | 'waiting' | 'completed' | 'stopped' | 'failed';

/** What a conversation holds that could run, each list oldest first. */
export interface SessionState {
  turns: { id: string; state: TurnState; waitingSince?: number }[];
  /** Messages the person queued, in their order; `at` is when each was sent. */
  queue: { id: string; at: number }[];
  /** The person, or a turn that failed or was stopped, holds the queue, and the goal behind it, until they let it go on. */
  paused: boolean;
  /** Scheduled runs that are due. */
  due: string[];
  /** Whether a goal wants another round. */
  goal: boolean;
}

export type NextAction = { do: 'resume'; turn: string } | { do: 'message'; id: string } | { do: 'scheduled'; id: string } | { do: 'round' };

/**
 * What a conversation runs next, or nothing. A turn whose wait is over goes first, since the person has just answered it;
 * then what they queued, then what is due, and a goal goes on only when nothing else wants the conversation. A message
 * queued before a turn began to wait stays queued, since it may rest on the answer; one sent after it was sent knowing.
 */
export function nextAction({ turns, queue, paused, due, goal }: SessionState): NextAction | undefined {
  if (turns.some((turn) => turn.state === 'running')) return undefined;
  const ready = turns.find((turn) => turn.state === 'ready');
  if (ready) return { do: 'resume', turn: ready.id };
  const waits = turns.flatMap((turn) => (turn.state === 'waiting' ? [turn.waitingSince ?? Infinity] : []));
  const head = paused ? undefined : queue.find((message) => waits.every((since) => message.at > since));
  if (head) return { do: 'message', id: head.id };
  if (due.length) return { do: 'scheduled', id: due[0]! };
  if (goal && !paused && !waits.length && !queue.length) return { do: 'round' };
  return undefined;
}

/** Whether a turn that ended so holds what the person queued behind it, which was written expecting it to go well. */
export const holdsQueue = (state: TurnState): boolean => state === 'stopped' || state === 'failed';

// The plan an agent keeps of the turn it is on: a tool it calls with the whole plan each time, which the host shows. It
// is the turn's own; what a conversation is for over many turns is the host's to keep. A page may import this file's
// types, so it imports nothing.

export interface PlanStep {
  text: string;
  status: 'pending' | 'active' | 'done' | 'blocked' | 'skipped';
}

export interface Plan {
  /** What the turn is for, in one short line. */
  title?: string;
  steps: PlanStep[];
}

export const PLAN_TOOL = 'update_plan';

const STATUSES: readonly PlanStep['status'][] = ['pending', 'active', 'done', 'blocked', 'skipped'];

/** The plan's tool; `when` says, for the host's own work, when one is worth making. */
export const planTool = (when: string) => ({
  name: PLAN_TOOL,
  description: `Shows the person your plan for this turn, whole: each call replaces the last. ${when} Keep one step active at a time and mark each done as you finish it; send the whole plan every time.`,
  input_schema: {
    type: 'object' as const,
    properties: {
      title: { type: 'string', description: 'What the turn is for, in one short line.' },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'One step, a few words.' },
            status: { type: 'string', enum: [...STATUSES] },
          },
          required: ['text', 'status'],
        },
      },
    },
    required: ['steps'],
  },
});

/** The plan a call gives, checked: at most 20 steps of a known status, each a short line. */
export function planOf(input: unknown): Plan {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (!Array.isArray(raw.steps) || !raw.steps.length) throw new Error('A plan needs its steps.');
  const steps = raw.steps.slice(0, 20).map((step): PlanStep => {
    const { text, status } = (step && typeof step === 'object' ? step : {}) as Record<string, unknown>;
    if (typeof text !== 'string' || !text.trim()) throw new Error('Each step needs its text.');
    if (!STATUSES.includes(status as PlanStep['status'])) throw new Error(`A step's status is one of ${STATUSES.join(', ')}.`);
    return { text: text.trim().slice(0, 200), status: status as PlanStep['status'] };
  });
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 200) : undefined;
  return { ...(title ? { title } : {}), steps };
}

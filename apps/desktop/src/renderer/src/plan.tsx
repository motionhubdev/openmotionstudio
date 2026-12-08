// An agent's plan and the conversation's dividers, as the assistant panel and a past conversation draw them. While a
// turn runs its plan is a compact card above what the agent is doing, the active step inked; once the turn ends the
// plan is folded into the turn as one line, the steps behind it. A divider is a rule with what the person was told.

import { AlertTriangle, Check, ChevronDown, Circle, CircleDot, Minus } from 'lucide-react';
import type { ChatItem, Plan, PlanStep } from '../../shared/api';
import { SystemMessage, usePreferences } from './preferences';

/** What each step's mark says, for a screen reader and a tooltip. */
const STATUS: Record<PlanStep['status'], string> = {
  pending: 'To do',
  active: 'Under way',
  done: 'Done',
  blocked: 'Blocked',
  skipped: 'Skipped',
};

const MARK: Record<PlanStep['status'], typeof Check> = {
  pending: Circle,
  active: CircleDot,
  done: Check,
  blocked: AlertTriangle,
  skipped: Minus,
};

function Steps({ plan }: { plan: Plan }) {
  const { t: tr } = usePreferences();
  return (
    <ol className="plan-steps">
      {plan.steps.map((step, i) => {
        const Mark = MARK[step.status];
        return (
          <li key={i} className={step.status} aria-current={step.status === 'active' ? 'step' : undefined}>
            <Mark size={12} role="img" aria-label={tr(STATUS[step.status])} />
            <span>{step.text}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** A plan: the running turn's as a card, an ended turn's folded behind a line of how far it got. */
export function PlanCard({ plan, live = false }: { plan: Plan; live?: boolean }) {
  const { t: tr } = usePreferences();
  const done = plan.steps.filter((step) => step.status === 'done').length;
  const count = tr('{0} of {1} done', { 0: done, 1: plan.steps.length });
  if (live)
    return (
      <section className="plan-card live" aria-label={tr('The plan')}>
        <header>
          <span className="eyebrow">{tr('The plan')}</span>
          <span className="mono">{count}</span>
        </header>
        {plan.goal && <p>{plan.goal}</p>}
        <Steps plan={plan} />
      </section>
    );
  return (
    <details className="plan-card">
      <summary>
        <b>{tr('The plan')}</b>
        <span className="plan-line">{plan.goal ? `${plan.goal} · ${count}` : count}</span>
        <ChevronDown size={13} className="work-fold" />
      </summary>
      <Steps plan={plan} />
    </details>
  );
}

/** A divider in the conversation: what was compacted, recovered, switched or reset, said once. */
export function Marker({ item }: { item: Extract<ChatItem, { kind: 'marker' }> }) {
  return (
    <p className={`marker ${item.marker}`}>
      <span>
        <SystemMessage text={item.text} />
      </span>
    </p>
  );
}

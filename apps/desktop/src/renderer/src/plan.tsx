// An agent's plan and the conversation's dividers, as the assistant panel draws them. While a
// turn runs its plan is a compact card above what the agent is doing, the active step inked; once the turn ends the
// plan is folded into the turn as one line, the steps behind it. A divider is a rule with what the person was told.
// The film's title, as an agent proposed it on a card or changed it, is drawn here too.

import { AlertTriangle, Check, ChevronDown, Circle, CircleDot, Minus, Type } from 'lucide-react';
import { useState } from 'react';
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
        {plan.title && <p>{plan.title}</p>}
        <Steps plan={plan} />
      </section>
    );
  return (
    <details className="plan-card">
      <summary>
        <b>{tr('The plan')}</b>
        <span className="plan-line">{plan.title ? `${plan.title} · ${count}` : count}</span>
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

/**
 * The film's title changed while an agent worked: said on a divider, with Change back while the title is still the one
 * it changed to (`current`), which writes the earlier one again.
 */
export function TitleMarker({ item, current, onError }: { item: Extract<ChatItem, { kind: 'title' }>; current: string | undefined; onError(error: unknown): void }) {
  const { t: tr } = usePreferences();
  return (
    <p className="marker title">
      <span>
        {item.title === undefined ? tr('The film no longer has a title.') : tr('Title changed to “{0}”', { 0: item.title })}
        {current === item.title && item.title !== item.was && (
          <button type="button" onClick={() => window.studio.setTitle(item.was ?? '').catch(onError)}>
            {tr('Change back')}
          </button>
        )}
      </span>
    </p>
  );
}

/**
 * An agent's titles for the film (`propose_title`), on a card the person answers whenever they like: one to use (as
 * proposed, or edited first), or the film's title kept. Answered, it folds to what was chosen; a title used from it can
 * be changed back while it is still the film's.
 */
export function TitleCard({ item, current, fallbackTitle, onError }: { item: Extract<ChatItem, { kind: 'title-proposal' }>; current: string | undefined; fallbackTitle: string; onError(error: unknown): void }) {
  const { t: tr } = usePreferences();
  const [pick, setPick] = useState(item.titles[0] ?? '');
  /** The title being edited before it is used, while it is. */
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const answer = (given: { use: string } | 'keep') => {
    setBusy(true);
    window.studio.answerTitle(item.id, given).then(() => setEditing(null), onError).finally(() => setBusy(false));
  };
  const { answer: answered } = item;
  if (answered) {
    const used = typeof answered === 'object' ? answered : null;
    return (
      <div className="approval-folded">
        <div className={`approval-card folded settled title-card${answered === 'kept' ? ' denied' : ''}`}>
          {used ? <Check size={13} /> : <Minus size={13} />}
          <span className="approval-title">{tr('A title for this film')}</span>
          <small>
            {used ? tr('Title set to “{0}”', { 0: used.used }) : answered === 'kept' ? tr('Kept the title as it was') : tr('Replaced by a later suggestion')}
          </small>
        </div>
        {used && current === used.used && used.was !== used.used && (
          <button type="button" className="quiet" disabled={busy} onClick={() => window.studio.setTitle(used.was ?? '').catch(onError)}>
            {tr('Change back')}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="approval-card pending title-card" role="group" aria-label={tr('A title for this film')}>
      <div className="approval-head">
        <Type size={14} />
        <span className="approval-title">{tr('A title for this film')}</span>
      </div>
      {editing !== null ? (
        <input
          className="title-edit"
          data-update-draft={editing !== pick}
          aria-label={tr('Film title')}
          value={editing}
          maxLength={80}
          autoFocus
          onChange={(event) => setEditing(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter' && editing.trim()) answer({ use: editing });
            if (event.key === 'Escape') setEditing(null);
          }}
        />
      ) : (
        <div className="title-choices" role="radiogroup" aria-label={tr('A title for this film')}>
          {item.titles.map((title) => (
            <label key={title} className={title === pick ? 'picked' : undefined}>
              {item.titles.length > 1 && <input type="radio" name={item.id} checked={title === pick} onChange={() => setPick(title)} />}
              <span>{title}</span>
            </label>
          ))}
        </div>
      )}
      {item.why && <p className="approval-reason">{item.why}</p>}
      <small>{current === undefined && fallbackTitle ? tr('Now untitled, shown as {0}', { 0: fallbackTitle }) : tr('Now: {0}', { 0: current ?? tr('Untitled') })}</small>
      <div className="ask-options">
        {editing !== null ? (
          <>
            <button type="button" className="button primary" disabled={busy || !editing.trim()} onClick={() => answer({ use: editing })}>
              {tr('Use this title')}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setEditing(null)}>
              {tr('Cancel')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button primary" disabled={busy} onClick={() => answer({ use: pick })}>
              {tr('Use this title')}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setEditing(pick)}>
              {tr('Edit…')}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => answer('keep')}>
              {tr('Not now')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

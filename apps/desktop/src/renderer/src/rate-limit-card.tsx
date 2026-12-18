import { useEffect, useRef, useState } from 'react';
import type { GrokUsage, Throttle } from '../../shared/rate-limit';
import { usePreferences } from './preferences';

function PlanUsage() {
  const { t } = usePreferences();
  const [usage, setUsage] = useState<GrokUsage | 'loading' | 'error'>();
  if (usage && typeof usage === 'object') return <small>
    {t(usage.period === 'weekly' ? 'Weekly plan used: {0}%' : 'Plan used: {0}%', { 0: usage.usedPercent.toFixed(1) })}
    {usage.resetsAt && <> {t('Plan resets {0}', { 0: new Date(usage.resetsAt).toLocaleString() })}</>}
    {' '}{t('Individual models may have separate limits.')}
  </small>;
  return <div>
    <button type="button" className="quiet" disabled={usage === 'loading'} onClick={async () => {
      setUsage('loading');
      try { setUsage(await window.studio.grokUsage()); } catch { setUsage('error'); }
    }}>{usage === 'loading' ? t('Checking usage…') : t('Check Grok plan usage')}</button>
    {usage === 'error' && <small>{t('Usage unavailable. Run grok usage in a terminal.')}</small>}
  </div>;
}

/** Only an explicit click arms one retry. The parent remounts this control if the request changes. */
function Retry({ retryAt, schedule, send }: { retryAt?: number; schedule: boolean; send(): void }) {
  const { t } = usePreferences();
  const [now, setNow] = useState(Date.now);
  const [armed, setArmed] = useState<number>();
  const submit = useRef(send);
  submit.current = send;
  const due = armed ?? retryAt;
  const remaining = due ? Math.max(0, Math.ceil((due - now) / 1000)) : 0;
  useEffect(() => {
    if (!due || (!armed && due <= Date.now())) return;
    const tick = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time < due) return;
      window.clearInterval(tick);
      if (armed) {
        setArmed(undefined);
        if (document.visibilityState === 'visible' && time - due < 5000) submit.current();
      }
    }, 500);
    return () => window.clearInterval(tick);
  }, [due, armed]);
  if (armed) return <button type="button" className="button" onClick={() => setArmed(undefined)}>
    {t('Cancel retry ({0}s)', { 0: remaining })}
  </button>;
  return <>
    <button type="button" className="button" disabled={remaining > 0} onClick={send}>
      {remaining ? t('Try again in {0}s', { 0: remaining }) : t('Try again')}
    </button>
    {schedule && <button type="button" className="quiet" onClick={() => setArmed(remaining && retryAt ? retryAt : Date.now() + 30000)}>
      {remaining ? t('Retry once when ready') : t('Retry once in 30s')}
    </button>}
  </>;
}

export function RateLimitCard({ text, limit, last, changed, grok, retry, schedule, switchModel }: {
  text: string; limit?: Throttle; last: boolean; changed: boolean; grok: boolean; retry?: () => void; schedule: boolean; switchModel(): void;
}) {
  const { t } = usePreferences();
  const [revision, setRevision] = useState(0);
  return <div className="error-card rate-limit" role="alert">
    <strong>{t('Requests temporarily limited')}</strong>
    {limit && <p>{[limit.name, limit.modelName || limit.model].filter(Boolean).join(' · ')}</p>}
    {last && <>
      <p>{changed ? t('Model changed. Try again with the selected model.') : t('Try another model or wait before sending again.')}</p>
      {retry && <small>{t('Your message is back in the box below.')}</small>}
      <div className="ask-options">
        <button type="button" className="button primary" onClick={() => { setRevision(n => n + 1); switchModel(); }}>{t('Switch model')}</button>
        {retry && <Retry key={revision + ':' + schedule + ':' + changed} retryAt={changed ? undefined : limit?.retryAt} schedule={schedule && !changed} send={retry} />}
      </div>
      {grok && <PlanUsage />}
    </>}
    <details><summary>{t('Technical details')}</summary><pre className="mono">{text}</pre></details>
  </div>;
}

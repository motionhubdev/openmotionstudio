import { Check, Circle, ListChecks, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChecklistItem } from '../../shared/api';
import { Markdown } from './markdown';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import './book-check.css';

export interface BookCheckProps {
  version?: number;
  canAsk: boolean;
  busy: boolean;
  onChecklist(selected: string[]): Promise<boolean>;
}

/** Keep prose in place. Only annotate items returned by the film's revision-aware export checklist. */
function criteria(text: string, items: ChecklistItem[]) {
  let next = 0;
  const parts: (string | ChecklistItem)[] = [];
  for (const line of text.split('\n')) {
    const current = items[next];
    if (current && /^\s*[-*]\s+/.test(line) && line.trimEnd().endsWith(current.item)) {
      parts.push(current);
      next++;
    } else if (typeof parts.at(-1) === 'string') parts[parts.length - 1] += `\n${line}`;
    else parts.push(line);
  }
  return parts;
}

export function BookCheck({ text, version, canAsk, busy, onChecklist }: BookCheckProps & { text: string }) {
  const { t } = usePreferences();
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [failure, setFailure] = useState('');
  const [running, setRunning] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => setItems([]), [version, text]);
  useEffect(() => {
    let active = true;
    setFailure('');
    if (busy || running) return;
    void window.studio.filmChecklist().then(
      rows => { if (active) setItems(rows); },
      error => { if (active) { setItems([]); setFailure(reason(error)); } },
    );
    return () => { active = false; };
  }, [version, text, busy, running, refresh]);

  const check = async () => {
    setRunning(true);
    try {
      await onChecklist([]);
    } finally {
      setRunning(false);
    }
  };
  const body = text.replace(/<!--[\s\S]*?-->/g, '').trim();
  const parts = criteria(body, items);
  const checked = items.some(row => row.ok !== undefined);
  return (
    <div className="book-check">
      {failure && <div role="alert"><SystemMessage text={failure} error /> <button type="button" className="quiet" onClick={() => setRefresh(n => n + 1)}>{t('Try again')}</button></div>}
      {(running || items.length > 0) && (
        <div className="book-check-actions">
          <button type="button" className="button" disabled={running || !canAsk} onClick={() => void check()}
            data-tip={!canAsk ? t('Waits until the agent is ready') : t('Check without editing')}>
            <ListChecks size={15} />{running ? t('Checking…') : checked ? t('Check again') : t('Check this film')}
          </button>
        </div>
      )}
      {!body && <p className="note">{t('Nothing written here yet.')}</p>}
      {parts.map((row, index) => {
        if (typeof row === 'string') return row.trim() ? <Markdown key={index} source={row} /> : null;
        const Icon = row.ok ? Check : row.ok === false ? TriangleAlert : Circle;
        return (
          <div className="checklist-item" key={index}>
            <span className={row.ok ? 'passed' : row.ok === false ? 'attention' : undefined}>
              <Icon size={15} aria-hidden="true" />{row.ok ? t('Passed') : row.ok === false ? t('Needs attention') : t('Not checked')}
            </span>
            <div><Markdown source={row.item} />{row.note && <div className="note verbatim">{row.note}</div>}</div>
          </div>
        );
      })}
    </div>
  );
}

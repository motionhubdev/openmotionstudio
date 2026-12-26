import { AlertCircle, CheckCircle2, Crosshair, Download, RefreshCw, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { FilmReview } from '../../shared/api';
import { Dialog } from './dialog';
import { SystemMessage, usePreferences } from './preferences';
import { problemLine, timecode } from './preview';
import './review-dialog.css';

function Finding({ issue }: { issue: FilmReview['issues'][number] }) {
  if (issue.kind !== 'build') return <SystemMessage text={issue.text} error={issue.severity === 'error'} />;
  const { what, where } = problemLine(issue.text);
  return <><SystemMessage text={what} />{where && <div className="mono">{where}</div>}</>;
}

export function ReviewPanel({
  review, checking, stale, disabled, canAsk, error, onCheck, onSeek, onFix, onExport, onClose,
}: {
  review: FilmReview | null;
  checking: boolean;
  stale: boolean;
  disabled: boolean;
  canAsk: boolean;
  error: string;
  onCheck(): void;
  onSeek(t: number): void;
  onFix(issues: FilmReview['issues']): void;
  onExport(): void;
  onClose(): void;
}) {
  const { t: tr } = usePreferences();
  const result = checking || stale || error ? null : review;
  const issues = result?.issues ?? [];
  const errors = issues.filter(issue => issue.severity === 'error');
  const warnings = issues.filter(issue => issue.severity === 'warning');
  const title = tr('Film checks');
  const pending = checking || (!error && !result && disabled);
  const status = checking ? tr('Checking…') : error ? tr('The check could not finish')
    : pending ? tr('Waiting for the current preview…') : !result ? tr('Check this version')
    : errors.length ? tr('Fix the errors before exporting') : warnings.length ? tr('Warnings do not prevent export')
    : tr('No technical issues found');
  return (
    <Dialog label={title} onClose={onClose}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button className="icon-button" aria-label={tr('Close')} onClick={onClose}><X size={16} /></button>
      </div>
      <div className="film-check-status" role="status">
        {pending ? <RefreshCw size={19} className="spin" />
          : error || errors.length ? <AlertCircle size={21} className="failed" />
          : warnings.length ? <TriangleAlert size={21} className="warning" />
          : result ? <CheckCircle2 size={21} className="passed" /> : null}
        <strong>{status}</strong>
        {result && result.checkedFrames > 0 && <span>{tr('Sampled frames: {0}', { 0: result.checkedFrames })}</span>}
      </div>
      {!checking && error && <p role="alert" className="callout"><SystemMessage text={error} error /></p>}
      {issues.length > 0 && (
        <div className="film-check-findings">
          {[errors, warnings].map(group => {
            if (!group.length) return null;
            const blocking = group === errors;
            return (
              <section key={group[0]!.severity}>
                <h3>{blocking ? tr('Errors: {0}', { 0: group.length }) : tr('Warnings: {0}', { 0: group.length })}</h3>
                <ul>
                  {group.map(issue => (
                    <li key={issue.id}>
                      <div>
                        <Finding issue={issue} />
                        {issue.time !== undefined && (
                          <button className="quiet" data-tip={tr('Show in preview')} onClick={() => onSeek(issue.time!)}>
                            <Crosshair size={13} />{timecode(issue.time)}
                          </button>
                        )}
                      </div>
                      <button className="quiet" disabled={!canAsk || disabled} onClick={() => onFix([issue])}>
                        <Sparkles size={13} />{tr('Ask AI to fix')}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <div className="dialog-actions">
        <button className="button" disabled={disabled || checking} onClick={onCheck}>
          <RefreshCw size={14} />{tr('Check again')}
        </button>
        {errors.length > 1 && (
          <button className="button primary" disabled={!canAsk || disabled} onClick={() => onFix(errors)}>
            <Sparkles size={14} />{tr('Ask AI to fix all errors')}
          </button>
        )}
        {result && !errors.length && (
          <button className="button accent" disabled={disabled} onClick={onExport}>
            <Download size={14} />{tr('Export MP4')}
          </button>
        )}
      </div>
    </Dialog>
  );
}

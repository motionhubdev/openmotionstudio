import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MediaChoice, MediaImportEvent } from '../../shared/api';
import { Dialog } from './dialog';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import { Select } from './select';

type Request = Extract<MediaImportEvent, { type: 'choose' }>;

// The main process owns one active import per view, across Home and workspace transitions.
export function MediaImports() {
  const [event, setEvent] = useState<MediaImportEvent>();
  useEffect(() => window.studio.onMediaImport(setEvent), []);
  if (!event || event.type === 'done') return null;
  if (event.type === 'choose') return <ImportChoice key={event.id} request={event} />;
  return <div className="media-import-progress"><ImportProgress key={event.id} event={event} /></div>;
}

function useResponse(id: string) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  function respond(choices: MediaChoice[]) {
    if (busy) return;
    setBusy(true);
    window.studio.respondMediaImport(id, choices).catch(error => {
      setFailure(reason(error));
      setBusy(false);
    });
  }
  return { busy, respond, error: failure && <p role="alert"><SystemMessage text={failure} error /></p> };
}

function ImportProgress({ event }: { event: Extract<MediaImportEvent, { type: 'progress' }> }) {
  const { t } = usePreferences();
  const { busy, respond, error } = useResponse(event.id);
  return <section>
    <header>
      {event.trimming ? t('Trimming the first 10 minutes…') : t('Importing media…')}
      {event.trimming && <button className="quiet" disabled={busy} onClick={() => respond([])}>{t('Cancel')}</button>}
    </header>
    <div>{event.name}</div>
    <progress max={100} value={event.trimming ? event.percent : undefined} aria-label={event.name} />
    {error}
  </section>;
}

function clock(seconds: number) {
  const total = Math.ceil(seconds);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function size(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.ceil(bytes / 1024)} KB`;
}

function ImportChoice({ request }: { request: Request }) {
  const { t } = usePreferences();
  const { files } = request;
  const { busy, respond, error } = useResponse(request.id);
  const [choices, setChoices] = useState<MediaChoice[]>(() => files.map(file => file.seconds ? 'trim' : 'skip'));
  const multiple = files.length > 1;
  const unknown = files.some(file => !file.seconds);
  const title = request.error ? t('Trimming failed') : unknown ? t('Review media before importing') : t('Media longer than 10 minutes');
  const full = t('Import full file');
  const trim = t('Trim to first 10 minutes');
  const options = (disableTrim: boolean) => [
    { value: 'trim', label: trim, disabled: disableTrim },
    { value: 'full', label: full },
    { value: 'skip', label: t('Skip this file') },
  ];
  const cancel = () => respond([]);
  return <Dialog label={title} onClose={cancel} dismissible={!busy}>
    <div className="media-import">
      <div className="panel-head">
        <h2>{title}</h2>
        <button className="icon-button" aria-label={t('Close')} disabled={busy} onClick={cancel}><X size={16} /></button>
      </div>
      {request.error && <p role="alert"><SystemMessage text={request.error} error /></p>}
      {files.some(file => file.seconds) && <p className="note">{t('Full files may take longer to process and use more space. Trimming creates a copy and leaves the original unchanged.')}</p>}
      <div className="media-import-list">
        {files.map(({ name, seconds, bytes }, index) => <div className="media-import-row" key={index}>
          <div>{name}<small>{seconds ? clock(seconds) : t('Duration unavailable. Import the full file or skip it.')} · {size(bytes)}</small></div>
          {multiple && <Select aria-label={name} value={choices[index]!} disabled={busy}
            options={options(!seconds)}
            onValueChange={value => setChoices(choices.map((choice, i) => i === index ? value as MediaChoice : choice))} />}
        </div>)}
      </div>
      {multiple && <Select aria-label={t('Apply to all')} value="" placeholder={t('Apply to all')} disabled={busy}
        options={options(unknown)}
        onValueChange={value => setChoices(files.map(() => value as MediaChoice))} />}
      {error}
      <div className="dialog-actions">
        <button className="quiet" disabled={busy} onClick={cancel}>{t('Cancel import')}</button>
        {multiple ? <button className="button primary" disabled={busy} onClick={() => respond(choices)}>{t('Import')}</button> : <>
          <button className={unknown ? 'button primary' : 'button'} disabled={busy} onClick={() => respond(['full'])}>{full}</button>
          {!unknown && <button className="button primary" disabled={busy} onClick={() => respond(['trim'])}>{request.error ? t('Retry') : trim}</button>}
        </>}
      </div>
    </div>
  </Dialog>;
}

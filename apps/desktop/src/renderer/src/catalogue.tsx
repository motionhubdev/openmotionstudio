import { Loader } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Providers } from '../../shared/api';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';

type Catalogue = Providers | { entries: unknown[]; error?: string; refreshing?: boolean };
type Read<T> = (retry?: boolean | 'wait') => Promise<T>;

/** Publish a cached snapshot immediately, then join the main process's outstanding refresh once.
 * A later read, a saved provider or leaving the page supersedes both responses. */
export function useCatalogue<T extends Catalogue>(read: Read<T>, active = true) {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const error = failure || (data && ('catalogue' in data ? data.catalogueError : data.error));

  const load = useCallback(async (source?: true | T) => {
    const id = ++generation.current;
    if (source === true) setBusy(true);
    try {
      const next = source === true ? await read(true) : source ?? await read();
      if (id !== generation.current) return;
      setFailure('');
      setData(next);
      if ('catalogue' in next ? next.catalogueRefreshing : next.refreshing) {
        setBusy(true);
        const final = await read('wait');
        if (id === generation.current) setData(final);
      }
    } catch (e) {
      if (id === generation.current) setFailure(reason(e));
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }, [read]);

  useEffect(() => {
    if (active) void load();
    return () => { generation.current++; };
  }, [active, load]);
  useEffect(() => {
    if (!active || !error || busy) return;
    const online = () => void load(true);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [active, busy, error, load]);
  return { data, load, busy: active && (busy || (!data && !error)), error };
}

export const ModelCatalogue = createContext<ReturnType<typeof useCatalogue<Providers>> | null>(null);

export function ModelCatalogueNotice({ compact }: { compact?: boolean }) {
  const models = useContext(ModelCatalogue);
  const { t } = usePreferences();
  if (!models) return null;
  return <RetryNotice busy={models.busy} loading={t('Loading models…')}
    error={compact && models.error ? t('Could not refresh models.') : models.error}
    retry={() => void models.load(true)} />;
}

export function RetryNotice({ error, busy, loading, retry }: { error?: string | null; busy: boolean; loading: string; retry(): void }) {
  const { t } = usePreferences();
  if (!busy && !error) return null;
  return (
    <span role="status" className="catalogue-notice note">
      {busy ? (
        <><Loader size={14} className="spin" aria-hidden="true" />{loading}</>
      ) : error && (
        <>
          <span><SystemMessage text={error} error /></span>
          <button type="button" className="button" onClick={retry}>{t('Retry')}</button>
        </>
      )}
    </span>
  );
}

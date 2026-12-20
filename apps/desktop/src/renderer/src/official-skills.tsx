import { useEffect, useState } from 'react';
import type { OfficialSkill } from '../../shared/api';
import { usePreferences } from './preferences';
import { reason } from './reason';

export function OfficialSkills() {
  const { chinese, t } = usePreferences();
  const [catalog, setCatalog] = useState<{ items: OfficialSkill[]; offline: boolean }>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  async function load(refresh = false, change?: { id: string; digest: string | null }) {
    setBusy(change?.id ?? '*');
    setError('');
    try {
      if (change) await window.studio.changeOfficialSkill(change.id, change.digest);
      setCatalog(await window.studio.officialSkills(refresh));
    } catch (e) {
      setError(reason(e));
    } finally { setBusy(''); }
  }
  useEffect(() => {
    void load();
    return window.studio.onSettingsChanged(() => void load());
  }, []);
  const items = catalog?.items.filter(s => [s.id, s.name, s.nameZh, s.description, s.descriptionZh, ...s.keywords]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="official-skills">
    <div className="skills-head">
      <h3>{t('Official catalog')}</h3>
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search skills')} />
      <button type="button" className="button" disabled={!!busy} onClick={() => void load(true)}>
        {busy === '*' ? t('Checking…') : t('Check for updates')}
      </button>
    </div>
    <p className="note">{t('Use / to choose a command for one task. Installed copies work offline.')}</p>
    {catalog?.offline && <p role="status" className="note">{t('Catalog unavailable. Local commands still work.')}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {items?.length === 0 && <p className="note">{t('No matches')}</p>}
    <ul>{items?.map(s => <li key={s.id} className="skill-row">
      <div className="skill-text">
        <strong>{chinese ? s.nameZh : s.name}</strong> <code>/{s.id}</code>
        <div>{chinese ? s.descriptionZh : s.description}</div>
        <small>{s.bundled && t('Built in')} {s.installed && t('Installed')} {s.current && 'v' + s.current}</small>
      </div>
      {s.installed && <button className="quiet" type="button" disabled={!!busy} onClick={() => void load(false, { id: s.id, digest: null })}>
        {s.bundled ? t('Restore built-in') : t('Uninstall')}
      </button>}
      {s.digest && <button className="button" type="button" disabled={!!busy || catalog?.offline}
        onClick={() => void load(false, { id: s.id, digest: s.digest! })}>
        {busy === s.id ? '…' : (s.current && s.latest !== s.current ? t('Update') : t('Install')) + ' v' + s.latest}
      </button>}
    </li>)}</ul>
  </section>;
}

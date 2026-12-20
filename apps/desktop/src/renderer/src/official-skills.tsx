import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, Check, Copy, Download, Loader, Search, Sparkles, X } from 'lucide-react';
import type { OfficialSkill, PluginListing, SkillExample } from '../../shared/api';
import { Dialog } from './dialog';
import { usePreferences } from './preferences';
import { reason } from './reason';
import { MySkills, SkillActions, useSkillLibrary } from './skill-panel';
import samples from '../../../../../scripts/skill-site/catalogue.json';
import filmArt from './skill-art/oms.svg';
import breakdownArt from './skill-art/video-breakdown.svg';
import recreateArt from './skill-art/video-recreate.svg';
import motionArt from './skill-art/motion-extract.svg';

const covers = new Map([['film', filmArt], ['video-breakdown', breakdownArt], ['video-recreate', recreateArt], ['motion-extract', motionArt]]);
const examples = new Map<string, SkillExample>(Object.entries(samples));
const update = (s: OfficialSkill) => !!s.current && !!s.latest && s.latest !== s.current;
const shortcut = (s: OfficialSkill) => s.id === 'film' ? 'Film' : '/' + s.id;
type Catalog = { items: OfficialSkill[]; offline: boolean };
type Tab = 'discover' | 'mine';

function Instructions({ id, digest, label }: { id: string; digest?: string; label: string }) {
  const { t } = usePreferences();
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open || text) return;
    let live = true;
    setFailed(false);
    window.studio.previewOfficialSkill(id, digest).then(
      value => { if (live) setText(value); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [open, id, digest, attempt, text]);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {failed ? <p role="alert">{t('Could not verify the preview. Refresh the catalog or try again.')}
      <button className="quiet" onClick={() => setAttempt(n => n + 1)}>{t('Retry')}</button></p>
      : text ? <pre tabIndex={0}>{text}</pre> : <p role="status">{t('Loading…')}</p>}
  </details>;
}

function Preview({ item, action, busy, close, remove, message }: {
  item: OfficialSkill; action: React.ReactNode; busy: boolean; close(): void; remove(): void; message: React.ReactNode;
}) {
  const { chinese, t } = usePreferences();
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState('');
  const name = chinese ? item.nameZh : item.name;
  const sample = item.sample ?? examples.get(item.id === 'film' ? 'oms' : 'oms-' + item.id);
  const prompt = sample && (chinese ? sample.example : sample.exampleEn);
  const use = (item.id === 'film' ? '' : '/' + item.id + ' ') + (prompt ?? '');
  const undo = item.bundled ? t('Restore built-in') : t('Uninstall');
  return <Dialog label={name} onClose={close} dismissible={!busy}>
    <div className="skill-preview">
      <header>
        {covers.has(item.id) && <img src={covers.get(item.id)} alt="" />}
        <div><h2>{name}</h2><code>{shortcut(item)}</code><p>{chinese ? item.descriptionZh : item.description}</p></div>
        <button className="icon-button" aria-label={t('Close')} disabled={busy} onClick={close}><X size={17} /></button>
      </header>
      <div className="skill-preview-body">
        <div className="skill-versions">
          {item.current && <span>{t('Current version')} · {'v' + item.current}</span>}
          {item.latest && <span>{t('On openmotion.studio')} · {'v' + item.latest}</span>}
        </div>
        <h3>{t('How to use')}</h3>
        <p>{item.id === 'film' ? t('Film is active in every project. Describe the film you want in the chat.') :
          t('Type / in a project chat and select this command for one task.')}</p>
        <div className="skill-example"><span>{use}</span>
          <button className="button" disabled={!item.current} onClick={() => void navigator.clipboard.writeText(use.trim()).then(
            () => setCopied(t('Copied')), () => setCopied(t('Copy failed. Select the example and copy it manually.')))}>
            <Copy size={14}/>{t('Copy')}</button></div>
        {copied && <p role="status">{copied}</p>}
        {sample && <><h3>{t('Sample output')}</h3>
          <ol>{(chinese ? sample.output : sample.outputEn).map((line, i) => <li key={i}>{line}</li>)}</ol></>}
        {item.current && <Instructions key={'local-' + item.current} id={item.id} label={t('Current instructions')} />}
        {item.digest && <Instructions key={item.digest} id={item.id} digest={item.digest} label={t('Preview instructions for v{0}', {0: item.latest!})} />}
      </div>
      {message}
      {confirm && <p>{item.bundled ? t('Remove the downloaded copy and return to v{0}?', {0: item.builtinVersion!}) :
        t('Remove this command from all projects?')}</p>}
      <footer>
        {item.installed && <button className={confirm ? 'button danger' : 'quiet'} disabled={busy}
          onClick={() => confirm ? remove() : setConfirm(true)}>{undo}</button>}
        <span className="spacer" />
        {confirm ? <button className="button" disabled={busy} onClick={() => setConfirm(false)}>{t('Cancel')}</button> : action}
      </footer>
    </div>
  </Dialog>;
}

export function OfficialSkills({ film }: { film?: PluginListing }) {
  const { chinese, t } = usePreferences();
  const library = useSkillLibrary();
  const [catalog, setCatalog] = useState<Catalog>();
  const [tab, setTab] = useState<Tab>('mine');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  async function read(refresh = false) {
    const n = ++generation.current;
    setChecking(true);
    try {
      const next = await window.studio.officialSkills(refresh);
      if (generation.current !== n) return;
      setCatalog(next);
      if (refresh && !next.offline && !next.items.some(update)) setNotice(t('All available skills are up to date.'));
    } catch (e) {
      if (generation.current === n) setError(reason(e));
    } finally {
      if (generation.current === n) setChecking(false);
    }
  }
  useEffect(() => {
    let live = true;
    // Local cards should not wait for the network timeout.
    window.studio.officialSkills('local').then(snapshot => {
      if (live) setCatalog(current => current ?? snapshot);
    }, () => {});
    void read();
    const stop = window.studio.onSettingsChanged(() => void read());
    const focus = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey ||
          document.querySelector('dialog[open]') || (event.target as HTMLElement)?.closest('input,textarea,[contenteditable]')) return;
      event.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', focus);
    return () => { live = false; generation.current++; stop(); window.removeEventListener('keydown', focus); };
  }, []);

  useEffect(() => {
    if (!catalog?.offline || checking || pending) return;
    const online = () => void read(true);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [catalog?.offline, checking, pending]);

  const items: OfficialSkill[] = [...(catalog?.items ?? [])];
  if (film) items.unshift({
    id: 'film', name: 'Film', nameZh: '制作影片', keywords: ['oms'], bundled: true, current: film.version,
    description: 'Create an editable film from a brief and assets, check the frames and export an MP4.', descriptionZh: samples.oms.summary,
  });
  const mine = items.filter(s => s.current);
  const tabs = [['mine', 'My skills', mine.length + (library.skills?.length ?? 0)], ['discover', 'Discover', items.length]] as const;
  const needle = query.trim().toLowerCase();
  const personal = library.skills?.filter(s => ('/' + s.name + ' ' + s.description).toLowerCase().includes(needle)) ?? null;
  const shown = (tab === 'mine' ? mine : items)
    .filter(s => [shortcut(s), s.name, s.nameZh, s.description, s.descriptionZh, ...s.keywords].join(' ').toLowerCase().includes(needle));
  const opened = items.find(s => s.id === selected);
  const clear = () => { setNotice(''); setError(''); };
  async function change(item: OfficialSkill, remove = false) {
    clear();
    setPending(item.id);
    try {
      await window.studio.changeOfficialSkill(item.id, remove ? null : item.digest!);
      await read();
      if (remove) setSelected('');
      setNotice(remove ? t('Removed the downloaded copy of {0}.', {0: shortcut(item)}) :
        t('{0} v{1} is ready. Type / in a project chat to use it.', {0: shortcut(item), 1: item.latest!}));
    } catch (e) { setError(reason(e)); }
    finally { setPending(''); }
  }
  const action = (item: OfficialSkill) => item.digest && <button type="button" className="button primary"
    disabled={!!pending || checking || catalog?.offline} onClick={() => void change(item)}>
    {pending === item.id ? <Loader size={14} className="spin" /> : item.current ? <ArrowUpCircle size={14} /> : <Download size={14} />}
    {item.current ? t('Update') : t('Install')} {'v' + item.latest}
  </button>;
  const message = error ? <p role="alert" className="error">{error}</p> : notice ? <p className="skill-notice" role="status"><Check size={15}/>{notice}</p> : null;
  return <div className="skills-pane skill-browser">
    <div className="page-head">
      <h2 className="page-title">{t('Skills')}</h2>
      <div className="page-tools">
        <label className="page-search"><Search size={15}/><input type="search" aria-label={t('Search skills')} placeholder={t('Search skills')}
          ref={search} value={query} onChange={event => setQuery(event.target.value)} />{!query && <kbd>/</kbd>}</label>
        <SkillActions />
        <div className="segmented" role="tablist" aria-label={t('Skills')}>
          {tabs.map(([id, label, count], i) => <button key={id} role="tab" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1}
            onClick={() => { setTab(id); clear(); }} onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
              event.preventDefault();
              const next = 1 - i;
              event.currentTarget.parentElement!.querySelectorAll('button')[next]!.focus();
              setTab(tabs[next]![0]); clear();
            }}>{t(label)}<span className="count">{count}</span></button>)}
        </div>
      </div>
    </div>
    {catalog?.offline && <p role="status" className="note">{t('Catalog unavailable. Local commands still work.')}
      <button className="quiet" disabled={checking || !!pending} onClick={() => { clear(); void read(true); }}>{t('Retry')}</button>
    </p>}
    {!opened && message}
    <div className="home-playbooks skill-grid">
      {shown.map(s => <article className="home-playbook" key={s.id} data-skill-id={s.id}>
        <button type="button" className="skill-open" onClick={() => { clear(); setSelected(s.id); }}>
          <div className="playbook-art">
            {covers.has(s.id) ? <img src={covers.get(s.id)} alt=""/> : <Sparkles size={42} />}
            {update(s) && <span className="playbook-tag newer">{t('Version {0} is out', {0: s.latest!})}</span>}
          </div>
          <strong title={chinese ? s.nameZh : s.name}>{chinese ? s.nameZh : s.name}</strong>
          <code title={shortcut(s)}>{shortcut(s)}</code>
          <span>{chinese ? s.descriptionZh : s.description}</span>
        </button>
        <div className="skill-card-actions">
          <small data-plugin={s.id === 'film' ? 'skill/film' : undefined}>
            {s.id === 'film' ? t('Always active') : s.installed && s.installed === s.current ? t('Installed') : s.bundled ? t('Built in') : 'openmotion.studio'}
            {s.current && ' · v' + s.current}
          </small>
          {action(s) || <button className="quiet" onClick={() => { clear(); setSelected(s.id); }}>{t('Preview')}</button>}
        </div>
      </article>)}
      {tab === 'mine' && <MySkills skills={personal} error={library.error} />}
    </div>
    {!shown.length && !(tab === 'mine' && personal?.length) && <p className="note">{checking ? t('Loading…') : t('No matches')}</p>}
    {opened && <Preview key={opened.id} item={opened} message={message} busy={!!pending}
      close={() => setSelected('')} action={action(opened)} remove={() => void change(opened, true)} />}
  </div>;
}

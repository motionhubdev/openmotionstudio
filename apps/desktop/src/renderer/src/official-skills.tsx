import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, BookOpen, Check, Clapperboard, ClipboardCheck, Copy, Download, Images, Loader, Mic, Orbit, Search, Sparkles, X } from 'lucide-react';
import { BUILTIN_COMMANDS, BUILTIN_GROUPS } from '../../shared/builtin-commands';
import { matchCommands } from '../../shared/skill-commands';
import type { OfficialSkill } from '../../shared/api';
import { Dialog } from './dialog';
import { usePreferences } from './preferences';
import { reason } from './reason';
import { MySkills, InstallSkillButton, useSkillLibrary } from './skill-panel';
import breakdownArt from './skill-art/video-breakdown.svg';
import recreateArt from './skill-art/video-recreate.svg';
import motionArt from './skill-art/motion-extract.svg';

const covers = new Map([['video-breakdown', breakdownArt], ['video-recreate', recreateArt], ['motion-extract', motionArt]]);
const update = (s: OfficialSkill) => !!s.current && !!s.latest && s.latest !== s.current;
const shortcut = (s: OfficialSkill) => '/' + s.id;
type Catalog = { items: OfficialSkill[]; offline: boolean };
type Tab = 'discover' | 'mine' | 'builtin';

function Example({ text, disabled }: { text: string; disabled?: boolean }) {
  const { t } = usePreferences();
  const [copied, setCopied] = useState('');
  return <>
    <div className="skill-example"><span>{text}</span>
      <button className="button" disabled={disabled} onClick={() => void navigator.clipboard.writeText(text.trim()).then(
        () => setCopied(t('Copied')), () => setCopied(t('Copy failed. Select the example and copy it manually.')))}>
        <Copy size={14}/>{t('Copy')}</button></div>
    {copied && <p role="status">{copied}</p>}
  </>;
}

const groupIcons = { Film: Clapperboard, Playbook: BookOpen, Motion: Orbit, Voice: Mic, Media: Images, Review: ClipboardCheck, Export: Download };
const groups = BUILTIN_GROUPS.map(group => ({ ...group, Icon: groupIcons[group.name],
  commands: BUILTIN_COMMANDS.filter(c => c.group === group.name) }));

function BuiltinDirectory({ query }: { query: string }) {
  const { chinese, t } = usePreferences();
  const [selected, select] = useState<typeof groups[number]>();
  const needle = query.replace(/^\//, '');
  const shown = groups.filter(group => [group.name, group.nameZh, group.description, group.descriptionZh]
    .some(text => text.toLowerCase().includes(needle)) || matchCommands(group.commands, needle).length);
  return <>
    <div className="home-playbooks skill-grid">
      {shown.map(group => <article className="home-playbook" key={group.name} data-builtin={group.name}>
        <button type="button" className="skill-open" onClick={() => select(group)}>
          <span className="playbook-art"><group.Icon size={40} strokeWidth={1.5} aria-hidden /></span>
          <strong>{chinese ? group.nameZh : group.name}</strong>
          <span>{chinese ? group.descriptionZh : group.description}</span>
          <small>{group.commands.map(c => chinese ? c.nameZh : c.name).join(' · ')}</small>
        </button>
      </article>)}
    </div>
    {!shown.length && <p className="note">{t('No matches')}</p>}
    {selected && <Dialog label={chinese ? selected.nameZh : selected.name} onClose={() => select(undefined)}>
      <div className="skill-preview">
        <header>
          <div><h2>{chinese ? selected.nameZh : selected.name}</h2>
            <p>{t('In project chat, choose a command or ask in your own words.')}</p></div>
          <button className="icon-button" aria-label={t('Close')} onClick={() => select(undefined)}><X size={17} /></button>
        </header>
        <div className="skill-preview-body">
          {selected.commands.map(c => <section key={c.id} className="builtin-action">
            <h3>{chinese ? c.nameZh : c.name}<code>{'/' + c.id}</code></h3>
            <p>{chinese ? c.descriptionZh : c.description}</p>
            <Example text={chinese ? c.exampleZh : c.example} />
          </section>)}
        </div>
      </div>
    </Dialog>}
  </>;
}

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
  const name = chinese ? item.nameZh : item.name;
  const { sample } = item;
  const prompt = sample && (chinese ? sample.example : sample.exampleEn);
  const use = shortcut(item) + ' ' + (prompt ?? '');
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
        <p>{t('Type / in a project chat and select this command for one task.')}</p>
        <Example text={use} disabled={!item.current} />
        {item.current && <p className="note">{t('To customize it, select /{0} in chat and ask the assistant to save your changes as a personal skill. Review the draft before saving.', {0: item.id})}</p>}
        {sample && <><h3>{t('Sample output')}</h3>
          <ol>{(chinese ? sample.output : sample.outputEn).map((line, i) => <li key={i}>{line}</li>)}</ol></>}
        {item.current && <Instructions key={'local-' + item.current} id={item.id} label={t('Current instructions')} />}
        {item.digest && <Instructions key={item.digest} id={item.id} digest={item.digest} label={t('Preview instructions for v{0}', {0: item.latest!})} />}
      </div>
      {message}
      {confirm && <p>{t('Remove this command from all projects?')}</p>}
      <footer>
        {item.current && <button className={confirm ? 'button danger' : 'quiet'} disabled={busy}
          onClick={() => confirm ? remove() : setConfirm(true)}>{t('Uninstall')}</button>}
        <span className="spacer" />
        {confirm ? <button className="button" disabled={busy} onClick={() => setConfirm(false)}>{t('Cancel')}</button> : action}
      </footer>
    </div>
  </Dialog>;
}

export function OfficialSkills() {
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

  async function read(refresh: boolean | 'local' = false) {
    const n = ++generation.current;
    setChecking(true);
    try {
      const next = await window.studio.officialSkills(refresh);
      if (generation.current !== n) return;
      setCatalog(next);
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

  const items = catalog?.items ?? [];
  const mine = items.filter(s => s.current);
  const discover = items.filter(s => s.listed);
  const tabs = [['mine', 'My skills', catalog && library.skills ? mine.length + library.skills.length : null],
    ['builtin', 'Built-in commands', groups.length],
    ['discover', 'Discover', !catalog || catalog.offline || checking ? null : discover.length]] as const;
  const searchLabel = tab === 'builtin' ? t('Search commands') : t('Search skills');
  const needle = query.trim().toLowerCase();
  const personal = library.skills?.filter(s => ('/' + s.name + ' ' + s.description).toLowerCase().includes(needle)) ?? null;
  const shown = (tab === 'mine' ? mine : discover)
    .filter(s => [shortcut(s), s.name, s.nameZh, s.description, s.descriptionZh, ...s.keywords].join(' ').toLowerCase().includes(needle));
  const opened = items.find(s => s.id === selected);
  const clear = () => { setNotice(''); setError(''); };
  async function change(item: OfficialSkill, remove = false) {
    clear();
    setPending(item.id);
    try {
      await window.studio.changeOfficialSkill(item.id, remove ? null : item.digest!);
      await read(catalog?.offline ? 'local' : false);
      if (remove) setSelected('');
      setNotice(remove ? t('Uninstalled {0}.', {0: shortcut(item)}) :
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
        <label className="page-search"><Search size={15}/><input type="search" aria-label={searchLabel} placeholder={searchLabel}
          ref={search} value={query} onChange={event => setQuery(event.target.value)} />{!query && <kbd>/</kbd>}</label>
        {tab !== 'builtin' && <InstallSkillButton />}
        <div className="segmented" role="tablist" aria-label={t('Skills')}>
          {tabs.map(([id, label, count], i) => <button key={id} role="tab" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1}
            onClick={() => { setTab(id); clear(); }} onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
              event.preventDefault();
              const next = (i + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
              event.currentTarget.parentElement!.querySelectorAll('button')[next]!.focus();
              setTab(tabs[next]![0]); clear();
            }}>{t(label)}{count !== null && <span className="count">{count}</span>}</button>)}
        </div>
      </div>
    </div>
    {tab === 'builtin' ? <BuiltinDirectory query={needle} /> : <>
    {catalog?.offline && <p role="status" className="note">{t('The catalog is unavailable. Installed skills still work offline.')}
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
          <small>
            {s.current ? t('Installed') : 'openmotion.studio'}
            {s.current && ' · v' + s.current}
          </small>
          {action(s)}
        </div>
      </article>)}
      {tab === 'mine' && <MySkills skills={personal} error={library.error} />}
    </div>
    {!shown.length && !error && (tab === 'mine' ? personal && !personal.length && catalog : !catalog?.offline) && (
      tab === 'discover' && checking ? <p className="note">{t('Loading…')}</p> :
      needle ? <p className="note">{t('No matches')}</p> :
      tab === 'mine' ? <div className="skill-empty">
        <p className="note">{t('No skills installed yet.')}</p>
        {!catalog?.offline && <button className="button" onClick={() => { clear(); setTab('discover'); }}>{t('Discover skills')}</button>}
      </div> : <p className="note">{t('No skills available yet.')}</p>
    )}
    {opened && <Preview key={opened.id} item={opened} message={message} busy={!!pending}
      close={() => setSelected('')} action={action(opened)} remove={() => void change(opened, true)} />}
    </>}
  </div>;
}

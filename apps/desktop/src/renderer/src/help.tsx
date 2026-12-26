import { useState } from 'react';
import { BUILTIN_COMMANDS, BUILTIN_GROUPS } from '../../shared/builtin-commands';
import { matchCommands } from '../../shared/skill-commands';
import { Example, SkillNotice } from './skill-panel';
import { useToast } from './toast';
import { Dialog } from './dialog';
import { Folder, Search, X, BookOpen, Clapperboard, ClipboardCheck, Download, Images, Mic, Orbit } from 'lucide-react';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';

const mod = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl';
const shortcuts = [
  ['New film', [mod, 'N']],
  ['Import project', [mod, 'O']],
  ['Settings', [mod, ',']],
  ['Search projects', ['/']],
  ['Play or pause', ['Space']],
  ['Show editor shortcuts', ['?']],
] as const;

const groupIcons = { Film: Clapperboard, Playbook: BookOpen, Motion: Orbit, Voice: Mic, Media: Images, Review: ClipboardCheck, Export: Download };
const groups = BUILTIN_GROUPS.map(group => ({ ...group, Icon: groupIcons[group.name],
  commands: BUILTIN_COMMANDS.filter(c => c.group === group.name) }));

function BuiltinDirectory() {
  const { notify, toast } = useToast();
  const [query, setQuery] = useState('');
  const { chinese, t } = usePreferences();
  const [selected, select] = useState<typeof groups[number]>();
  const needle = query.trim().toLowerCase().replace(/^\//, '');
  const shown = groups.filter(group => [group.name, group.nameZh, group.description, group.descriptionZh]
    .some(text => text.toLowerCase().includes(needle)) || matchCommands(group.commands, needle).length);
  return <SkillNotice.Provider value={notify}>
    <section className="command-help" aria-labelledby="help-commands">
    {toast}
    <header className="command-help-head">
      <h2 id="help-commands">{t('Built-in commands')}</h2>
      <label className="page-search"><Search size={15}/><input type="search" aria-label={t('Search commands')} placeholder={t('Search commands')} value={query} onChange={e => setQuery(e.target.value)} /></label>
    </header>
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
          {selected.commands.map(c => <article key={c.id} className="builtin-action">
            <h3>{chinese ? c.nameZh : c.name}<code>{'/' + c.id}</code></h3>
            <p>{chinese ? c.descriptionZh : c.description}</p>
            <Example text={chinese ? c.exampleZh : c.example} />
          </article>)}
        </div>
      </div>
    </Dialog>}
    </section>
  </SkillNotice.Provider>;
}

export function HelpPage() {
  const { t } = usePreferences();
  const [error, setError] = useState('');

  return (
    <div className="home-help">
      <h1 className="home-title">{t('Help')}</h1>
      <section aria-labelledby="help-start">
        <h2 id="help-start">{t('Getting started')}</h2>
        <ol>
          <li>{t('Start with a playbook or describe a new film on Home. Playbooks create independent copies in your default workspace, which you can change under Settings → General.')}</li>
          <li>{t('In the editor, use the outline and timeline to find a scene. Select a layer or mark an area in the preview to show the assistant what to change.')}</li>
          <li>{t('Technical checks run automatically. Open Checks beside Export to see issues. To undo file changes, open Version history from the project menu.')}</li>
        </ol>
        <p>{t('Projects are stored in folders on your computer. Active tasks can keep running in the tray after you close a project window.')}</p>
      </section>
      <BuiltinDirectory />
      <section aria-labelledby="help-troubleshooting">
        <h2 id="help-troubleshooting">{t('Troubleshooting')}</h2>
        <details>
          <summary>{t('The assistant cannot connect')}</summary>
          <p>{t('For the built-in assistant, go to Settings, Assistants, open the model service marked Active and test its connection. Check the endpoint, model name and API key. If you use a coding agent such as Codex or Claude Code, check its installation and sign-in on its page there.')}</p>
        </details>
        <details>
          <summary>{t('The preview or export fails')}</summary>
          <p>{t('Read the error shown in the preview or export review. If the editor offers to send the issue to the assistant, use that action to include the error in your request. Run the check again after the next successful build.')}</p>
        </details>
      </section>
      <section aria-labelledby="help-shortcuts">
        <h2 id="help-shortcuts">{t('Keyboard shortcuts')}</h2>
        <dl>
          {shortcuts.map(([label, keys]) => (
            <div key={label}>
              <dt>{t(label)}</dt>
              <dd>{keys.map(key => <kbd key={key}>{key}</kbd>)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="help-diagnostics">
        <h2 id="help-diagnostics">{t('Diagnostics')}</h2>
        <p>{t('Local runtime logs help diagnose startup, build and export failures.')}</p>
        <button className="button" onClick={() => {
          setError('');
          void window.studio.showLogs().catch(e => setError(reason(e)));
        }}>
          <Folder size={16} aria-hidden="true" /> {t('Open logs folder')}
        </button>
        {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
      </section>
    </div>
  );
}

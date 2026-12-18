// The person's own skills (ADR 0065) on Settings → Skills: each skill installed or edited there, uninstalled to the
// trash. Create a skill says how one is made, by asking a film's agent to keep what was learnt (draft_skill); writing
// one by hand is its quiet way out. A skill is installed from what `npx skills add` is given, another agent's skills, a
// folder or a file, and shown whole before anything is written. The panel that edits one is also the one an agent's
// draft opens in.

import { ArrowLeft, Bot, Check, ChevronRight, Copy, Download, FileArchive, FolderOpen, Loader, Pencil, ScrollText, Search, Sparkles, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentSkill, ChatItem, SkillChoices, SkillFields, SkillPreview, SkillSource, SkillView } from '../../shared/api';
import { Dialog } from './dialog';
import { SystemMessage, Translated, usePreferences } from './preferences';
import { reason } from './reason';

/** A skill's name as the name field suggests one: an identifier, never translated. */
const EXAMPLE_NAME = 'brand-acme';
/** What the address field suggests, as `npx skills add` is given it: never translated. */
const EXAMPLE_ADDRESS = 'owner/repo@skill-name';
/** The command a pasted line may start with, which the field already shows. */
const COMMAND = 'npx skills add';
/** What the address field takes, each with what it is: the forms are `npx skills add`'s, never translated. */
const ADDRESS_FORMS: [string, string][] = [
  ['owner/repo', 'A GitHub repository: pick one of its skills'],
  ['owner/repo@skill-name', 'One skill of it, by name'],
  ['https://github.com/…/tree/main/skills/…', 'A folder of it'],
  ['https://…/SKILL.md', 'A SKILL.md, a .skill or a .zip on the web'],
];
const PASTED_COMMAND = /^\s*(?:npx|pnpx|bunx|pnpm dlx|yarn dlx)\s+skills(?:@\S+)?\s+add\s+/;

/** The person's skills, read again whenever any window changes them. */
export function useSkillLibrary(): { skills: SkillView[] | null; error: string | null } {
  const [skills, setSkills] = useState<SkillView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const read = () =>
      window.studio.skills().then(
        (found) => live && (setSkills(found), setError(null)),
        (e) => live && setError(reason(e)),
      );
    void read();
    const stop = window.studio.onSettingsChanged(() => void read());
    return () => {
      live = false;
      stop();
    };
  }, []);
  return { skills, error };
}

/** How a skill came in, in a few words. */
function originText(skill: SkillView, tr: ReturnType<typeof usePreferences>['t']): string {
  if (!skill.origin) return '';
  return skill.origin.kind === 'made' ? tr('Made by you') : tr('Installed from {0}', { 0: skill.origin.from });
}

/**
 * Settings' Skills page down to the person's own: its heading with Install and Create, then My skills, a row each with
 * Edit and Uninstall. The skills built into the Studio follow it on the page (settings.tsx).
 */
export function MySkills({ skills, error }: { skills: SkillView[] | null; error: string | null }) {
  const { t: tr } = usePreferences();
  const [editing, setEditing] = useState<{ name: string | null } | null>(null);
  const [creating, setCreating] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [uninstalling, setUninstalling] = useState<SkillView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  async function run(what: string, work: () => Promise<unknown>) {
    setBusy(what);
    setFailed(null);
    try {
      await work();
    } catch (e) {
      setFailed(reason(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
    <div className="skills-head">
      <div>
        <h2 className="page-title"><Translated text="Skills" /></h2>
        <p className="note"><Translated text="A skill is what you learnt making a film, kept for the next. Name it with / in any film's conversation, and the agent follows it there." /></p>
      </div>
      <button type="button" className="button" data-action="install-skill" onClick={() => setInstalling(true)}>
        <Download size={14} /> {tr('Install a skill')}
      </button>
      <button type="button" className="button primary" data-action="create-skill" onClick={() => setCreating(true)}>
        <Sparkles size={14} /> {tr('Create a skill')}
      </button>
    </div>
    <section className="my-skills" aria-labelledby="my-skills-head">
      <h3 id="my-skills-head">{tr('My skills')} <span className="note"><Translated text="Kept in ~/.oms/skills, shared by every project." /></span></h3>
      {(failed || error) && <p className="error" role="alert"><SystemMessage text={(failed || error)!} error /></p>}
      {!skills ? (
        !error && <p className="note"><Loader size={12} className="spin" /> <Translated text="Loading skills…" /></p>
      ) : !skills.length ? (
        <p className="note"><Translated text="No skills of your own yet." /></p>
      ) : (
        <ul>
          {skills.map((skill) => (
            <li key={skill.name} className="skill-row" data-skill={skill.name}>
              <span className="skill-name">/{skill.name}</span>
              {skill.broken ? (
                <span className="skill-text error"><SystemMessage text={skill.broken} error /></span>
              ) : (
                <span className="skill-text" title={skill.description}>{skill.description}</span>
              )}
              {!skill.broken && <span className="skill-origin">{originText(skill, tr)}</span>}
              {!skill.broken && (
                <button type="button" className="quiet" data-action="edit-skill" onClick={() => setEditing({ name: skill.name })}>
                  <Pencil size={14} /> {tr('Edit')}
                </button>
              )}
              <button type="button" className="quiet" data-action="uninstall-skill" disabled={busy !== null} onClick={() => setUninstalling(skill)}>
                {busy === skill.name && <Loader size={14} className="spin" />}
                {tr('Uninstall')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <CreateSkill
          onClose={() => setCreating(false)}
          onWrite={() => {
            setCreating(false);
            setEditing({ name: null });
          }}
        />
      )}
      {editing && <SkillPanel name={editing.name} onClose={() => setEditing(null)} save={(fields) => window.studio.saveSkill(editing.name, fields)} />}
      {installing && <InstallSkill onClose={() => setInstalling(false)} />}
      {uninstalling && (
        <Dialog label={tr('Uninstall {0}?', { 0: uninstalling.name })} onClose={() => setUninstalling(null)}>
          <h2>{tr('Uninstall {0}?', { 0: uninstalling.name })}</h2>
          <p>{tr('Its folder goes to the trash, where you can still find it. A conversation that named it can no longer send until you remove it there.')}</p>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => setUninstalling(null)}>{tr('Cancel')}</button>
            <button
              type="button"
              className="button primary"
              data-action="confirm-uninstall-skill"
              onClick={() => {
                const skill = uninstalling;
                setUninstalling(null);
                void run(skill.name, () => window.studio.uninstallSkill(skill.name));
              }}
            >
              {tr('Uninstall')}
            </button>
          </div>
        </Dialog>
      )}
    </section>
    </>
  );
}

/**
 * How a skill is made: from what was learnt making a film, by asking the agent there to keep it as one (draft_skill),
 * whose card the person reads and saves. Writing one by hand is the quiet way out.
 */
function CreateSkill({ onClose, onWrite }: { onClose(): void; onWrite(): void }) {
  const { t: tr } = usePreferences();
  const [copied, setCopied] = useState(false);
  const ask = tr('Keep what we settled in this film (its colours, type and pace) as a skill, for films like it.');
  return (
    <Dialog label={tr('Create a skill')} onClose={onClose}>
      <div className="create-skill">
        <h2>{tr('Create a skill')}</h2>
        <p className="lead">{tr('A skill is what you learnt making a film, kept for the next. Make it where you learnt it: in the film, ask the agent to keep it.')}</p>
        <ol className="create-skill-steps">
          <li>
            <span className="step-number" aria-hidden="true">1</span>
            <div>
              <strong>{tr('Once a film looks right, ask its agent')}</strong>
              <div className="create-skill-ask">
                <q>{ask}</q>
                <button
                  type="button"
                  className="quiet"
                  data-action="copy-skill-ask"
                  onClick={() =>
                    void navigator.clipboard.writeText(ask).then(
                      () => setCopied(true),
                      () => setCopied(false),
                    )
                  }
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? tr('Copied') : tr('Copy')}
                </button>
              </div>
            </div>
          </li>
          <li>
            <span className="step-number" aria-hidden="true">2</span>
            <div>
              <strong>{tr('Read its draft, then save it')}</strong>
              <p>{tr('The agent puts the skill on a card in the conversation. Nothing is kept until you save it, and you can change it first.')}</p>
            </div>
          </li>
          <li>
            <span className="step-number" aria-hidden="true">3</span>
            <div>
              <strong>{tr('Name it with / when you need it')}</strong>
              <p>{tr('In any film, type / in a message and pick it: the agent follows it for that conversation.')}</p>
            </div>
          </li>
        </ol>
        <div className="actions">
          <button type="button" className="quiet" data-action="write-skill" onClick={onWrite}>
            <Pencil size={14} /> {tr('Write one yourself')}
          </button>
          <span className="spacer" />
          <button type="button" className="button primary" data-autofocus onClick={onClose}>{tr('Got it')}</button>
        </div>
      </div>
    </Dialog>
  );
}

type InstallTab = 'address' | 'agents' | 'files';

/**
 * Installing a skill, in one dialog of two steps. First where it comes from, on three tabs: what `npx skills add` is
 * given, pasted after the command the field shows (a repository holding several lists them to pick from); the skills
 * other agents keep; a folder or a file. Then the skill read, shown whole, installed only once the person says so; Back
 * returns to where it was picked.
 */
function InstallSkill({ onClose }: { onClose(): void }) {
  const { t: tr } = usePreferences();
  const [tab, setTab] = useState<InstallTab>('address');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<(SkillChoices & { address: string }) | null>(null);
  const [filter, setFilter] = useState('');
  const [agents, setAgents] = useState<AgentSkill[] | null>(null);
  const [preview, setPreview] = useState<SkillPreview | null>(null);
  useEffect(() => {
    let live = true;
    window.studio.agentSkills().then(
      (found) => live && setAgents(found),
      () => live && setAgents([]),
    );
    return () => {
      live = false;
    };
  }, []);
  async function read(what: string, source: SkillSource) {
    setBusy(what);
    setError(null);
    try {
      const found = await window.studio.previewSkill(source);
      if (!found) return;
      if ('choices' in found) {
        setChoices({ ...found, address: typeof source === 'object' && 'address' in source ? source.address : '' });
        setFilter('');
      } else setPreview(found);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(null);
    }
  }
  const typed = address.trim();
  const tabs: [InstallTab, string, number | null][] = [
    ['address', 'From the web', null],
    ['agents', 'Your other agents', agents ? agents.length : null],
    ['files', 'A folder or a file', null],
  ];
  const shown = choices
    ? choices.choices.filter((c) => !filter.trim() || `${c.name} ${c.description}`.toLowerCase().includes(filter.trim().toLowerCase()))
    : [];
  const places = agents ? [...new Set(agents.map((a) => a.where))] : [];
  return (
    <Dialog label={preview ? tr('Install {0}?', { 0: preview.fields.name }) : tr('Install a skill')} onClose={onClose} dismissible={busy === null}>
      <div className="install-skill">
        {preview ? (
          <InstallPreview preview={preview} onBack={() => setPreview(null)} onDone={onClose} />
        ) : (
          <>
            <header className="install-skill-head">
              <h2>{tr('Install a skill')}</h2>
              <p className="note">{tr('Only its SKILL.md is installed, as text you read first; nothing is run. Once installed, name it with / in a message.')}</p>
            </header>
            <div className="segmented install-skill-tabs" role="tablist" aria-label={tr('Install from')}>
              {tabs.map(([id, label, count], i) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`install-skill-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`install-skill-panel-${id}`}
                  data-install-tab={id}
                  onClick={() => {
                    setTab(id);
                    setError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                    event.preventDefault();
                    const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]![0];
                    setTab(next);
                    document.getElementById(`install-skill-tab-${next}`)?.focus();
                  }}
                >
                  {tr(label)}
                  {count !== null && count > 0 && <span className="count">{count}</span>}
                </button>
              ))}
            </div>
            <div className="install-skill-panel" role="tabpanel" id={`install-skill-panel-${tab}`} aria-labelledby={`install-skill-tab-${tab}`}>
              {tab === 'address' ? (
                <>
                  <form
                    className="skill-address"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (typed) void read('address', { address: typed });
                    }}
                  >
                    <div className="skill-address-field">
                      <span className="command" aria-hidden="true">
                        <Terminal size={14} />
                        <span className="mono">{COMMAND}</span>
                      </span>
                      <input
                        type="text"
                        className="mono"
                        aria-label={tr('What follows npx skills add')}
                        value={address}
                        placeholder={EXAMPLE_ADDRESS}
                        spellCheck={false}
                        autoFocus
                        data-autofocus
                        onChange={(e) => {
                          setAddress(e.target.value.replace(PASTED_COMMAND, ''));
                          setChoices(null);
                          setError(null);
                        }}
                      />
                      <button type="submit" className="button primary" data-action="read-skill-address" disabled={!typed || busy !== null}>
                        {busy === 'address' ? <Loader size={14} className="spin" /> : <Search size={14} />}
                        {tr('Find')}
                      </button>
                    </div>
                  </form>
                  {busy === 'address' ? (
                    <p className="note install-skill-status"><Loader size={12} className="spin" /> {tr('Downloading {0}…', { 0: typed })}</p>
                  ) : choices ? (
                    <div className="skill-results">
                      <div className="skill-results-head">
                        <span>{tr('{0} holds {1} skills: choose one.', { 0: choices.from, 1: choices.choices.length })}</span>
                        {choices.choices.length > 6 && (
                          <input type="search" className="skill-results-filter" value={filter} placeholder={tr('Filter')} aria-label={tr('Filter')} onChange={(e) => setFilter(e.target.value)} />
                        )}
                      </div>
                      <ul className="skill-rows">
                        {shown.map((choice) => (
                          <li key={choice.name}>
                            <button type="button" className="skill-row" data-skill-choice={choice.name} disabled={busy !== null} onClick={() => void read(choice.name, { address: choices.address, skill: choice.name })}>
                              <span className="skill-row-text">
                                <strong className="mono">{choice.name}</strong>
                                <span>{choice.description}</span>
                              </span>
                              {busy === choice.name ? <Loader size={14} className="spin" /> : <ChevronRight size={14} aria-hidden="true" />}
                            </button>
                          </li>
                        ))}
                        {!shown.length && <li className="note skill-rows-empty">{tr('No skill matches {0}.', { 0: filter.trim() })}</li>}
                      </ul>
                    </div>
                  ) : (
                    <div className="skill-address-help">
                      <span className="label">{tr('It takes')}</span>
                      <ul>
                        {ADDRESS_FORMS.map(([form, what]) => (
                          <li key={form}>
                            <code>{form}</code>
                            <span>{tr(what)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : tab === 'agents' ? (
                agents === null ? (
                  <p className="note install-skill-status"><Loader size={12} className="spin" /> {tr('Looking in ~/.agents, ~/.claude and ~/.codex…')}</p>
                ) : !agents.length ? (
                  <div className="install-skill-empty">
                    <Bot size={20} aria-hidden="true" />
                    <p>{tr('No skills in ~/.agents/skills, ~/.config/agents/skills, ~/.claude/skills or ~/.codex/skills.')}</p>
                    <p className="note">{tr('Skills you install for Claude Code, Codex or with npx skills add -g are listed here.')}</p>
                  </div>
                ) : (
                  <div className="skill-results">
                    {places.map((where) => (
                      <section key={where} className="skill-place">
                        <h3 className="label mono">{where}</h3>
                        <ul className="skill-rows">
                          {agents.filter((a) => a.where === where).map((skill) => (
                            <li key={skill.key}>
                              <button type="button" className="skill-row" data-agent-skill={skill.name} disabled={busy !== null} onClick={() => void read(skill.key, { agent: skill.key })}>
                                <span className="skill-row-text">
                                  <strong className="mono">
                                    {skill.name}
                                    {skill.installed && <span className="badge">{tr('Installed')}</span>}
                                  </strong>
                                  <span>{skill.description}</span>
                                </span>
                                {busy === skill.key ? <Loader size={14} className="spin" /> : <ChevronRight size={14} aria-hidden="true" />}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                )
              ) : (
                <div className="skill-sources">
                  <button type="button" className="skill-source" data-action="install-skill-folder" disabled={busy !== null} onClick={() => void read('folder', 'folder')}>
                    {busy === 'folder' ? <Loader size={20} className="spin" /> : <FolderOpen size={20} aria-hidden="true" />}
                    <strong>{tr('A folder')}</strong>
                    <span>{tr('One that holds a SKILL.md')}</span>
                  </button>
                  <button type="button" className="skill-source" data-action="install-skill-file" disabled={busy !== null} onClick={() => void read('file', 'file')}>
                    {busy === 'file' ? <Loader size={20} className="spin" /> : <FileArchive size={20} aria-hidden="true" />}
                    <strong>{tr('A file')}</strong>
                    <span>{tr('A SKILL.md under any name, or a .skill or .zip')}</span>
                  </button>
                </div>
              )}
              {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
            </div>
            <div className="actions">
              <span className="spacer" />
              <button type="button" className="quiet" onClick={onClose} disabled={busy !== null}>{tr('Cancel')}</button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The second step: a skill read, shown whole with where it came from and what is left behind, installed once asked. */
function InstallPreview({ preview, onBack, onDone }: { preview: SkillPreview; onBack(): void; onDone(): void }) {
  const { t: tr } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function install() {
    setBusy(true);
    setError(null);
    try {
      await window.studio.installSkill(preview.id);
      onDone();
    } catch (e) {
      setError(reason(e));
      setBusy(false);
    }
  }
  return (
    <div className="skill-preview" data-skill-preview={preview.fields.name}>
      <button type="button" className="quiet back" data-action="back-to-sources" disabled={busy} onClick={onBack}>
        <ArrowLeft size={14} /> {tr('Back')}
      </button>
      <h2>{tr('Install {0}?', { 0: preview.fields.name })}</h2>
      <p className="lead">{preview.fields.description}</p>
      <dl className="skill-facts">
        <dt>{tr('From')}</dt>
        <dd className="mono">{preview.from}</dd>
        {preview.left.length > 0 && (
          <>
            <dt>{tr('Left behind')}</dt>
            <dd className="mono">{preview.left.join(', ')}</dd>
          </>
        )}
      </dl>
      {preview.replaces && <p className="warning">{tr('You have a skill named {0}: installing moves it to the trash and puts this one in its place.', { 0: preview.fields.name })}</p>}
      <p className="hint">{tr('The agent is given this text, as it is, whenever you name the skill.')}</p>
      <pre className="skill-text mono">{preview.text}</pre>
      {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
      <div className="actions">
        <span className="spacer" />
        <button type="button" className="quiet" onClick={onDone} disabled={busy}>{tr('Cancel')}</button>
        <button type="button" className="button primary" data-action="confirm-install-skill" disabled={busy} onClick={() => void install()}>
          {busy && <Loader size={14} className="spin" />}
          {preview.replaces ? tr('Replace') : tr('Install')}
        </button>
      </div>
    </div>
  );
}

/**
 * A skill's name, description and instructions, as fields: one of the person's (`name`) read first, a new one empty, or
 * an agent's draft (`draft`). Saving is the caller's (`save`); its refusal shows here.
 */
export function SkillPanel({ name = null, draft, previous, save, onClose, onSaved }: { name?: string | null; draft?: SkillFields; /** The instructions a draft changes, to read beside it. */ previous?: { name: string; body: string }; save(fields: SkillFields): Promise<unknown>; onClose(): void; onSaved?(): void }) {
  const { t: tr } = usePreferences();
  const [fields, setFields] = useState<SkillFields | null>(draft ?? (name === null ? { name: '', description: '', body: '' } : null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (name === null || draft) return;
    let live = true;
    window.studio.skillText(name).then(
      (read) => live && setFields(read),
      (e) => live && setError(reason(e)),
    );
    return () => {
      live = false;
    };
  }, [name, draft]);
  async function submit() {
    if (!fields) return;
    setBusy(true);
    setError(null);
    try {
      await save(fields);
      onSaved?.();
      onClose();
    } catch (e) {
      setError(reason(e));
      setBusy(false);
    }
  }
  const set = (change: Partial<SkillFields>) => setFields((current) => (current ? { ...current, ...change } : current));
  const title = name === null && !draft ? tr('New skill') : tr('Edit {0}', { 0: fields?.name || name || '' });
  return (
    <Dialog label={title} onClose={onClose} dismissible={!busy}>
      <form
        className="skill-panel"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2>{title}</h2>
        {!fields ? (
          error ? <p className="error" role="alert"><SystemMessage text={error} error /></p> : <p className="note"><Loader size={12} className="spin" /> <Translated text="Loading skills…" /></p>
        ) : (
          <>
            <div className="fields">
              <label className="wide">
                {tr('Name')}
                <input type="text" className="mono" value={fields.name} placeholder={EXAMPLE_NAME} spellCheck={false} onChange={(e) => set({ name: e.target.value })} />
                <small className="hint">{tr('Lowercase letters, digits and hyphens, as brand-acme.')}</small>
              </label>
              <label className="wide">
                {tr('Description')}
                <textarea rows={2} value={fields.description} maxLength={1024} onChange={(e) => set({ description: e.target.value })} />
                <small className="hint">{tr('What it holds and for which films, shown when you pick it. {0}/1024', { 0: fields.description.length })}</small>
              </label>
              <label className="wide">
                {tr('Instructions')}
                <textarea className="mono skill-body" rows={14} value={fields.body} spellCheck={false} onChange={(e) => set({ body: e.target.value })} />
              </label>
            </div>
            {previous && (
              <details className="skill-previous">
                <summary>{tr('The instructions of {0} now', { 0: previous.name })}</summary>
                <pre className="skill-text mono">{previous.body}</pre>
              </details>
            )}
            {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
            <div className="actions">
              <span className="spacer" />
              <button type="button" className="quiet" onClick={onClose} disabled={busy}>{tr('Cancel')}</button>
              <button type="submit" className="button primary" data-action="save-skill" disabled={busy}>
                {busy && <Loader size={14} className="spin" />}
                {tr('Save')}
              </button>
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}

/**
 * A skill an agent drafted (`draft_skill`): a card in the conversation that saves it as it is, or opens the panel to
 * change it first. Nothing is written until the person saves; a saved skill acts only once they name it with /.
 */
export function SkillDraftCard({ item }: { item: Extract<ChatItem, { kind: 'skill-draft' }> }) {
  const { t: tr } = usePreferences();
  const { draft } = item;
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields: SkillFields = { name: draft.name, description: draft.description, body: draft.body };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await window.studio.saveSkillDraft(draft.id, fields);
    } catch (e) {
      setError(reason(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="ask-card skill-draft-card" role="group" aria-label={tr('A skill drafted for you')}>
      <span className="eyebrow">{draft.replaces ? tr('A change to your skill {0}', { 0: draft.replaces }) : tr('A skill drafted for you')}</span>
      <p>
        <strong className="mono">{item.saved ?? draft.name}</strong>
      </p>
      {item.saved ? (
        <small>
          <Check size={12} /> {tr('Saved as {0}. Name it with / in a message to use it.', { 0: item.saved })}
        </small>
      ) : (
        <>
          <p>{draft.description}</p>
          {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
          <div className="ask-options">
            <button type="button" className="button primary" data-action="save-skill-draft" disabled={saving} onClick={() => void save()}>
              <ScrollText size={14} />
              {saving ? tr('Saving…') : tr('Save the skill')}
            </button>
            <button type="button" className="button quiet" disabled={saving} onClick={() => setOpen(true)}>
              {tr('Read it first…')}
            </button>
          </div>
        </>
      )}
      {open && !item.saved && (
        <SkillPanel
          draft={fields}
          {...(draft.replaces && draft.previous !== undefined ? { previous: { name: draft.replaces, body: draft.previous } } : {})}
          save={(changed) => window.studio.saveSkillDraft(draft.id, changed)}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

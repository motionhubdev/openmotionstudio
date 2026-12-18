// The person's own skills (ADR 0065) on Plugins → Skills: each skill installed, made or edited there, uninstalled to
// the trash; a skill installed from a folder or a .skill or .zip file is shown whole before anything is written. The
// panel that edits one is also the one an agent's draft opens in (draft_skill).

import { Check, FileArchive, FolderOpen, Loader, Pencil, Plus, ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChatItem, SkillFields, SkillPreview, SkillView } from '../../shared/api';
import { Dialog } from './dialog';
import { SystemMessage, Translated, usePreferences } from './preferences';
import { reason } from './reason';

/** A skill's name as the name field suggests one: an identifier, never translated. */
const EXAMPLE_NAME = 'brand-acme';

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

/** My skills: their rows with Edit and Uninstall, and New and Install at the head. */
export function MySkills({ skills, error }: { skills: SkillView[] | null; error: string | null }) {
  const { t: tr } = usePreferences();
  const [editing, setEditing] = useState<{ name: string | null } | null>(null);
  const [preview, setPreview] = useState<SkillPreview | null>(null);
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
    <section className="my-skills" aria-labelledby="my-skills-head">
      <div className="my-skills-head">
        <h3 id="my-skills-head" className="label">{tr('My skills')}</h3>
        <span className="spacer" />
        <button type="button" className="quiet" data-action="new-skill" onClick={() => setEditing({ name: null })}>
          <Plus size={14} /> {tr('New skill')}
        </button>
        <button type="button" className="quiet" data-action="install-skill-folder" disabled={busy !== null} onClick={() => void run('folder', async () => setPreview(await window.studio.previewSkill('folder')))}>
          {busy === 'folder' ? <Loader size={14} className="spin" /> : <FolderOpen size={14} />} {tr('Install from a folder')}
        </button>
        <button type="button" className="quiet" data-action="install-skill-file" disabled={busy !== null} onClick={() => void run('file', async () => setPreview(await window.studio.previewSkill('file')))}>
          {busy === 'file' ? <Loader size={14} className="spin" /> : <FileArchive size={14} />} {tr('Install from a file')}
        </button>
      </div>
      <p className="note"><Translated text="Your own skills: name one with / in a message, and the agent follows it for that conversation." /></p>
      {(failed || error) && <p className="error" role="alert"><SystemMessage text={(failed || error)!} error /></p>}
      {!skills ? (
        !error && <p className="note"><Loader size={12} className="spin" /> <Translated text="Loading skills…" /></p>
      ) : !skills.length ? (
        <p className="note"><Translated text="No skills of your own yet." /></p>
      ) : (
        <ul>
          {skills.map((skill) => (
            <li key={skill.name} className="plugin-row" data-skill={skill.name}>
              <span className="avatar" aria-hidden="true"><ScrollText size={14} /></span>
              <span className="who">
                <strong>{skill.name}</strong>
                {skill.broken ? (
                  <span className="error"><SystemMessage text={skill.broken} error /></span>
                ) : (
                  <span className="mono" title={skill.description}>{[skill.description, originText(skill, tr)].filter(Boolean).join(' · ')}</span>
                )}
              </span>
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
      {editing && <SkillPanel name={editing.name} onClose={() => setEditing(null)} save={(fields) => window.studio.saveSkill(editing.name, fields)} />}
      {preview && <InstallPreview preview={preview} onClose={() => setPreview(null)} />}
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
  );
}

/** A skill read from a folder or a file, shown whole with what is left behind, installed only once the person says so. */
function InstallPreview({ preview, onClose }: { preview: SkillPreview; onClose(): void }) {
  const { t: tr } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function install() {
    setBusy(true);
    setError(null);
    try {
      await window.studio.installSkill(preview.id);
      onClose();
    } catch (e) {
      setError(reason(e));
      setBusy(false);
    }
  }
  return (
    <Dialog label={tr('Install {0}?', { 0: preview.fields.name })} onClose={onClose}>
      <div className="skill-preview" data-skill-preview={preview.fields.name}>
        <h2>{tr('Install {0}?', { 0: preview.fields.name })}</h2>
        <p className="note">{preview.fields.description}</p>
        <p className="hint">{tr('From {0}. The agent is given this text, as it is, whenever you name the skill.', { 0: preview.from })}</p>
        {preview.replaces && <p className="error">{tr('You have a skill named {0}: installing moves it to the trash and puts this one in its place.', { 0: preview.fields.name })}</p>}
        {preview.left.length > 0 && <p className="hint">{tr('Only SKILL.md is installed. Left behind: {0}', { 0: preview.left.join(', ') })}</p>}
        <pre className="skill-text mono">{preview.text}</pre>
        {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
        <div className="actions">
          <button type="button" className="quiet" onClick={onClose}>{tr('Cancel')}</button>
          <button type="button" className="button primary" data-action="confirm-install-skill" disabled={busy} onClick={() => void install()}>
            {busy && <Loader size={14} className="spin" />}
            {preview.replaces ? tr('Replace') : tr('Install')}
          </button>
        </div>
      </div>
    </Dialog>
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

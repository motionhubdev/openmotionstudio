// The launcher (start a film in a new folder, open a folder, reopen a recent project) and the
// open project. Global settings belongs to both: on Home it is one of Home's pages, its sections in Home's sidebar; over
// the open project it is a page of its own, which preserves the editor beneath it.

import { Toast } from './toast';
import { StudioUpdateProvider } from './updates';
import { Home } from './home';
import { type SettingsTarget } from './settings';
import { SystemMessage, usePreferences } from './preferences';
import { useContext, useEffect, useState } from 'react';
import type { HarnessView, Project, ProjectTask, VoiceKind, WorkspaceSettings } from '../../shared/api';
import { ModelCatalogue, useCatalogue } from './catalogue';
import { ProjectView } from './project-view';
import { reason } from './reason';
import { Settings } from './settings';

export function App() {
  const models = useCatalogue(window.studio.providers);
  return <StudioUpdateProvider><ModelCatalogue.Provider value={models}><WorkspaceApp /></ModelCatalogue.Provider></StudioUpdateProvider>;
}

function WorkspaceApp() {
  const [project, setProject] = useState<Project | null>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: providers, load: setProviders, error: catalogueError } = useContext(ModelCatalogue)!;
  useEffect(() => {
    if (!providers && catalogueError) setError(catalogueError);
  }, [providers, catalogueError]);
  /** Models, when open: on the providers, or on one of the person's own coding agents. */
  const [settings, setSettings] = useState<false | SettingsTarget>(false);
  const [workspace, setWorkspace] = useState<WorkspaceSettings | null>(null);
  /** Counts the times Models closed, so the open project asks again how its agent runs. */
  const [modelsClosed, setModelsClosed] = useState(0);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  useEffect(() => {
    window.studio.currentProject().then(setProject, (e) => { setError(reason(e)); setProject(null); });
    const stop = window.studio.onTasks(setTasks);
    window.studio.tasks().then(setTasks, (e) => setError(reason(e)));
    // The open project's title, film.md's first heading, as the Studio or an agent changed it, or as another editor did
    // while the window was away: asking for the project reads it again.
    const stopProject = window.studio.onProject(setProject);
    const reread = () => window.studio.currentProject().then((now) => now && setProject(now), (e) => setError(reason(e)));
    window.addEventListener('focus', reread);
    return () => { stop(); stopProject(); window.removeEventListener('focus', reread); };
  }, []);

  useEffect(() => {
    const mac = navigator.platform.startsWith('Mac');
    const shortcut = (event: KeyboardEvent) => {
      const mod = mac ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      // A new film, a folder to open and Settings, from Home or a project; on a Mac its File menu has Shift+N.
      const action =
        key === 'n' && event.shiftKey
          ? mac
            ? null
            : () => window.studio.newWindow().catch((e) => setError(reason(e)))
          : event.shiftKey
            ? null
            : key === 'n'
              ? () => void run(() => window.studio.createProject())
              : key === 'o'
                ? () => void run(window.studio.openProject)
                : key === ','
                  ? () => setSettings((open) => open || {})
                  : null;
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) action();
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, []);

  useEffect(() => {
    const workspace = () => window.studio.workspace().then(setWorkspace, (e) => setError(reason(e)));
    const refresh = () => {
      void setProviders();
      void workspace();
    };
    void workspace();
    const stop = window.studio.onSettingsChanged(() => { refresh(); setModelsClosed(n => n + 1); });
    window.addEventListener('focus', refresh);
    return () => { stop(); window.removeEventListener('focus', refresh); };
  }, [setProviders]);


  /** Runs a Home or shortcut action, showing what went wrong; whether it went. */
  async function run(action: () => Promise<Project | null>): Promise<boolean> {
    setError(null);
    setBusy(true);
    try {
      await action();
      return true;
    } catch (e) {
      setError(reason(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const settingsPage = settings && providers && (
    <Settings
      providers={providers}
      target={settings}
      onChange={setProviders}
      onClose={() => {
        setSettings(false);
        window.studio.workspace().then(setWorkspace, (e) => setError(reason(e)));
        setModelsClosed((n) => n + 1);
      }}
    />
  );

  // An editor and Home load the same document. Do not paint Home until the window identifies itself.
  if (project === undefined) return null;
  if (project) {
    return (
      <>
        <div style={{ display: settings && providers ? 'none' : 'contents' }}>
        <ProjectView
          settingsOpen={!!settings}
          project={project}
          providers={providers}
          onProviders={setProviders}
          // A coding agent (its plugin's id) or a model service (its provider's id), else Models.
          onSettings={(target) => setSettings(target?.agent || target?.provider ? target : { models: true })}
          onGlobalSettings={() => setSettings({})}
          onVoiceSettings={(voice) => setSettings({ voice })}
          modelsClosed={modelsClosed}
          onChange={setProject}
          onClose={() => {
            window.studio.closeProject().then(
              () => {},
              (e) => setError(reason(e)),
            );
          }}
        />
        </div>
        {error && (
          <Toast tone="error" onClose={() => setError(null)}>
            {error}
          </Toast>
        )}
        {settingsPage}
      </>
    );
  }

  return (
    <Home
      revision={modelsClosed}
      providers={providers}
      workspace={workspace}
      tasks={tasks}
      busy={busy}
      error={error}
      onAction={run}
      onDismissError={() => setError(null)}
      settings={settings || null}
      onSettingsShown={() => setSettings(false)}
      onSettingsLeft={() => {
        window.studio.workspace().then(setWorkspace, (e) => setError(reason(e)));
        setModelsClosed((n) => n + 1);
      }}
      onProviders={setProviders}
    />
  );
}

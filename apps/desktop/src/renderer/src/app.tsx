// Home owns global settings; each editor keeps its project mounted while Home is in front.

import { Toast } from './toast';
import { StudioUpdateProvider } from './updates';
import { Home } from './home';
import { useContext, useEffect, useState } from 'react';
import type { Project, ProjectTask, SettingsTarget, WorkspaceSettings } from '../../shared/api';
import { ModelCatalogue, useCatalogue } from './catalogue';
import { ProjectView } from './project-view';
import { reason } from './reason';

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
  const [settings, setSettings] = useState<SettingsTarget | null>(null);
  useEffect(() => window.studio.onShowSettings(setSettings), []);
  const showHome = (target?: SettingsTarget) => {
    window.studio.showHome(target).catch((e) => setError(reason(e)));
  };
  const [workspace, setWorkspace] = useState<WorkspaceSettings | null>(null);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  useEffect(() => {
    window.studio.currentProject().then(setProject, (e) => setError(reason(e)));
    let acceptSnapshot = true;
    const stop = window.studio.onTasks(next => { acceptSnapshot = false; setTasks(next); });
    window.studio.tasks().then(next => { if (acceptSnapshot) setTasks(next); }, (e) => setError(reason(e)));
    return () => { acceptSnapshot = false; stop(); };
  }, []);
  // Only an editor subscribes to title changes. Opening a film never turns Home into an editor.
  const editor = !!project;
  useEffect(() => {
    if (!editor) return;
    const stopProject = window.studio.onProject(setProject);
    const reread = () => window.studio.currentProject().then((now) => now && setProject(now), (e) => setError(reason(e)));
    window.addEventListener('focus', reread);
    return () => { stopProject(); window.removeEventListener('focus', reread); };
  }, [editor]);

  useEffect(() => {
    const mac = navigator.platform.startsWith('Mac');
    const shortcut = (event: KeyboardEvent) => {
      const mod = mac ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const action = key === 'n' ? () => void run(() => window.studio.createProject())
        : key === 'o' ? () => void run(window.studio.openProject)
        : key === ',' ? () => showHome({}) : null;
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
    const stop = window.studio.onSettingsChanged(() => { refresh(); setSettingsRevision(n => n + 1); });
    window.addEventListener('focus', refresh);
    return () => { stop(); window.removeEventListener('focus', refresh); };
  }, [setProviders]);


  /** Runs a Home or shortcut action, showing what went wrong; whether it went. */
  async function run(action: () => Promise<void>): Promise<boolean> {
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

  // An editor and Home load the same document. Do not paint Home until the window identifies itself.
  if (project === undefined) return error ? <p role="alert">{error}</p> : null;
  if (project) {
    return (
      <>
        <ProjectView
          task={tasks.find(task => task.project.path === project.path)}
          project={project}
          providers={providers}
          onProviders={setProviders}
          // A coding agent (its plugin's id) or a model service (its provider's id), else Models.
          onSettings={(target) => showHome(target?.agent || target?.provider ? target : { models: true })}
          onGlobalSettings={() => showHome({})}
          onVoiceSettings={(voice) => showHome({ voice })}
          settingsRevision={settingsRevision}
          onChange={setProject}
          onHome={() => showHome()}
        />
        {error && (
          <Toast tone="error" onClose={() => setError(null)}>
            {error}
          </Toast>
        )}
      </>
    );
  }

  return (
    <Home
      revision={settingsRevision}
      providers={providers}
      workspace={workspace}
      tasks={tasks}
      busy={busy}
      error={error}
      onAction={run}
      onDismissError={() => setError(null)}
      settings={settings}
      onSettingsShown={() => setSettings(null)}
      onSettingsLeft={() => {
        window.studio.workspace().then(setWorkspace, (e) => setError(reason(e)));
        setSettingsRevision((n) => n + 1);
      }}
      onProviders={setProviders}
    />
  );
}

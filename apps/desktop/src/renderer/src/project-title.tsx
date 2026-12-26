import { projectTitle, type Project } from '../../shared/api';
import { usePreferences } from './preferences';

/** A blank working title has no topic yet. Only older projects use their folder as a name. */
export function displayTitle(project: Project, untitled: string) {
  return !project.title && project.provisionalTitle === '' ? untitled : projectTitle(project);
}

export function ProjectTitle({ project }: { project: Project }) {
  const { t } = usePreferences();
  if (project.title || project.provisionalTitle === undefined) return projectTitle(project);
  return <><span className="untitled-badge">{t('Untitled')}</span>{project.provisionalTitle && <> {project.provisionalTitle}</>}</>;
}

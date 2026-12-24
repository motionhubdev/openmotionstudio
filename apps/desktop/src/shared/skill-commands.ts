import type { SkillCommand } from './api';
import type { BuiltinCommand } from './builtin-commands';

/** Keep an exact action ahead of aliases and incidental words in descriptions. */
export function matchCommands<T extends SkillCommand>(commands: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  const rank = (c: T) => {
    if (c.id === needle) return 0;
    if (c.id.startsWith(needle)) return 1;
    if ([c.id, c.name, c.nameZh, ...c.keywords].some(word => word.toLowerCase().includes(needle))) return 2;
    return [c.description, c.descriptionZh].some(word => word.toLowerCase().includes(needle)) ? 3 : -1;
  };
  return commands.map(command => ({ command, rank: rank(command) })).filter(c => c.rank >= 0)
    .sort((a, b) => a.rank - b.rank).map(c => c.command);
}

/** Keep the source out of the visible text. An old personal skill may share a name with a new built-in. */
export interface TaskCommand { key: string; version?: string }
export interface ComposerDraft {
  text: string;
  task?: TaskCommand;
  literal?: boolean;
  /** Composer-only excerpts. The queue and the agent receive the same complete message text. */
  quotes?: { heading: string; text: string }[];
}
export const commandId = (key: string) => key.replace(/^builtin:/, '');
export const builtinTask = (id: string): TaskCommand => ({ key: 'builtin:' + id });
export const officialTask = (c: SkillCommand): TaskCommand => ({ key: c.id, version: c.current });
export function commandAvailable(task: TaskCommand, builtins: BuiltinCommand[], installed: SkillCommand[]) {
  return task.key.startsWith('builtin:') ? builtins.some(c => c.id === commandId(task.key))
    : installed.some(c => c.id === task.key && c.current === task.version);
}

/** A typed name is never resolved by source order. Only the picker can select a specific source in a collision. */
export function resolveCommand(id: string, builtins: BuiltinCommand[], installed: SkillCommand[], personal: string[]): TaskCommand | 'ambiguous' | undefined {
  const built = builtins.some(c => c.id === id);
  const official = installed.find(c => c.id === id);
  if ((built && official) || ((built || official) && personal.includes(id))) return 'ambiguous';
  return built ? builtinTask(id) : official ? officialTask(official) : undefined;
}

/** Only an exact leading token is eligible. Never scan text for nested commands. */
export function commandDraft(draft: string, commands: SkillCommand[]) {
  const match = /^\/([^\s/]*)(\s|$)/.exec(draft);
  const command = match && commands.find((p) => p.id === match[1]);
  const prefix = command && match[2] ? match[0] : '';
  return { id: command?.id, prefix, body: draft.slice(prefix.length), query: match && !match[2] ? match[1]! : null };
}

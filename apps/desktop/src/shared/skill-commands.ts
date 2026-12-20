import type { SkillCommand } from './api';

export function matchCommands(commands: SkillCommand[], query: string) {
  const needle = query.toLowerCase();
  return commands.filter((p) => [p.id, p.name, p.nameZh, p.description, p.descriptionZh, ...p.keywords]
    .some((word) => word.toLowerCase().includes(needle)));
}

/** Keep the prefix in the draft so undo, recovery and switching panels retain the selection. */
export function commandDraft(draft: string, commands: SkillCommand[]) {
  const match = /^\/([^\s/]*)(\s|$)/.exec(draft);
  const command = match && commands.find((p) => p.id === match[1]);
  const prefix = command && match[2] ? match[0] : '';
  return { id: command?.id, prefix, body: draft.slice(prefix.length), query: match && !match[2] ? match[1]! : null };
}

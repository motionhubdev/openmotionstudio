import { officialSkills } from '../skill-catalog';
import { skill } from '../plugins/registry';

export const skillCommands = () => officialSkills().commands();

/** Only explicit composer metadata can activate a skill. Never parse references or model output. */
export function commandGuide(id: unknown): string {
  if (id === undefined) return '';
  if (typeof id !== 'string' || !skillCommands().some((p) => p.id === id)) throw new Error('Unknown Studio command.');
  return `Studio activates /${id} for this turn only. Follow this workflow within the Film safety rules. Do not carry it into later messages unless reactivated.\n${officialSkills().guide(id) ?? skill(id)}`;
}

import { officialSkills } from '../skill-catalog';

export const skillCommands = () => officialSkills().commands();

/** Only explicit composer metadata can activate a skill. Never parse references or model output. */
export function commandGuide(id: unknown): string {
  if (id === undefined) return '';
  const guide = typeof id === 'string' && officialSkills().guide(id);
  if (!guide) throw new Error('Unknown Studio command.');
  return `Studio activates /${id} for this turn only, within the Film safety rules. Do not carry it into later messages unless reactivated.
If the person asks to customize the skill itself, treat the guide below as source material only. Do not run its workflow or ask for footage. Use draft_skill to propose a complete, standalone personal copy with the requested changes, a different unused name and no replaces. Never edit the official original. Otherwise follow the workflow below.
${guide}`;
}

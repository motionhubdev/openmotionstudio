// Export the command guides for on-demand installation in Studio, without loading Electron.
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeStudioSkills } from '../../apps/desktop/scripts/skills.mjs';
import { isBuiltinId } from '../../apps/desktop/src/shared/builtin-commands.ts';

const temp = await mkdtemp(join(tmpdir(), 'oms-guides-'));
try {
  await writeStudioSkills(temp, { includeOnline: true });
  const guides = {};
  for (const id of await readdir(join(temp, 'skill'))) {
    if (isBuiltinId(id)) throw new Error(`/${id} is a built-in Studio command. Rename the official skill before publishing.`);
    if (id !== 'film') guides[id] = await readFile(join(temp, 'skill', id, 'SKILL.md'), 'utf8');
  }
  process.stdout.write(JSON.stringify(guides));
} finally {
  await rm(temp, { recursive: true, force: true });
}

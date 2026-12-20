// Test source plugins with the same compiled skills as the desktop, without writing to the checkout.
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { writeStudioSkills } from './skills.mjs';

export default async function setup(project) {
  const source = await mkdtemp(join(tmpdir(), 'oms-source-'));
  await cp(new URL('../../../plugins/', import.meta.url), source, { recursive: true });
  await writeStudioSkills(source);
  project.provide('pluginSource', source + sep);
  return () => rm(source, { recursive: true, force: true });
}

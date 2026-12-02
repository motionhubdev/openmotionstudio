// Writes src/main/models/snapshot.json from models.dev (ADR 0031, docs/tech/model-services.md): for each way in the
// overlay names, its address, its protocol and the models the built-in agent can run on, those that read images and
// call tools, its default first and the rest newest first. The Studio never fetches models.dev itself; run this to
// take its changes, and commit what it writes. MODELS_DEV=<file> reads a saved api.json instead of the network.
// It fails, writing nothing, on a way in models.dev does not have, or a default it does not offer.

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SOURCE = 'https://models.dev/api.json';
const dir = fileURLToPath(new URL('../src/main/models/', import.meta.url));
const overlay = JSON.parse(await readFile(`${dir}overlay.json`, 'utf8'));
const api = process.env.MODELS_DEV
  ? JSON.parse(await readFile(process.env.MODELS_DEV, 'utf8'))
  : await fetch(SOURCE).then((response) => {
      if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}.`);
      return response.json();
    });

/** Whether the built-in agent can run on a model: it reads images, calls tools, answers in text and is not withdrawn. */
const usable = (m) =>
  (m.modalities?.input ?? []).includes('image') && m.tool_call === true && (m.modalities?.output ?? []).includes('text') && m.status !== 'deprecated';

const problems = [];
const offerings = {};
for (const maker of overlay.makers) {
  for (const way of maker.offerings) {
    // A server on this machine has no list in models.dev: its models are its own, asked when it is set up.
    if (maker.local) {
      offerings[way.id] = { name: maker.name, baseUrl: way.baseUrl, protocol: way.protocol, models: [] };
      continue;
    }
    const provider = api[way.id];
    if (!provider) {
      problems.push(`models.dev has no provider ${way.id} (${maker.id}).`);
      continue;
    }
    const protocol = way.protocol ?? (provider.npm === '@ai-sdk/anthropic' ? 'anthropic' : 'openai');
    // The Anthropic client adds /v1/messages itself.
    const baseUrl = (way.baseUrl ?? provider.api ?? '').replace(/\/+$/, '').replace(protocol === 'anthropic' ? /\/v1$/ : /$^/, '');
    if (!baseUrl) problems.push(`${way.id} has no address in models.dev: the overlay must give one.`);
    const models = Object.values(provider.models ?? {})
      .filter(usable)
      .sort((a, b) => (a.id === way.default ? -1 : b.id === way.default ? 1 : (b.release_date ?? '').localeCompare(a.release_date ?? '') || a.id.localeCompare(b.id)))
      .map((m) => ({
        id: m.id,
        name: m.name ?? m.id,
        ...(m.limit?.context ? { context: m.limit.context } : {}),
        ...(m.cost && typeof m.cost.input === 'number' && typeof m.cost.output === 'number' ? { cost: { input: m.cost.input, output: m.cost.output } } : {}),
        ...(m.release_date ? { released: m.release_date } : {}),
      }));
    if (!models.length) problems.push(`${way.id} offers no model that reads images and calls tools.`);
    if (way.default && models[0]?.id !== way.default) problems.push(`${way.id}'s default ${way.default} is not one it offers.`);
    offerings[way.id] = { name: provider.name, baseUrl, protocol, models };
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
const snapshot = { source: SOURCE, taken: new Date().toISOString().slice(0, 10), offerings };
await writeFile(`${dir}snapshot.json`, `${JSON.stringify(snapshot, null, 1)}\n`);
const count = Object.values(offerings).reduce((n, o) => n + o.models.length, 0);
console.log(`snapshot.json: ${Object.keys(offerings).length} ways in, ${count} models, from ${SOURCE}.`);

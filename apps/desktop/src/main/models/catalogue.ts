// The catalogue of model services (ADR 0031, 0044; docs/tech/model-services.md): the overlay's makers and ways in, and
// each maker's mark, shipped with the app; each way in's address, protocol and models, asked of openmotion.studio,
// which reads them from models.dev.

import { studioFetch } from '../network';
import type { CatalogueModel, Maker, Offering, PluginMark, Protocol } from '../../shared/api';
import overlay from './overlay.json';
import anthropic from './marks/anthropic.svg?raw';
import deepseek from './marks/deepseek.svg?raw';
import gemini from './marks/gemini.svg?raw';
import glm from './marks/glm.svg?raw';
import kimi from './marks/kimi.svg?raw';
import lmstudio from './marks/lmstudio.svg?raw';
import minimax from './marks/minimax.svg?raw';
import ollama from './marks/ollama.svg?raw';
import openai from './marks/openai.svg?raw';
import openrouter from './marks/openrouter.svg?raw';
import qwen from './marks/qwen.svg?raw';
import siliconflow from './marks/siliconflow.svg?raw';
import volcengine from './marks/volcengine.svg?raw';

const MARKS: Record<string, string> = {
  'anthropic.svg': anthropic,
  'deepseek.svg': deepseek,
  'gemini.svg': gemini,
  'glm.svg': glm,
  'kimi.svg': kimi,
  'lmstudio.svg': lmstudio,
  'minimax.svg': minimax,
  'ollama.svg': ollama,
  'openai.svg': openai,
  'openrouter.svg': openrouter,
  'qwen.svg': qwen,
  'siliconflow.svg': siliconflow,
  'volcengine.svg': volcengine,
};

const markOf = (mark: { file: string; background: string }): PluginMark | null => {
  const svg = MARKS[mark.file];
  return svg ? { url: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, background: mark.background } : null;
};

/** Where the ways in's models are asked; `OMS_MODELS_API` points a development build at a local copy of the site. */
export const MODELS_API = process.env.OMS_MODELS_API || 'https://openmotion.studio/api/models';
/** How long an answer is used before it is asked again; how long a failure is; how long a reading waits for an asking. */
const FRESH_MS = 60 * 60_000;
const FAILED_MS = 30_000;
const WAIT_MS = 5_000;

/** A way in as the site answers it. */
interface Answered {
  baseUrl: string;
  protocol: Protocol;
  models: CatalogueModel[];
}

type OverlayWay = (typeof overlay.makers)[number]['offerings'][number] & { baseUrl?: string; protocol?: string; default?: string };

let known: { at: number; ways: Record<string, Answered> } | undefined;
let failed: { at: number; reason: string } | undefined;
let asking: Promise<void> | undefined;

/** The makers with what is known of their ways in: the overlay's address and protocol over the site's, the default first. */
function makers(): Maker[] {
  return overlay.makers.map((maker) => ({
    id: maker.id,
    name: maker.name,
    zh: maker.zh,
    ...('plan' in maker && maker.plan ? { plan: maker.plan } : {}),
    ...('local' in maker && maker.local ? { local: true } : {}),
    mark: markOf(maker.mark),
    offerings: (maker.offerings as OverlayWay[]).map((way) => {
      const answered = known?.ways[way.id];
      const models = [...(answered?.models ?? [])].sort((a, b) => (a.id === way.default ? -1 : b.id === way.default ? 1 : 0));
      return {
        id: way.id,
        region: way.region as Offering['region'],
        billing: way.billing as Offering['billing'],
        protocol: (way.protocol ?? answered?.protocol ?? 'openai') as Protocol,
        baseUrl: way.baseUrl ?? answered?.baseUrl ?? '',
        models: 'local' in maker && maker.local ? [] : models,
      };
    }),
  }));
}

/** The ways in the site is asked for: every one off this machine. */
const asked = () => overlay.makers.filter((m) => !('local' in m && m.local)).flatMap((m) => m.offerings.map((w) => w.id));

/**
 * A way in's answer, checked: an https address, or none where the overlay gives it (models.dev has none for Anthropic,
 * OpenAI or Gemini), a protocol the Studio speaks, and models with an id and a name.
 */
export function answeredWay(value: unknown): Answered | undefined {
  const way = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (typeof way.baseUrl !== 'string' || (way.baseUrl !== '' && !/^https:\/\//.test(way.baseUrl)) || (way.protocol !== 'anthropic' && way.protocol !== 'openai') || !Array.isArray(way.models)) return undefined;
  const models = way.models.flatMap((m): CatalogueModel[] => {
    const model = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
    if (typeof model.id !== 'string' || !model.id || typeof model.name !== 'string') return [];
    const cost = model.cost as { input?: unknown; output?: unknown } | undefined;
    return [
      {
        id: model.id,
        name: model.name,
        ...(typeof model.context === 'number' && model.context > 0 ? { context: model.context } : {}),
        ...(typeof cost?.input === 'number' && typeof cost.output === 'number' ? { cost: { input: cost.input, output: cost.output } } : {}),
        ...(typeof model.released === 'string' ? { released: model.released } : {}),
      },
    ];
  });
  return { baseUrl: way.baseUrl.replace(/\/+$/, ''), protocol: way.protocol, models };
}

/** Asks the site for every way in; what it answers is known from then on, a failure kept for FAILED_MS. */
async function ask(get: typeof fetch): Promise<void> {
  try {
    const response = await get(`${MODELS_API}?ways=${asked().join(',')}`, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    if (!response.ok) throw new Error(`openmotion.studio answered ${response.status}.`);
    const answer = (await response.json()) as { ways?: Record<string, unknown> };
    const ways: Record<string, Answered> = {};
    for (const [id, value] of Object.entries(answer.ways ?? {})) {
      const way = answeredWay(value);
      if (way) ways[id] = way;
    }
    known = { at: Date.now(), ways };
    failed = undefined;
  } catch (error) {
    failed = { at: Date.now(), reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Starts asking the site, unless an answer is fresh, an asking is under way or one just failed. */
export function askCatalogue(get: typeof fetch = studioFetch): Promise<void> {
  const now = Date.now();
  if (!asking && (!known || now - known.at > FRESH_MS) && !(failed && now - failed.at < FAILED_MS)) {
    asking = ask(get).finally(() => (asking = undefined));
  }
  return asking ?? Promise.resolve();
}

/**
 * The makers in the catalogue's order, with their ways in's models where the site has answered: a reading with none
 * known waits for an asking at most WAIT_MS, and says why there are none.
 */
export async function catalogue(get: typeof fetch = studioFetch): Promise<{ makers: Maker[]; error?: string }> {
  const asking = askCatalogue(get);
  if (!known) await Promise.race([asking, new Promise((done) => setTimeout(done, WAIT_MS).unref?.())]);
  if (known) return { makers: makers() };
  return { makers: makers(), error: `The Studio could not get the models from openmotion.studio: ${(failed?.reason ?? 'it is slow to answer').replace(/\.?$/, '.')} Check the connection, then try again.` };
}

/** The way in `id`, with its maker, if the catalogue has it: its models as far as they are known now. */
export function offering(id: unknown): { maker: Maker; offering: Offering } | undefined {
  for (const maker of makers()) {
    const found = maker.offerings.find((o) => o.id === id);
    if (found) return { maker, offering: found };
  }
  return undefined;
}

/** The context window of the model a provider runs, in tokens, if its way in's known models list it. */
export function contextWindow(provider: { offering?: string; model: string }): number | undefined {
  return offering(provider.offering)?.offering.models.find((m) => m.id === provider.model)?.context || undefined;
}

/** Forgets what the site answered: for tests. */
export function forgetCatalogue(): void {
  known = undefined;
  failed = undefined;
  asking = undefined;
}

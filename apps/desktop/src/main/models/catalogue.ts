// The catalogue of model services (ADR 0031, 0044; docs/tech/model-services.md): the overlay's makers and ways in, and
// each maker's mark, shipped with the app; each way in's address, protocol and models, asked of openmotion.studio,
// which reads them from models.dev.

import { WebCatalog } from '../web-catalog';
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

/** A way in as the site answers it. */
interface Answered {
  baseUrl: string;
  protocol: Protocol;
  models: CatalogueModel[];
}

type OverlayWay = (typeof overlay.makers)[number]['offerings'][number] & { baseUrl?: string; protocol?: string; default?: string };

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
      const answered = models.value?.[way.id];
      const sorted = [...(answered?.models ?? [])].sort((a, b) => (a.id === way.default ? -1 : b.id === way.default ? 1 : 0));
      return {
        id: way.id,
        region: way.region as Offering['region'],
        billing: way.billing as Offering['billing'],
        protocol: (way.protocol ?? answered?.protocol ?? 'openai') as Protocol,
        baseUrl: way.baseUrl ?? answered?.baseUrl ?? '',
        models: 'local' in maker && maker.local ? [] : sorted,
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

function parseModels(body: unknown): Record<string, Answered> {
  const rows = (body as { ways?: unknown } | null)?.ways;
  if (!rows || typeof rows !== 'object' || Array.isArray(rows)) throw new Error('Invalid model catalogue.');
  const ways: Record<string, Answered> = {};
  for (const [id, value] of Object.entries(rows)) {
    const way = answeredWay(value);
    if (way) ways[id] = way;
  }
  if (Object.keys(rows).length && !Object.keys(ways).length) throw new Error('Invalid model catalogue.');
  return ways;
}

const modelsUrl = `${MODELS_API}?ways=${asked().join(',')}`;
let models = WebCatalog.json(modelsUrl, parseModels);

export function askCatalogue(get: typeof fetch = studioFetch): Promise<void> {
  return models.refresh(get);
}

export async function catalogue(get: typeof fetch = studioFetch, retry?: boolean | 'wait') {
  const { reason, refreshing } = await models.read(get, retry);
  const error = reason && `The Studio could not get the models from openmotion.studio: ${reason.replace(/\.?$/, '.')} Check the connection, then try again.`;
  return { makers: makers(), ...(error ? { error } : {}), ...(refreshing ? { refreshing } : {}) };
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
  models = WebCatalog.json(modelsUrl, parseModels);
}

// The catalogue of model services (ADR 0031, docs/tech/model-services.md): the overlay's makers and ways in, read with
// the snapshot of models.dev `pnpm models` wrote, and each maker's mark. Data the Studio ships; nothing here reaches
// the network.

import type { Maker, Offering, PluginMark } from '../../shared/api';
import overlay from './overlay.json';
import snapshot from './snapshot.json';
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

const ways = snapshot.offerings as Record<string, Omit<Offering, 'id' | 'region' | 'billing'> & { name: string }>;

const MAKERS: Maker[] = overlay.makers.map((maker) => ({
  id: maker.id,
  name: maker.name,
  zh: maker.zh,
  ...('plan' in maker && maker.plan ? { plan: maker.plan } : {}),
  ...('local' in maker && maker.local ? { local: true } : {}),
  mark: markOf(maker.mark),
  offerings: maker.offerings.map((way) => {
    const taken = ways[way.id];
    if (!taken) throw new Error(`snapshot.json has no way in ${way.id}: run \`pnpm models\`.`);
    return {
      id: way.id,
      region: way.region as Offering['region'],
      billing: way.billing as Offering['billing'],
      protocol: taken.protocol,
      baseUrl: taken.baseUrl,
      models: taken.models,
    };
  }),
}));

/** The makers, in the catalogue's order. */
export const catalogue = (): Maker[] => MAKERS;

/** The way in `id`, with its maker, if the catalogue has it. */
export function offering(id: unknown): { maker: Maker; offering: Offering } | undefined {
  for (const maker of MAKERS) {
    const found = maker.offerings.find((o) => o.id === id);
    if (found) return { maker, offering: found };
  }
  return undefined;
}

/**
 * The way in at `address`, with its maker (for a provider saved before ADR 0031, which names none), if one is there:
 * the first such, so a plan sharing its address with metered billing reads as metered.
 */
export function wayAt(address: string): { maker: Maker; offering: Offering } | undefined {
  const bare = (url: string) => url.replace(/\/+$/, '').toLowerCase();
  for (const maker of MAKERS) {
    const found = maker.offerings.find((o) => bare(o.baseUrl) === bare(address));
    if (found) return { maker, offering: found };
  }
  return undefined;
}

/**
 * The context window of the model a provider runs, in tokens, as the catalogue's snapshot says, if it knows the model:
 * found by the provider's way in, or by its address for a provider saved before ADR 0031.
 */
export function contextWindow(provider: { offering?: string; baseUrl: string; model: string }): number | undefined {
  const way = offering(provider.offering) ?? wayAt(provider.baseUrl);
  return way?.offering.models.find((m) => m.id === provider.model)?.context || undefined;
}

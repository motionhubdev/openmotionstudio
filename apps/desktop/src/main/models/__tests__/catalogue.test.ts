import { describe, expect, it } from 'vitest';
import { catalogue, contextWindow, offering, wayAt } from '../catalogue';
import overlay from '../overlay.json';

describe('the catalogue of model services (ADR 0031)', () => {
  it('has every way in the overlay names, each default first, and models only off this machine', () => {
    for (const maker of overlay.makers) {
      for (const way of maker.offerings) {
        const found = offering(way.id);
        expect(found?.maker.id, way.id).toBe(maker.id);
        if (!('default' in way)) expect(found!.offering.models).toEqual([]);
        else {
          expect(found!.offering.models.length, way.id).toBeGreaterThan(0);
          expect(found!.offering.models[0]!.id, way.id).toBe(way.default as string);
        }
      }
    }
  });

  it('offers a maker’s regions and plans as its ways in, each at its own address', () => {
    const kimi = catalogue().find((m) => m.id === 'kimi')!;
    expect(kimi.offerings.map((o) => [o.region, o.billing])).toEqual([
      ['cn', 'metered'],
      ['global', 'metered'],
      ['cn', 'plan'],
      ['global', 'plan'],
    ]);
    expect(new Set(kimi.offerings.map((o) => o.baseUrl)).size).toBe(4);
    expect(kimi.plan).toBe('Coding Plan');
    // A plan's calls are the subscription's: its models cost nothing a token.
    expect(kimi.offerings.find((o) => o.billing === 'plan')!.models.every((m) => !m.cost || (m.cost.input === 0 && m.cost.output === 0))).toBe(true);
  });

  it('speaks each way in’s protocol at an address the Studio’s clients take', () => {
    // MiniMax's way in is its Anthropic API, whose client adds /v1/messages itself.
    expect(offering('minimax-cn')!.offering).toMatchObject({ protocol: 'anthropic', baseUrl: 'https://api.minimax.cn/anthropic' });
    expect(offering('anthropic')!.offering).toMatchObject({ protocol: 'anthropic', baseUrl: 'https://api.anthropic.com' });
    // Google's is the overlay's OpenAI-compatible address; OpenAI's, the overlay's, which models.dev leaves out.
    expect(offering('google')!.offering).toMatchObject({ protocol: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' });
    expect(offering('openai')!.offering.baseUrl).toBe('https://api.openai.com/v1');
    for (const maker of catalogue()) for (const way of maker.offerings) expect(way.baseUrl, way.id).toMatch(maker.local ? /^http:\/\/localhost:\d+\/v1$/ : /^https:\/\//);
  });

  it('finds the way in at a provider’s address, and every maker’s mark', () => {
    expect(wayAt('https://api.moonshot.cn/v1/')?.offering.id).toBe('moonshotai-cn');
    expect(wayAt('https://llm.example.com/v1')).toBeUndefined();
    for (const maker of catalogue()) expect(maker.mark?.url, maker.id).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it('says a model’s context window by its way in, or by its address for a provider that names none', () => {
    const anthropic = offering('anthropic')!.offering;
    const model = anthropic.models[0]!;
    expect(contextWindow({ offering: 'anthropic', baseUrl: anthropic.baseUrl, model: model.id })).toBe(model.context);
    expect(contextWindow({ baseUrl: `${anthropic.baseUrl}/`, model: model.id })).toBe(model.context);
    // A model the snapshot does not list, and a server on this machine, have no window the Studio knows.
    expect(contextWindow({ offering: 'anthropic', baseUrl: anthropic.baseUrl, model: 'no-such-model' })).toBeUndefined();
    expect(contextWindow({ offering: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'llama' })).toBeUndefined();
  });
});

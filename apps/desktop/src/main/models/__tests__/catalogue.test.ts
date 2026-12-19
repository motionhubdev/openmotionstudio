import { afterEach, describe, expect, it } from 'vitest';
import { MODELS_API, askCatalogue, catalogue, contextWindow, forgetCatalogue, offering } from '../catalogue';
import overlay from '../overlay.json';

/** A fetch that answers as openmotion.studio would, with `models` for every way in it is asked for, and records the asking. */
function site(models: (id: string) => unknown[] = (id) => [{ id: `${id}-model`, name: 'A model', context: 200000, cost: { input: 1, output: 4 } }]) {
  const asked: string[] = [];
  const get = (async (url: string) => {
    asked.push(url);
    const ids = new URL(url).searchParams.get('ways')!.split(',');
    const ways = Object.fromEntries(ids.map((id) => [id, { name: id, baseUrl: `https://${id}.example.com/v1/`, protocol: 'openai', models: models(id) }]));
    return new Response(JSON.stringify({ taken: '2026-12-08T00:00:00Z', ways, missing: [] }));
  }) as unknown as typeof fetch;
  return { get, asked };
}

afterEach(() => forgetCatalogue());

describe('the catalogue of model services (ADR 0031, 0044)', () => {
  it('asks openmotion.studio once for every way in off this machine, and nothing about the person', async () => {
    const { get, asked } = site();
    await Promise.all([catalogue(get), catalogue(get), askCatalogue(get)]);
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]!);
    expect(`${url.origin}${url.pathname}`).toBe(MODELS_API);
    expect([...url.searchParams.keys()]).toEqual(['ways']);
    const remote = overlay.makers.filter((m) => !('local' in m)).flatMap((m) => m.offerings.map((o) => o.id));
    expect(url.searchParams.get('ways')!.split(',')).toEqual(remote);
  });

  it('keeps the overlay’s makers and order, its address and protocol over the site’s, and each default first', async () => {
    const { get } = site((id) => [
      { id: 'older', name: 'Older' },
      { id: (overlay.makers.flatMap((m) => m.offerings as { id: string; default?: string }[]).find((o) => o.id === id)?.default ?? 'x'), name: 'Default' },
    ]);
    const { makers, error } = await catalogue(get);
    expect(error).toBeUndefined();
    expect(makers.map((m) => m.id)).toEqual(overlay.makers.map((m) => m.id));
    for (const maker of overlay.makers) {
      for (const way of maker.offerings as { id: string; default?: string }[]) {
        const found = offering(way.id)!.offering;
        if (way.default) expect(found.models[0]!.id, way.id).toBe(way.default);
      }
    }
    expect(offering('anthropic')!.offering.baseUrl).toBe('https://api.anthropic.com');
    expect(offering('google')!.offering).toMatchObject({ protocol: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' });
    expect(offering('minimax-cn')!.offering).toMatchObject({ protocol: 'openai', baseUrl: 'https://minimax-cn.example.com/v1' });
    // A server on this machine lists its own models.
    expect(offering('ollama')!.offering.models).toEqual([]);
    for (const maker of makers) expect(maker.mark?.url, maker.id).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it('drops a way in or a model the site answers malformed', async () => {
    const get = (async () =>
      new Response(JSON.stringify({ ways: {
        'minimax-cn': { baseUrl: 'http://plain.example.com', protocol: 'openai', models: [] },
        minimax: { baseUrl: 'https://api.minimax.io/anthropic', protocol: 'anthropic', models: [{ id: 'MiniMax-M4', name: 'MiniMax M4' }, { name: 'no id' }, null] },
        // models.dev gives OpenAI no address: the overlay's is used.
        openai: { baseUrl: '', protocol: 'openai', models: [{ id: 'gpt-6', name: 'GPT-6' }] },
      } }))) as unknown as typeof fetch;
    await catalogue(get);
    expect(offering('minimax-cn')!.offering.models).toEqual([]);
    expect(offering('minimax')!.offering.models.map((m) => m.id)).toEqual(['MiniMax-M4']);
    expect(offering('openai')!.offering).toMatchObject({ baseUrl: 'https://api.openai.com/v1', models: [{ id: 'gpt-6', name: 'GPT-6' }] });
  });

  it('says why there are no models when the site cannot be asked, and does not ask again at once', async () => {
    let asked = 0;
    const down = (async () => {
      asked++;
      return new Response('busy', { status: 503 });
    }) as unknown as typeof fetch;
    const first = await catalogue(down);
    expect(first.error).toMatch(/openmotion\.studio answered 503/);
    expect(first.makers.length).toBe(overlay.makers.length);
    expect(first.makers.every((m) => m.offerings.every((o) => o.models.length === 0))).toBe(true);
    await catalogue(down);
    expect(asked).toBe(1);
  });

  it('keeps the previous models through a failed refresh and immediately accepts a retry', async () => {
    await catalogue(site().get);
    const failed = await catalogue(async () => new Response('', { status: 503 }), true);
    expect(failed.error).toContain('503');
    expect(offering('anthropic')?.offering.models[0]?.id).toBe('anthropic-model');
    const updated = await catalogue(site(() => [{ id: 'updated', name: 'New' }]).get, true);
    expect(updated.error).toBeUndefined();
    expect(offering('anthropic')?.offering.models[0]?.id).toBe('updated');
  });

  it('says a model’s context window by its way in', async () => {
    await catalogue(site().get);
    expect(contextWindow({ offering: 'anthropic', model: 'anthropic-model' })).toBe(200000);
    expect(contextWindow({ offering: 'anthropic', model: 'no-such-model' })).toBeUndefined();
    expect(contextWindow({ model: 'anthropic-model' })).toBeUndefined();
  });
});

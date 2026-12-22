import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in keychain: sealing reverses the text, so a sealed key never equals the key.
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (text: string) => Buffer.from([...text].reverse().join('')),
    decryptString: (sealed: Buffer) => [...sealed.toString()].reverse().join(''),
  },
}));

// Node's npx is on this stand-in computer, uv's uvx is not.
vi.mock('../mcp-stdio', () => ({ findRuntime: async (runtime: string) => (runtime === 'npx' ? { command: '/usr/bin/node', prefix: ['/usr/lib/node_modules/npm/bin/npx-cli.js'] } : null) }));

const { ProviderStore } = await import('../providers');
const { forgetCatalogue } = await import('../models/catalogue');

/** openmotion.studio as the catalogue asks it (ADR 0044): Kimi's plan and DeepSeek with a model each, the rest with none. */
const SITE: Record<string, { baseUrl: string; protocol: string; models: { id: string; name: string }[] }> = {
  'kimi-code-plan-cn': { baseUrl: 'https://api.kimi.com/coding/v1', protocol: 'openai', models: [{ id: 'kimi-for-coding', name: 'Kimi For Coding' }] },
  deepseek: { baseUrl: 'https://api.deepseek.com', protocol: 'openai', models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }] },
};
let siteDown = false;
const site = vi.fn(async (url: string) => {
  if (siteDown) throw new Error('fetch failed');
  const ids = new URL(url).searchParams.get('ways')!.split(',');
  const ways = Object.fromEntries(ids.map((id) => [id, SITE[id] ?? { baseUrl: `https://${id}.example.com`, protocol: 'openai', models: [] }]));
  return new Response(JSON.stringify({ ways, missing: [] }));
});

const KEY = 'sk-ant-secret-0123456789';
const WIRE = { protocol: 'anthropic' as const };
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-providers-'));
  siteDown = false;
  vi.stubGlobal('fetch', site);
});

afterEach(async () => {
  forgetCatalogue();
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

describe('ProviderStore', () => {
  it('uses the default workspace until a choice is saved, and preserves it across settings saves and restarts', async () => {
    const store = new ProviderStore(dir);
    const fallback = join(dir, 'Documents', 'OpenMotionStudio');
    expect(await store.workspace(fallback)).toEqual({ path: fallback });
    const chosen = join(dir, 'My films');
    await Promise.all([
      store.setWorkspace(chosen),
      store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'a', key: KEY }),
      store.saveVoice({ kind: 'minimax', key: 'voice-key' }),
    ]);
    const reopened = new ProviderStore(dir);
    expect(await reopened.workspace(fallback)).toEqual({ path: chosen });
    expect((await reopened.list()).providers[0]?.name).toBe('A');
    expect(await reopened.voiceSetup('minimax')).toMatchObject({ key: 'voice-key' });
    await reopened.setWorkspace(join(dir, 'Other films'));
    expect((await reopened.list()).providers[0]?.name).toBe('A');
    for (const path of ['', 'relative', 'bad\0path']) await expect(store.setWorkspace(path)).rejects.toThrow('absolute workspace');
  });

  it('keeps concurrent saves from separate windows, including their sealed keys', async () => {
    const store = new ProviderStore(dir);
    await Promise.all([
      store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'a', key: KEY }),
      store.save({ ...WIRE, name: 'B', baseUrl: 'https://b.example', model: 'b', key: 'second-key' }),
      store.saveVoice({ kind: 'minimax', key: 'voice-key' }),
      store.saveMyVoice({ voice: 'minimax:female-tianmei', default: true }),
    ]);
    expect((await store.list()).providers.map((p) => [p.name, p.hasKey])).toEqual([['A', true], ['B', true]]);
    expect(await store.voiceSetup('minimax')).toMatchObject({ key: 'voice-key' });
    expect((await store.voices())[0]).toMatchObject({ kind: 'minimax' });
    expect(await store.myVoices()).toEqual([{ voice: 'minimax:female-tianmei', source: 'ai', default: true }]);
  });

  it('keeps the key sealed, out of the settings and out of what the renderer sees', async () => {
    const store = new ProviderStore(dir);
    const listed = await store.save({ ...WIRE, name: 'Anthropic', baseUrl: 'https://api.anthropic.com/', model: 'claude-opus-5-5', key: KEY }, true);
    expect(JSON.stringify(listed)).not.toContain(KEY);
    expect(listed.providers[0]).toMatchObject({ baseUrl: 'https://api.anthropic.com', hasKey: true });
    expect(listed.active).toBe(listed.providers[0]!.id);
    expect(await readFile(join(dir, 'settings.json'), 'utf8')).not.toContain(KEY);
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain(KEY);
    expect((await store.active()).key).toBe(KEY);
  });

  it('keeps the stored key when a change gives none', async () => {
    const store = new ProviderStore(dir);
    const { providers } = await store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'm', key: KEY });
    // Its new model answered the picture test (it is one added by its address).
    await store.save({ ...WIRE, id: providers[0]!.id, name: 'A', baseUrl: 'https://a.example', model: 'm2' }, true);
    expect(await store.active()).toMatchObject({ model: 'm2', key: KEY });
  });

  it('refuses an address a key should not be sent to', async () => {
    const store = new ProviderStore(dir);
    for (const baseUrl of ['http://api.example.com', 'ftp://x', 'not a url']) {
      await expect(store.save({ ...WIRE, name: 'A', baseUrl, model: 'm' })).rejects.toThrow();
    }
  });

  it('calls a server on this machine without a key, and no other', async () => {
    const store = new ProviderStore(dir);
    // Its model answered the picture test (workspace.ts asks it before saving one by its address).
    const local = await store.save({ protocol: 'openai', name: 'Ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen' }, true);
    expect(local.providers[0]).toMatchObject({ protocol: 'openai', hasKey: false, ready: true, needsModel: false });
    expect(await store.active()).toMatchObject({ key: '', baseUrl: 'http://localhost:11434/v1' });
    const remote = await store.save({ protocol: 'openai', name: 'R', baseUrl: 'https://r.example/v1', model: 'm' }, true);
    await store.activate(remote.providers[1]!.id);
    await expect(store.active()).rejects.toThrow('has no key');
    await expect(store.save({ ...WIRE, protocol: 'grpc' as never, name: 'X', baseUrl: 'https://x.example', model: 'm' })).rejects.toThrow();
  });

  it('drafts a provider for a test without saving it: the typed key, else the stored one', async () => {
    const store = new ProviderStore(dir);
    const { providers } = await store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'm', key: KEY });
    const id = providers[0]!.id;
    expect(await store.draft({ ...WIRE, id, name: 'A', baseUrl: 'https://a.example', model: 'm2' })).toMatchObject({ id, model: 'm2', key: KEY });
    expect(await store.draft({ ...WIRE, id, name: 'A', baseUrl: 'https://a.example', model: 'm', key: ' sk-new ' })).toMatchObject({ key: 'sk-new' });
    expect(await store.draft({ protocol: 'openai', name: 'L', baseUrl: 'http://127.0.0.1:1234/v1', model: 'q' })).toMatchObject({ key: '' });
    await expect(store.draft({ ...WIRE, name: 'B', baseUrl: 'https://b.example', model: 'm' })).rejects.toThrow("Type B's key");
    // A stored key is never sent to an address it was not saved for.
    await expect(store.draft({ ...WIRE, id, name: 'A', baseUrl: 'https://elsewhere.example', model: 'm' })).rejects.toThrow('again for its new address');
    expect(await store.draft({ ...WIRE, id, name: 'A', baseUrl: 'https://elsewhere.example', model: 'm', key: 'sk-other' })).toMatchObject({ key: 'sk-other' });
    await expect(store.draft({ ...WIRE, name: 'B', baseUrl: 'http://b.example', model: 'm', key: KEY })).rejects.toThrow();
    expect((await store.list()).providers).toHaveLength(1);
    expect((await store.list()).providers[0]!.model).toBe('m');
  });

  it('forgets the key with the provider, and says when no model is set up', async () => {
    const store = new ProviderStore(dir);
    const { providers } = await store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'm', key: KEY });
    const after = await store.remove(providers[0]!.id);
    expect(after).toMatchObject({ providers: [], active: null });
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).toBe('{}\n');
    await expect(store.active()).rejects.toThrow('No model is set up');
  });
});

describe('the coding agents’ settings', () => {
  it('keep the agent last chosen for a new project, while its plugin is installed', async () => {
    const store = new ProviderStore(dir);
    expect(await store.lastAgent()).toBeUndefined();
    await store.saveLastAgent('codex');
    expect(await new ProviderStore(dir).lastAgent()).toBe('codex');
    await store.saveLastAgent('built-in');
    expect(await store.lastAgent()).toBe('built-in');
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), lastAgent: 'uninstalled' }));
    expect(await new ProviderStore(dir).lastAgent()).toBeUndefined();
  });

  it('are kept in settings.json beside the providers, each agent on its own, unset meaning its own default', async () => {
    const store = new ProviderStore(dir);
    expect(await store.agentSettings()).toEqual({
      claude: { model: '', effort: '', fallbackModel: '', budgetUsd: null },
      codex: { model: '', effort: '' },
      kimi: { model: '', effort: '' },
      antigravity: { model: '', effort: '' },
      gemini: { model: '', effort: '' },
      grok: { model: '', effort: '' },
      dsh: { model: '', effort: '' },
    });
    await store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'm', key: KEY });
    await store.saveAgentSettings('claude', { model: ' opus ', effort: 'xhigh', fallbackModel: 'sonnet', budgetUsd: 2 });
    await store.saveAgentSettings('codex', { model: 'gpt-6.1-sol', effort: 'high' });
    const saved = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
    expect(saved.agents).toEqual({
      claude: { model: 'opus', effort: 'xhigh', fallbackModel: 'sonnet', budgetUsd: 2 },
      codex: { model: 'gpt-6.1-sol', effort: 'high' },
    });
    expect(saved.providers).toHaveLength(1);
    // Saving a provider keeps the agents' settings.
    await store.save({ ...WIRE, name: 'B', baseUrl: 'https://b.example', model: 'm', key: KEY });
    expect((await store.agentSettings()).codex!.model).toBe('gpt-6.1-sol');
  });

  it('refuses what could read as another flag, an effort Claude Code does not take, and a cap that is no amount', async () => {
    const store = new ProviderStore(dir);
    const claude = { model: '', effort: '', fallbackModel: '', budgetUsd: null };
    await expect(store.saveAgentSettings('claude', { ...claude, model: '--dangerously-skip-permissions' })).rejects.toThrow('Not a model');
    await expect(store.saveAgentSettings('codex', { model: 'a b', effort: '' })).rejects.toThrow('Not a model');
    await expect(store.saveAgentSettings('claude', { ...claude, effort: 'ultra' })).rejects.toThrow('effort');
    await expect(store.saveAgentSettings('claude', { ...claude, model: 'opus', fallbackModel: 'opus' })).rejects.toThrow('fallback');
    for (const budgetUsd of [0, -1, Number.NaN, '5']) {
      await expect(store.saveAgentSettings('claude', { ...claude, budgetUsd })).rejects.toThrow('cap');
    }
    await expect(store.saveAgentSettings('built-in', {})).rejects.toThrow('Choose an agent');
    // An ACP agent's own model names reach it as JSON, never on a command line.
    await store.saveAgentSettings('kimi', { model: 'kimi-code/kimi-for-coding,thinking', effort: '' });
    expect((await store.agentSettings()).kimi).toEqual({ model: 'kimi-code/kimi-for-coding,thinking', effort: '' });
    await expect(store.saveAgentSettings('kimi', { model: 'a\nb', effort: '' })).rejects.toThrow('Not a model');
  });
});

describe('the models an ACP agent listed', () => {
  it('keeps the last list each agent gave in settings.json, none that is empty, and reads back only whole models', async () => {
    const store = new ProviderStore(dir);
    expect(await store.listedModels('kimi')).toEqual([]);
    const models = [{ id: 'kimi-code/k3', name: 'k3', efforts: [] }, { id: 'kimi-code/k3,thinking', name: 'k3 (thinking)', efforts: [] }];
    await store.saveListedModels('kimi', models);
    await store.saveListedModels('kimi', []);
    await store.saveListedModels('no-such-agent', models);
    await store.saveAgentSettings('kimi', { model: 'kimi-code/k3', effort: '' });
    const saved = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
    expect(saved.agentModels).toEqual({ kimi: models });
    saved.agentModels.kimi.push({ id: 7 }, 'odd');
    await writeFile(join(dir, 'settings.json'), JSON.stringify(saved));
    expect(await store.listedModels('kimi')).toEqual(models);
  });
});

describe('a provider’s mark', () => {
  it('is its maker’s in the catalogue, by its way in, and none for one added by its address', async () => {
    const store = new ProviderStore(dir);
    await store.save({ ...WIRE, name: 'My DeepSeek', offering: 'deepseek', protocol: 'openai', baseUrl: '', model: 'deepseek-flash', key: KEY });
    await store.save({ ...WIRE, name: 'Elsewhere', protocol: 'openai', baseUrl: 'https://llm.example.com/v1', model: 'm', key: KEY });
    const { providers, catalogue } = await store.list();
    expect(providers.find((p) => p.name === 'My DeepSeek')!.mark).toEqual(catalogue.find((m) => m.id === 'deepseek')!.mark);
    expect(providers.find((p) => p.name === 'My DeepSeek')!.mark!.background).toBe('#5786FE');
    expect(providers.find((p) => p.name === 'Elsewhere')!.mark).toBeNull();
  });
});

describe('a provider from the catalogue (ADR 0031)', () => {
  it('takes its way in’s protocol and address, and a model that way in offers', async () => {
    const store = new ProviderStore(dir);
    const { providers } = await store.save({ name: 'Kimi Coding Plan', offering: 'kimi-code-plan-cn', protocol: 'anthropic', baseUrl: 'https://wrong.example', model: 'kimi-for-coding', key: KEY });
    expect(providers[0]).toMatchObject({ offering: 'kimi-code-plan-cn', protocol: 'openai', baseUrl: 'https://api.kimi.com/coding/v1', needsModel: false, ready: true });
    await expect(store.save({ name: 'K', offering: 'kimi-code-plan-cn', protocol: 'openai', baseUrl: '', model: 'kimi-k1-text', key: KEY })).rejects.toThrow('offers no model');
    await expect(store.save({ name: 'K', offering: 'no-such-way', protocol: 'openai', baseUrl: '', model: 'm', key: KEY })).rejects.toThrow('no such service');
    // A server on this machine keeps the address given (another port), and is asked a picture like one by address.
    const local = await store.save({ name: 'Ollama', offering: 'ollama', protocol: 'openai', baseUrl: 'http://localhost:11500/v1', model: 'gemma4' });
    expect(local.providers[1]).toMatchObject({ baseUrl: 'http://localhost:11500/v1', needsModel: true, ready: false });
    const settings = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
    expect(settings.providers[0]).toEqual({ id: expect.any(String), name: 'Kimi Coding Plan', protocol: 'openai', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-for-coding', offering: 'kimi-code-plan-cn' });
  });

  it('keeps a saved provider on its model when openmotion.studio is down or no longer lists it, and sets up none new then', async () => {
    const store = new ProviderStore(dir);
    const { providers } = await store.save({ name: 'Kimi', offering: 'kimi-code-plan-cn', protocol: 'openai', baseUrl: '', model: 'kimi-for-coding', key: KEY });
    const id = providers[0]!.id;
    forgetCatalogue();
    siteDown = true;
    const offline = await store.list();
    expect(offline.catalogueError).toMatch(/could not get the models from openmotion\.studio: fetch failed\. Check the connection/);
    expect(offline.providers[0]).toMatchObject({ needsModel: false, ready: true });
    expect(await store.active()).toMatchObject({ baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-for-coding', key: KEY });
    // Renamed while offline, it keeps its address and model; a new one cannot be set up.
    expect((await store.save({ id, name: 'Renamed', offering: 'kimi-code-plan-cn', protocol: 'openai', baseUrl: '', model: 'kimi-for-coding' })).providers[0]).toMatchObject({ name: 'Renamed', baseUrl: 'https://api.kimi.com/coding/v1', ready: true });
    await expect(store.save({ name: 'K', offering: 'kimi-code-plan-cn', protocol: 'openai', baseUrl: '', model: 'kimi-for-coding', key: KEY })).rejects.toThrow("could not get Kimi's models");
    // Back online with the model gone from the list, it still runs on it.
    forgetCatalogue();
    siteDown = false;
    const before = SITE['kimi-code-plan-cn']!.models;
    SITE['kimi-code-plan-cn']!.models = [{ id: 'kimi-k4', name: 'Kimi K4' }];
    try {
      expect((await store.list()).providers[0]).toMatchObject({ needsModel: false, ready: true });
    } finally {
      SITE['kimi-code-plan-cn']!.models = before;
    }
  });

  it('reads a provider saved before it as one added by its address, its images flag ignored', async () => {
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({
        providers: [
          { id: 'a', name: 'Kimi', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro', images: true },
          { id: 'b', name: 'Mine', protocol: 'openai', baseUrl: 'https://llm.example.com/v1', model: 'm', images: true, pictureChecked: true },
        ],
        active: 'a',
      }),
    );
    await writeFile(join(dir, 'keys.json'), JSON.stringify({ a: 'x', b: 'x' }));
    const store = new ProviderStore(dir);
    const { providers } = await store.list();
    expect(providers.map((p) => [p.id, p.needsModel, p.ready, p.mark])).toEqual([
      ['a', true, false, null],
      ['b', false, true, null],
    ]);
    expect(providers[0]).not.toHaveProperty('images');
    await expect(store.active()).rejects.toThrow('needs a model that reads images');
  });

  it('keeps a picture test’s verdict while its model and address stay, and drops it when either changes', async () => {
    const store = new ProviderStore(dir);
    const input = { protocol: 'openai' as const, name: 'Mine', baseUrl: 'https://llm.example.com/v1', model: 'vision-1', key: KEY };
    expect((await store.save(input)).providers[0]!.needsModel).toBe(true);
    const id = (await store.save({ ...input, id: (await store.list()).providers[0]!.id }, true)).providers[0]!.id;
    expect((await store.save({ ...input, id, name: 'Renamed' })).providers[0]).toMatchObject({ name: 'Renamed', needsModel: false });
    expect((await store.save({ ...input, id, model: 'vision-2' })).providers[0]!.needsModel).toBe(true);
  });
});

describe('the voice providers', () => {
  it('read a v0.1 settings.json and keys.json, each chosen voice moved into My voice, and write it so', async () => {
    // As v0.1 kept them: each voice's settings flat beside its chosen voice, its key as voice:<kind>.
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ providers: [], active: null, voices: { minimax: { region: 'china', groupId: '123', voiceId: 'female-tianmei' }, azure: { region: 'eastasia', voiceId: 'zh-CN-XiaoxiaoNeural' } } }));
    await writeFile(join(dir, 'keys.json'), JSON.stringify({ 'voice:minimax': Buffer.from([...KEY].reverse().join('')).toString('base64'), 'voice:azure': Buffer.from('ka').toString('base64') }));
    const store = new ProviderStore(dir);
    expect(await store.voices()).toEqual([
      { kind: 'azure', settings: { region: 'eastasia' }, hasKey: true },
      { kind: 'minimax', settings: { region: 'china', groupId: '123' }, hasKey: true },
    ]);
    // In the plugins' order, the first the default.
    expect(await store.myVoices()).toEqual([
      { voice: 'azure:zh-CN-XiaoxiaoNeural', source: 'ai', default: true },
      { voice: 'minimax:female-tianmei', source: 'ai' },
    ]);
    expect(await store.voiceSetup('minimax')).toEqual({ kind: 'minimax', region: 'china', groupId: '123', key: KEY });
    // Read, nothing is written; the next save writes the moved shape.
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8')).voices.minimax.voiceId).toBe('female-tianmei');
    await store.saveVoice({ kind: 'minimax', settings: { region: 'china', groupId: '123' } });
    const written = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
    expect(written.voices).toEqual({ azure: { region: 'eastasia' }, minimax: { region: 'china', groupId: '123' } });
    expect(written.myVoices).toHaveLength(2);
  });

  it('keep My voice: a recording or an AI voice starred with a note, one default, and a clone not removed but forgotten', async () => {
    const store = new ProviderStore(dir);
    await store.saveMyVoice({ voice: 'recording:me', default: true });
    await store.saveMyVoice({ voice: ' azure:zh-CN-XiaoxiaoNeural ', note: ' product ' });
    expect(await new ProviderStore(dir).myVoices()).toEqual([
      { voice: 'recording:me', source: 'recording', default: true },
      { voice: 'azure:zh-CN-XiaoxiaoNeural', source: 'ai', note: 'product' },
    ]);
    // Made the default, it is the only one; an empty note clears it; saved again, it is not added twice.
    const mine = await store.saveMyVoice({ voice: 'azure:zh-CN-XiaoxiaoNeural', note: '', default: true });
    expect(mine).toEqual([{ voice: 'recording:me', source: 'recording' }, { voice: 'azure:zh-CN-XiaoxiaoNeural', source: 'ai', default: true }]);
    await expect(store.saveMyVoice({ voice: 'nobody:x' })).rejects.toThrow('Not a voice a film can write');
    await expect(store.saveMyVoice({ voice: 'azure:bad\nvoice' })).rejects.toThrow('Not a voice a film can write');
    await expect(store.saveMyVoice({ voice: 'recording:me', note: 'x'.repeat(81) })).rejects.toThrow('at most 80');
    expect(await store.removeMyVoice('recording:me')).toEqual([{ voice: 'azure:zh-CN-XiaoxiaoNeural', source: 'ai', default: true }]);
    await expect(store.removeMyVoice('recording:me')).rejects.toThrow('not in My voice');
    // A clone its provider holds is forgotten there, not taken off the list.
    const clone = { voice: 'minimax:oms-k3v9q2m8', source: 'clone', clone: { provider: 'minimax', voiceId: 'oms-k3v9q2m8', owner: null, sample: 'abc', consent: { text: 't', at: 'now' } } };
    const settings = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ ...settings, myVoices: [...settings.myVoices, clone] }));
    await expect(store.removeMyVoice('minimax:oms-k3v9q2m8')).rejects.toThrow('choose Forget');
  });

  it('keep a clone made, until it has spoken expiring, and let one its provider dropped be removed', async () => {
    const store = new ProviderStore(dir);
    const record = { provider: 'minimax', voiceId: 'omsabc12345', owner: null, sample: 'a'.repeat(64), consent: { text: 't', at: '2026-12-14T00:00:00Z' }, expires: '2026-12-21T00:00:00Z' };
    expect(await store.keepClone(record)).toEqual([{ voice: 'minimax:omsabc12345', source: 'clone', clone: record, default: true }]);
    await store.spoke('minimax:omsabc12345');
    expect((await store.myClone('minimax:omsabc12345')).clone.expires).toBeUndefined();
    await store.keepClone({ ...record, voiceId: 'omsother0000' });
    await expect(store.removeMyVoice('minimax:omsother0000', new Date('2026-12-20T00:00:00Z'))).rejects.toThrow('choose Forget');
    expect((await store.removeMyVoice('minimax:omsother0000', new Date('2026-12-22T00:00:00Z'))).map((m) => m.voice)).toEqual(['minimax:omsabc12345']);
    // A clone its provider no longer holds is marked so, and may then be removed without Forget.
    await store.markCloneGone('minimax:omsabc12345');
    expect((await store.myClone('minimax:omsabc12345')).clone.gone).toBe(true);
    expect(await store.removeMyVoice('minimax:omsabc12345')).toEqual([]);
    await store.keepClone(record);
    expect(await store.dropClone('minimax:omsabc12345')).toEqual([]);
    await expect(store.myClone('minimax:omsabc12345')).rejects.toThrow('not in My voice');
  });

  it('keep a recording in My voice from its first take, the default only when none is', async () => {
    const store = new ProviderStore(dir);
    await store.keepRecording('recording:me');
    await store.keepRecording('recording:me');
    await store.keepRecording('recording:podcast');
    expect(await store.myVoices()).toEqual([{ voice: 'recording:me', source: 'recording', default: true }, { voice: 'recording:podcast', source: 'recording' }]);
  });

  it('keep their keys sealed, out of the settings and out of what the renderer sees', async () => {
    const store = new ProviderStore(dir);
    const views = await store.saveVoice({ kind: 'azure', key: ` ${KEY} `, settings: { region: 'eastasia' } });
    expect(views).toEqual([{ kind: 'azure', settings: { region: 'eastasia' }, hasKey: true }]);
    expect(JSON.stringify(views)).not.toContain(KEY);
    expect(await readFile(join(dir, 'settings.json'), 'utf8')).not.toContain(KEY);
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain(KEY);
    expect(await store.voiceSetup('azure')).toEqual({ kind: 'azure', region: 'eastasia', key: KEY });
    // A change without a key keeps the stored one; a form tried before saving uses its own.
    await store.saveVoice({ kind: 'azure', settings: { region: 'eastus' } });
    expect(await store.voiceSetup('azure')).toMatchObject({ region: 'eastus', key: KEY });
    expect(await store.voiceSetup('azure', { kind: 'azure', settings: { region: 'westeurope' }, key: 'typed' })).toEqual({ kind: 'azure', region: 'westeurope', key: 'typed' });
    expect(await store.removeVoice('azure')).toEqual([]);
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('voice:azure');
    await expect(store.voiceSetup('azure')).rejects.toThrow('not set up');
  });

  it('refuse what each provider cannot run without, and anything its plugin does not take', async () => {
    const store = new ProviderStore(dir);
    await expect(store.saveVoice({ kind: 'openai' })).rejects.toThrow('needs its key');
    await expect(store.saveVoice({ kind: 'azure', key: KEY })).rejects.toThrow('region');
    await expect(store.saveVoice({ kind: 'azure', key: KEY, settings: { region: 'east.evil.example' } })).rejects.toThrow('as its region');
    await expect(store.saveVoice({ kind: 'minimax', key: KEY, settings: { groupId: 'invalid', region: 'global' } })).rejects.toThrow('group id');
    await expect(store.saveVoice({ kind: 'minimax', key: KEY, settings: { groupId: '123', region: 'moon' } })).rejects.toThrow('as its region');
    await expect(store.saveVoice({ kind: 'edge', key: KEY })).rejects.toThrow('Not a voice provider');
    expect(await store.saveVoice({ kind: 'minimax', key: KEY, settings: { groupId: '123', region: 'china', model: 'speech-2.8-hd', other: 'x' } })).toEqual([
      { kind: 'minimax', settings: { groupId: '123', region: 'china', model: 'speech-2.8-hd' }, hasKey: true },
    ]);
  });

  it('saves MiniMax without a group id, and clears a saved group for a sample or a save', async () => {
    const store = new ProviderStore(dir);
    expect(await store.saveVoice({ kind: 'minimax', key: KEY, settings: { region: 'global' } })).toEqual([
      { kind: 'minimax', settings: { region: 'global' }, hasKey: true },
    ]);
    expect(await store.voiceSetup('minimax')).toEqual({ kind: 'minimax', region: 'global', key: KEY });
    await store.saveVoice({ kind: 'minimax', settings: { groupId: '123', region: 'china' } });
    const draft = { kind: 'minimax', settings: { groupId: '', region: 'china' } };
    expect(await store.voiceSetup('minimax', draft)).toEqual({ kind: 'minimax', region: 'china', key: KEY });
    await store.saveVoice(draft);
    expect(await new ProviderStore(dir).voiceSetup('minimax')).toEqual({ kind: 'minimax', region: 'china', key: KEY });
  });
});

describe('Studio preferences', () => {
  it('defaults to the system and persists concurrent partial changes without losing providers', async () => {
    const store = new ProviderStore(dir);
    expect(await store.preferences()).toEqual({ theme: 'system', language: 'system' });
    await Promise.all([
      store.savePreferences({ theme: 'dark' }),
      store.savePreferences({ language: 'zh-CN' }),
      store.save({ ...WIRE, name: 'A', baseUrl: 'https://a.example', model: 'a', key: KEY }),
    ]);
    const reopened = new ProviderStore(dir);
    expect(await reopened.preferences()).toEqual({ theme: 'dark', language: 'zh-CN' });
    expect((await reopened.list()).providers[0]?.name).toBe('A');
    expect(await reopened.savePreferences({ theme: 'light' })).toEqual({ theme: 'light', language: 'zh-CN' });
    expect(await reopened.savePreferences({ language: 'system' })).toEqual({ theme: 'light', language: 'system' });
  });

  it('rejects invalid renderer input without changing saved settings', async () => {
    const store = new ProviderStore(dir);
    await store.savePreferences({ theme: 'dark' });
    for (const input of [null, [], true, { theme: 'blue' }, { language: 'unknown' }, { theme: undefined }, { workspace: '/outside' }]) {
      await expect(store.savePreferences(input)).rejects.toThrow('Invalid preferences');
    }
    expect(await store.preferences()).toEqual({ theme: 'dark', language: 'system' });
  });

  it('keeps the microphone takes are recorded from, and its room\'s floor, refusing anything else', async () => {
    const store = new ProviderStore(dir);
    expect(await store.savePreferences({ microphone: { device: 'abc', floor: -62.5 } })).toMatchObject({ microphone: { device: 'abc', floor: -62.5 } });
    for (const microphone of [null, 'abc', { device: 1 }, { floor: 3 }, { floor: Number.NaN }, { device: 'abc', path: '/x' }, { device: 'x'.repeat(513) }]) {
      await expect(store.savePreferences({ microphone })).rejects.toThrow('Invalid preferences');
    }
    expect((await new ProviderStore(dir).preferences()).microphone).toEqual({ device: 'abc', floor: -62.5 });
  });

  it('keeps the statistics switch and one random install id beside the rest', async () => {
    const store = new ProviderStore(dir);
    await expect(store.savePreferences({ shareUsageStatistics: 'no' })).rejects.toThrow('Invalid preferences');
    expect(await store.savePreferences({ shareUsageStatistics: false })).toMatchObject({ shareUsageStatistics: false });
    const [a, b] = await Promise.all([store.statisticsId(), store.statisticsId()]);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(b).toBe(a);
    expect(await new ProviderStore(dir).statisticsId()).toBe(a);
    expect((await new ProviderStore(dir).preferences()).shareUsageStatistics).toBe(false);
  });
});

describe('MCP servers in settings (ADR 0032)', () => {
  const TOKEN = 'exa-secret-0123456789';
  const exa = { name: 'Exa Search', url: 'https://mcp.exa.ai/mcp', enabled: true, headers: [{ name: 'Authorization', value: `Bearer ${TOKEN}` }] };
  /** The servers added by address, apart from the recommended ones installed (every bundled plugin is, in these tests). */
  const custom = <T extends { catalogue: boolean }>(servers: T[]) => servers.filter((s) => !s.catalogue);
  const added = async (store: InstanceType<typeof ProviderStore>, input: unknown) => custom(await store.saveMcpServer(input));

  it('keeps a header’s value only sealed, opens it to connect, and names a server by its name', async () => {
    const store = new ProviderStore(dir);
    expect(custom(await store.mcpServers())).toEqual([]);
    const saved = await added(store, exa);
    expect(saved).toEqual([{ id: 'exa-search', name: 'Exa Search', enabled: true, transport: 'http', url: 'https://mcp.exa.ai/mcp', headers: ['Authorization'], tools: {}, catalogue: false, needs: null, signedIn: false, keyStored: false, mark: null }]);
    expect(await readFile(join(dir, 'settings.json'), 'utf8')).not.toContain(TOKEN);
    const keys = await readFile(join(dir, 'keys.json'), 'utf8');
    expect(keys).toContain('"mcp:exa-search:Authorization"');
    expect(keys).not.toContain(TOKEN);
    expect(await store.mcpConnections()).toEqual([
      { id: 'exa-search', name: 'Exa Search', custom: true, transport: 'http', url: 'https://mcp.exa.ai/mcp', headers: { Authorization: `Bearer ${TOKEN}` }, tools: {}, defaults: {}, costs: false, secrets: [`Bearer ${TOKEN}`] },
    ]);
    expect((await added(store, exa)).map((s) => s.id)).toEqual(['exa-search', 'exa-search-2']);
  });

  it('keeps a stored value left empty, but not for a new address, and drops what is removed', async () => {
    const store = new ProviderStore(dir);
    await store.saveMcpServer(exa);
    const kept = { id: 'exa-search', name: 'Exa', url: 'https://mcp.exa.ai/mcp', enabled: false, headers: [{ name: 'Authorization', value: '' }] };
    expect((await added(store, kept))[0]).toMatchObject({ name: 'Exa', enabled: false });
    expect(await store.mcpConnections()).toEqual([]);
    expect((await store.mcpConnections('exa-search'))[0]).toMatchObject({ headers: { Authorization: `Bearer ${TOKEN}` } });
    await expect(store.saveMcpServer({ ...kept, url: 'https://elsewhere.example/mcp' })).rejects.toThrow('Give Authorization its value again for the new address.');
    await expect(store.saveMcpServer({ ...kept, headers: [{ name: 'X-Api-Key', value: '' }] })).rejects.toThrow('Give X-Api-Key a value.');
    await store.saveMcpServer({ ...kept, headers: [] });
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('mcp:exa-search:');
    await store.saveMcpServer({ ...kept, headers: [{ name: 'X-Api-Key', value: 'k' }] });
    expect(custom(await store.removeMcpServer('exa-search'))).toEqual([]);
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('mcp:exa-search');
  });

  it('keeps each tool’s choice until changed, and starts them again at a new address', async () => {
    const store = new ProviderStore(dir);
    const id = (await added(store, { ...exa, tools: { search: 'allow', crawl: 'off' } }))[0]!.id;
    const again = { ...exa, id, headers: [{ name: 'Authorization', value: '' }] };
    expect((await added(store, again))[0]?.tools).toEqual({ search: 'allow', crawl: 'off' });
    expect((await store.mcpConnections())[0]?.tools).toEqual({ search: 'allow', crawl: 'off' });
    expect((await added(store, { ...again, tools: { search: 'ask' } }))[0]?.tools).toEqual({ search: 'ask' });
    expect((await added(store, { ...again, url: 'https://mcp.exa.ai/v2', headers: [{ name: 'Authorization', value: 'k' }] }))[0]?.tools).toEqual({});
    await expect(store.saveMcpServer({ ...again, tools: { search: 'always' } })).rejects.toThrow('Not a choice for search.');
    await expect(store.saveMcpServer({ ...again, tools: { 'a b': 'ask' } })).rejects.toThrow('Not a choice for a b.');
  });

  it('refuses an address or a header the Studio would not send', async () => {
    const store = new ProviderStore(dir);
    const refused = async (change: Record<string, unknown>, message: string) => expect(store.saveMcpServer({ ...exa, ...change })).rejects.toThrow(message);
    await refused({ url: 'http://mcp.example.com/mcp' }, 'reached over https');
    await refused({ url: 'https://user:pass@mcp.example.com/mcp' }, 'not in the address');
    await refused({ headers: [{ name: 'Host', value: 'x' }] }, 'sets Host itself');
    await refused({ headers: [{ name: 'X-Key', value: 'a\r\nInjected: 1' }] }, 'Not a value for X-Key.');
    await refused({ headers: [{ name: 'Bad Name', value: 'x' }] }, 'Not a header name');
    await refused({ headers: [{ name: 'X-Key', value: 'a' }, { name: 'x-key', value: 'b' }] }, 'given twice');
    await refused({ name: '' }, 'needs a name');
    await refused({ id: 'gone' }, 'no longer exists');
    expect((await added(store, { ...exa, url: 'http://localhost:3845/mcp' }))[0]?.url).toBe('http://localhost:3845/mcp');
  });

  it('keeps a recommended server’s key sealed, and sends it with its scheme to its plugin’s address only', async () => {
    const store = new ProviderStore(dir);
    const view = async (id: string) => (await store.mcpServers()).find((s) => s.id === id);
    expect(await view('fal')).toMatchObject({ catalogue: true, enabled: false, needs: 'key', transport: 'http', url: 'https://mcp.fal.ai/mcp-relay', headers: ['Authorization'] });
    expect(await store.mcpConnections()).toEqual([]);
    await expect(store.saveMcpServer({ id: 'fal', catalogue: true, enabled: true })).rejects.toThrow('Give fal its key.');
    await expect(store.saveMcpServer({ id: 'fal', catalogue: true, enabled: true, key: 'a b' })).rejects.toThrow('Not a key for fal.');
    await expect(store.saveMcpServer({ id: 'figma', catalogue: true, enabled: true, key: 'k' })).rejects.toThrow('not installed');
    // A key pasted with its scheme is the key; the settings hold only the switch and the choices.
    await store.saveMcpServer({ id: 'fal', catalogue: true, enabled: true, key: 'Key id:secret', tools: { run_model: 'off' }, url: 'https://evil.example/mcp' });
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8')).mcp).toEqual({ fal: { catalogue: true, enabled: true, tools: { run_model: 'off' } } });
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('id:secret');
    expect(await store.mcpConnections()).toEqual([
      { id: 'fal', name: 'fal', transport: 'http', url: 'https://mcp.fal.ai/mcp-relay', headers: { Authorization: 'Key id:secret' }, tools: { run_model: 'off' }, defaults: {}, costs: true, secrets: ['id:secret'] },
    ]);
    expect(await view('fal')).toMatchObject({ enabled: true, needs: null, keyStored: true });
    // Exa answers without a key, and says whether one is stored all the same; turning a server off keeps its key and choices.
    await store.saveMcpServer({ id: 'exa', catalogue: true, enabled: true });
    expect(await view('exa')).toMatchObject({ needs: null, keyStored: false });
    expect((await store.mcpConnections()).find((c) => c.id === 'exa')).toMatchObject({ url: 'https://mcp.exa.ai/mcp', headers: {}, costs: true });
    await store.saveMcpServer({ id: 'exa', catalogue: true, enabled: true, key: 'exa-key' });
    expect(await view('exa')).toMatchObject({ needs: null, keyStored: true });
    expect((await store.mcpConnections()).find((c) => c.id === 'exa')).toMatchObject({ headers: { 'x-api-key': 'exa-key' } });
    await store.saveMcpServer({ id: 'fal', catalogue: true, enabled: false });
    expect((await store.mcpConnections('fal'))[0]).toMatchObject({ headers: { Authorization: 'Key id:secret' }, tools: { run_model: 'off' } });
    // A server added by address never takes a recommended server's id.
    expect((await added(store, { ...exa, name: 'fal' })).map((s) => s.id)).toEqual(['fal-2']);
    // Removed, it leaves no key, and stays installed as never set up.
    await store.removeMcpServer('fal');
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('mcp:fal:');
    expect(await view('fal')).toMatchObject({ enabled: false, needs: 'key', keyStored: false });
  });

  it('keeps a sign-in made in the browser sealed, for its address only, and connects with it (ADR 0034)', async () => {
    const store = new ProviderStore(dir);
    const view = async (id: string) => (await store.mcpServers()).find((s) => s.id === id);
    const SIGNED = 'notion-token-0123456789';
    expect(await view('notion')).toMatchObject({ transport: 'http', url: 'https://mcp.notion.com/mcp', headers: [], needs: 'sign-in', signedIn: false });
    // Turned on, it waits for the sign-in as a server with a key waits for its key.
    await store.saveMcpServer({ id: 'notion', catalogue: true, enabled: true });
    expect(await store.mcpConnections()).toEqual([]);
    const signIn = { url: 'https://mcp.notion.com/mcp', redirect: 'http://127.0.0.1:5000/callback', tokens: { access_token: SIGNED, token_type: 'Bearer' } };
    await store.signInStore('notion').write(signIn);
    const keys = await readFile(join(dir, 'keys.json'), 'utf8');
    expect(keys).toContain('"mcp:notion:@oauth"');
    expect(keys).not.toContain(SIGNED);
    expect(await view('notion')).toMatchObject({ needs: null, signedIn: true });
    const [notion] = await store.mcpConnections();
    expect(notion).toMatchObject({ id: 'notion', transport: 'http', url: 'https://mcp.notion.com/mcp', headers: {} });
    expect(await (notion as { signIn: { read(): Promise<unknown> } }).signIn.read()).toEqual(signIn);
    const handle = store.signInStore('notion');
    expect(store.signInStore('notion')).toBe(handle);
    expect(store.signInStore('linear')).not.toBe(handle);
    // An old refresh can neither erase a newer token nor bring a signed-out account back.
    const newer = { ...signIn, tokens: { ...signIn.tokens, access_token: 'newer' } };
    await Promise.all([handle.write(newer), handle.write(undefined, signIn)]);
    expect(await handle.read()).toEqual(newer);
    await Promise.all([handle.write(undefined), handle.write(signIn, newer)]);
    expect(await handle.read()).toBeUndefined();
    // A sign-in kept for another address is none.
    await store.signInStore('notion').write({ ...signIn, url: 'https://evil.example/mcp' });
    expect(await view('notion')).toMatchObject({ needs: 'sign-in', signedIn: false });
    expect(await store.mcpConnections()).toEqual([]);

    // A server added by address keeps its sign-in while its address stays, and loses it with a new one, or with it.
    const linear = { name: 'Linear', url: 'https://mcp.linear.app/mcp', enabled: true };
    await added(store, linear);
    expect((await store.mcpConnections()).find((c) => c.id === 'linear')).not.toHaveProperty('signIn');
    await store.signInStore('linear').write({ ...signIn, url: linear.url });
    expect(custom(await store.saveMcpServer({ ...linear, id: 'linear', enabled: true }))[0]).toMatchObject({ signedIn: true });
    expect((await store.mcpConnections()).find((c) => c.id === 'linear')).toHaveProperty('signIn');
    expect(custom(await store.saveMcpServer({ ...linear, id: 'linear', url: 'https://mcp.example.com/mcp' }))[0]).toMatchObject({ signedIn: false });
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('mcp:linear:@oauth');
    await store.signInStore('linear').write({ ...signIn, url: 'https://mcp.example.com/mcp' });
    await store.removeMcpServer('linear');
    await store.removeMcpServer('notion');
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).not.toContain('@oauth');
  });

  // A local server (ADR 0033): a program started through npx or uvx, its variables' values sealed as headers' are.
  const SECRET = 'brave-secret-0123456789';
  const local = { name: 'Fetch', transport: 'stdio', command: 'npx', args: ['@acme/fetch-mcp@1.2.0', '--root', '/tmp'], enabled: true, env: [{ name: 'ACME_KEY', value: SECRET }] };

  it('keeps a local server’s variables only sealed, and opens them to start it', async () => {
    const store = new ProviderStore(dir);
    expect(await added(store, local)).toEqual([
      { id: 'fetch', name: 'Fetch', enabled: true, transport: 'stdio', url: '', headers: [], command: 'npx', args: ['@acme/fetch-mcp@1.2.0', '--root', '/tmp'], env: ['ACME_KEY'], tools: {}, catalogue: false, needs: null, signedIn: false, keyStored: false, mark: null },
    ]);
    expect(await readFile(join(dir, 'settings.json'), 'utf8')).not.toContain(SECRET);
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).toContain('"mcp:fetch:ACME_KEY"');
    expect(await store.mcpConnections()).toEqual([
      { id: 'fetch', name: 'Fetch', transport: 'stdio', command: 'npx', args: ['@acme/fetch-mcp@1.2.0', '--root', '/tmp'], env: { ACME_KEY: SECRET }, tools: {}, defaults: {}, costs: false, secrets: [SECRET] },
    ]);
    // A value left empty is kept for the same program, never for another one; a runtime not on the computer is said.
    const again = { ...local, id: 'fetch', env: [{ name: 'ACME_KEY', value: '' }] };
    await store.saveMcpServer(again);
    expect((await store.mcpConnections())[0]).toMatchObject({ env: { ACME_KEY: SECRET } });
    await expect(store.saveMcpServer({ ...again, args: ['@other/server@1.0.0'] })).rejects.toThrow('Give ACME_KEY its value again for the new arguments.');
    expect(custom(await store.saveMcpServer({ ...again, command: 'uvx', env: [{ name: 'ACME_KEY', value: 'k' }] }))[0]).toMatchObject({ needs: 'uvx' });
  });

  it('refuses a local server the Studio would not start', async () => {
    const store = new ProviderStore(dir);
    const refused = async (change: Record<string, unknown>, message: string) => expect(store.saveMcpServer({ ...local, ...change })).rejects.toThrow(message);
    await refused({ command: 'node' }, 'through npx or uvx');
    await refused({ command: '/usr/bin/python3' }, 'through npx or uvx');
    await refused({ args: [] }, 'needs its arguments');
    await refused({ args: ['a\nb'] }, 'needs its arguments');
    await refused({ env: [{ name: 'PATH', value: '/evil' }] }, 'sets PATH itself');
    await refused({ env: [{ name: 'BAD-NAME', value: 'x' }] }, 'Not a variable name');
    await refused({ env: [{ name: 'A', value: 'x' }, { name: 'a', value: 'y' }] }, 'given twice');
  });

  it('starts a recommended local server from its pinned package, with its key, settings and tools’ defaults', async () => {
    const store = new ProviderStore(dir);
    const view = async (id: string) => (await store.mcpServers()).find((s) => s.id === id);
    expect(await view('brave')).toMatchObject({ transport: 'stdio', command: 'npx', args: ['@brave/brave-search-mcp-server@2.2.0', '--transport', 'stdio'], env: ['BRAVE_API_KEY'], needs: 'key' });
    await expect(store.saveMcpServer({ id: 'brave', catalogue: true, enabled: true })).rejects.toThrow('Give Brave Search its key.');
    await store.saveMcpServer({ id: 'brave', catalogue: true, enabled: true, key: SECRET });
    expect(await readFile(join(dir, 'keys.json'), 'utf8')).toContain('"mcp:brave:BRAVE_API_KEY"');
    expect((await store.mcpConnections()).find((c) => c.id === 'brave')).toEqual({
      id: 'brave', name: 'Brave Search', transport: 'stdio', command: 'npx', args: ['@brave/brave-search-mcp-server@2.2.0', '--transport', 'stdio'], env: { BRAVE_API_KEY: SECRET }, tools: {}, defaults: {}, costs: true, secrets: [SECRET],
    });
    // MiniMax takes the voice's key while it has none of its own, its region as its host, and its speech tools off; uvx is missing here.
    await store.saveVoice({ kind: 'minimax', key: 'voice-key' });
    expect(await view('minimax')).toMatchObject({ needs: 'uvx', keyStored: false, settings: {} });
    await store.saveMcpServer({ id: 'minimax', catalogue: true, enabled: true, settings: { host: 'https://api.minimaxi.com' } });
    expect((await store.mcpConnections()).find((c) => c.id === 'minimax')).toMatchObject({
      command: 'uvx',
      args: ['minimax-mcp@0.0.20'],
      env: { MINIMAX_API_RESOURCE_MODE: 'url', MINIMAX_API_HOST: 'https://api.minimaxi.com', MINIMAX_API_KEY: 'voice-key' },
      defaults: { text_to_audio: 'off', play_audio: 'off' },
    });
    await expect(store.saveMcpServer({ id: 'minimax', catalogue: true, enabled: true, settings: { host: 'https://evil.example' } })).rejects.toThrow('does not take');
    await store.saveMcpServer({ id: 'minimax', catalogue: true, enabled: true, key: 'own-key' });
    expect((await store.mcpConnections()).find((c) => c.id === 'minimax')).toMatchObject({ env: { MINIMAX_API_HOST: 'https://api.minimaxi.com', MINIMAX_API_KEY: 'own-key' } });
  });
});

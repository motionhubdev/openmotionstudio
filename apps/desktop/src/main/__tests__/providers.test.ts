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

const { ProviderStore } = await import('../providers');

const KEY = 'sk-ant-secret-0123456789';
const WIRE = { protocol: 'anthropic' as const };
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-providers-'));
});

afterEach(async () => {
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
      store.saveVoice({ kind: 'minimax', key: 'voice-key', voiceId: 'female-tianmei' }),
    ]);
    expect((await store.list()).providers.map((p) => [p.name, p.hasKey])).toEqual([['A', true], ['B', true]]);
    expect(await store.voiceSetup('minimax')).toMatchObject({ key: 'voice-key' });
    expect((await store.voices())[0]).toMatchObject({ kind: 'minimax', voiceId: 'female-tianmei' });
  });

  it('keeps the key sealed, out of the settings and out of what the renderer sees', async () => {
    const store = new ProviderStore(dir);
    const listed = await store.save({ ...WIRE, name: 'Anthropic', baseUrl: 'https://api.anthropic.com/', model: 'claude-opus-5-5', key: KEY });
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
  it('are kept in settings.json beside the providers, each agent on its own, unset meaning its own default', async () => {
    const store = new ProviderStore(dir);
    expect(await store.agentSettings()).toEqual({
      claude: { model: '', effort: '', fallbackModel: '', budgetUsd: null },
      codex: { model: '', effort: '' },
      kimi: { model: '', effort: '' },
      antigravity: { model: '', effort: '' },
      gemini: { model: '', effort: '' },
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

describe('a provider’s mark', () => {
  it('is its maker’s in the catalogue, by its way in or its address, and none elsewhere', async () => {
    const store = new ProviderStore(dir);
    await store.save({ ...WIRE, name: 'My DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', key: KEY });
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

  it('reads a provider saved before it by the way in at its address, its images flag ignored', async () => {
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({
        providers: [
          { id: 'a', name: 'Kimi', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro', images: false },
          { id: 'b', name: 'Old Kimi', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', images: true },
          { id: 'c', name: 'Mine', protocol: 'openai', baseUrl: 'https://llm.example.com/v1', model: 'm', images: true },
        ],
        active: 'b',
      }),
    );
    await writeFile(join(dir, 'keys.json'), JSON.stringify({ a: 'x', b: 'x', c: 'x' }));
    const store = new ProviderStore(dir);
    const { providers } = await store.list();
    expect(providers.map((p) => [p.id, p.needsModel, p.ready])).toEqual([
      ['a', false, true],
      ['b', true, false],
      ['c', true, false],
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
  it('read a v0.1 settings.json and keys.json as they are, and write voices back the same shape', async () => {
    // As v0.1 kept them: each voice's settings flat beside its chosen voice, its key as voice:<kind>.
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ providers: [], active: null, voices: { minimax: { region: 'china', groupId: '123', voiceId: 'female-tianmei' }, azure: { region: 'eastasia' } } }));
    await writeFile(join(dir, 'keys.json'), JSON.stringify({ 'voice:minimax': Buffer.from([...KEY].reverse().join('')).toString('base64'), 'voice:azure': Buffer.from('ka').toString('base64') }));
    const store = new ProviderStore(dir);
    expect(await store.voices()).toEqual([
      { kind: 'azure', settings: { region: 'eastasia' }, hasKey: true },
      { kind: 'minimax', voiceId: 'female-tianmei', settings: { region: 'china', groupId: '123' }, hasKey: true },
    ]);
    expect(await store.voiceSetup('minimax')).toEqual({ kind: 'minimax', region: 'china', groupId: '123', key: KEY });
    await store.saveVoice({ kind: 'minimax', settings: { region: 'china', groupId: '123' }, voiceId: 'female-tianmei' });
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8')).voices.minimax).toEqual({ region: 'china', groupId: '123', voiceId: 'female-tianmei' });
  });

  it('keeps the selected voice across settings reloads, and lets the person clear it', async () => {
    const store = new ProviderStore(dir);
    await store.saveVoice({ kind: 'minimax', key: KEY, voiceId: ' female-tianmei ' });
    expect(await new ProviderStore(dir).voices()).toEqual([{ kind: 'minimax', voiceId: 'female-tianmei', settings: { region: 'global' }, hasKey: true }]);
    await store.saveVoice({ kind: 'minimax', voiceId: '' });
    expect(await store.voices()).toEqual([{ kind: 'minimax', settings: { region: 'global' }, hasKey: true }]);
    await expect(store.saveVoice({ kind: 'minimax', voiceId: 'bad\nvoice' })).rejects.toThrow('voice id');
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

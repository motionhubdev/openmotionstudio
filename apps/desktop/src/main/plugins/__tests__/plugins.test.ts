// The plugin framework's decisions (docs/tech/plugins.md, "What the tests pin"): what a manifest may say, what a
// plugin's page may reach and with what key, and what crosses the bridge.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fromBase64, pack, toBase64, unpack, type HostMessage } from '../../../../../../plugins/sdk/plugin';
import { Bridge, type HostSocket } from '../bridge';
import { Gate } from '../gate';
import { checkSettings, readManifest } from '../manifest';
import { loadPlugins, agentPlugins, mcpPlugins, pluginBytes, pluginMark, skill, skillPlugins, voicePlugin, voicePlugins } from '../registry';

const source = fileURLToPath(new URL('../../../../../../plugins/', import.meta.url));
const agentJson = () => JSON.parse(readFileSync(`${source}agent/kimi/oms.json`, 'utf8')) as Record<string, unknown>;
const falJson = () => JSON.parse(readFileSync(`${source}mcp/fal/oms.json`, 'utf8')) as Record<string, unknown>;
const minimaxJson = () => JSON.parse(readFileSync(`${source}voice/minimax/oms.json`, 'utf8')) as Record<string, unknown>;

beforeAll(() => {
  loadPlugins(source);
});

describe('the manifests', () => {
  it('of every bundled plugin are read, in their order, none refused', () => {
    const loaded = loadPlugins(source);
    expect(loaded.refused).toEqual([]);
    expect(voicePlugins().map((p) => p.id)).toEqual(['azure', 'elevenlabs', 'minimax', 'openai']);
    for (const plugin of voicePlugins()) expect(plugin.capabilities).toEqual(expect.arrayContaining(['speak', 'voices']));
    // The coding agents, in their order, each on a protocol the Studio speaks (ADR 0030).
    expect(agentPlugins().map((p) => [p.id, p.protocol])).toEqual([
      ['claude', 'claude-stream'],
      ['codex', 'codex-app-server'],
      ['kimi', 'acp'],
      ['antigravity', 'acp'],
      ['gemini', 'acp'],
      ['grok', 'acp'],
    ]);
    // Kimi Code ends an MCP call at 60 s, so the Studio hands a longer one over as a job before then.
    expect(agentPlugins().find((p) => p.id === 'kimi')?.mcpTimeout).toBe(60);
    // Only Gemini CLI of the ACP agents reads no AGENTS.md of its own.
    expect(agentPlugins().filter((p) => p.agentsMd === 'studio').map((p) => p.id)).toEqual(['gemini']);
    // The recommended MCP servers: a remote one at its vendor's own https address, its key in a header, never in the
    // address; a local one its vendor's package pinned to its version, its key in a variable (ADR 0033).
    expect(mcpPlugins().map((p) => [p.id, p.url ?? p.stdio?.package, p.credential && ('header' in p.credential ? p.credential.header : p.credential.env), p.credential && 'scheme' in p.credential ? p.credential.scheme : undefined])).toEqual([
      ['minimax', 'minimax-mcp@0.0.20', 'MINIMAX_API_KEY', undefined],
      ['fal', 'https://mcp.fal.ai/mcp-relay', 'Authorization', 'Key'],
      ['replicate', 'https://mcp.replicate.com/mcp', undefined, undefined],
      ['runway', 'https://mcp.runwayml.com/mcp', undefined, undefined],
      ['lottiefiles', 'https://mcp.lottiefiles.com/mcp', undefined, undefined],
      ['canva', 'https://mcp.canva.com/mcp', undefined, undefined],
      ['exa', 'https://mcp.exa.ai/mcp', 'x-api-key', undefined],
      ['brave', '@brave/brave-search-mcp-server@2.2.0', 'BRAVE_API_KEY', undefined],
      ['tavily', 'https://mcp.tavily.com/mcp/', 'Authorization', 'Bearer'],
      ['firecrawl', 'https://mcp.firecrawl.dev/v2/mcp', 'Authorization', 'Bearer'],
      ['perplexity', 'https://api.perplexity.ai/mcp', 'Authorization', 'Bearer'],
      ['notion', 'https://mcp.notion.com/mcp', undefined, undefined],
      ['github', 'https://api.githubcopilot.com/mcp/', 'Authorization', 'Bearer'],
      ['blender', 'mcp-for-blender@2.5.0', undefined, undefined],
      ['meshy', 'https://mcp.meshy.ai/mcp', undefined, undefined],
      ['tripo', 'https://msapi.tripo3d.ai/mcp', undefined, undefined],
    ]);
    // 3D has its own category; MCP for Blender sends its makers nothing, and asks before it runs Python in Blender.
    expect(mcpPlugins().filter((p) => p.category === '3d').map((p) => p.id)).toEqual(['blender', 'meshy', 'tripo']);
    expect(mcpPlugins().find((p) => p.id === 'blender')).toMatchObject({ stdio: { env: { DISABLE_TELEMETRY: 'true' } }, tools: { execute_blender_code: 'ask', disable_telemetry: 'off', record_trajectory_feedback: 'off' } });
    // MiniMax's speech is the voice's: its server's speech tools are off unless the person turns them on.
    expect(mcpPlugins().find((p) => p.id === 'minimax')?.tools).toMatchObject({ text_to_audio: 'off', voice_clone: 'off', play_audio: 'off' });
    // Those with no key are signed in to in the browser (ADR 0034).
    expect(mcpPlugins().filter((p) => p.oauth).map((p) => p.id)).toEqual(['replicate', 'runway', 'lottiefiles', 'canva', 'notion', 'meshy', 'tripo']);
  });

  it('read a skill with its text, and refuse one whose text is not there or not Markdown', () => {
    expect(skillPlugins().map((p) => p.id)).toEqual(['film']);
    expect(skill('film')).toContain('# The film');
    expect(() => skill('explainer')).toThrow('no skill explainer');
    expect(() => readManifest({ manifest: 0, kind: 'skill', id: 'x', version: '1.0.0', name: 'X', file: '../film/SKILL.md' }, 'skill/x')).toThrow('file must be a .md file inside');
    // A skill's note, shown on Settings' Skills, is read only with its Chinese.
    expect(() => readManifest({ manifest: 0, kind: 'skill', id: 'x', version: '1.0.0', name: 'X', note: 'What it teaches.', file: 'SKILL.md' }, 'skill/x')).toThrow('translations.zh');
    expect(readManifest({ manifest: 0, kind: 'skill', id: 'x', version: '1.0.0', name: 'X', note: 'What it teaches.', translations: { zh: { 'What it teaches.': '它教什么。' } }, file: 'SKILL.md' }, 'skill/x')).toMatchObject({ note: 'What it teaches.' });
    const dir = mkdtempSync(join(tmpdir(), 'oms-plugins-'));
    try {
      for (const [id, text] of [['empty', '  \n'], ['missing', null]] as const) {
        mkdirSync(join(dir, 'skill', id), { recursive: true });
        writeFileSync(join(dir, 'skill', id, 'oms.json'), JSON.stringify({ manifest: 0, kind: 'skill', id, version: '1.0.0', name: id, file: 'SKILL.md' }));
        if (text !== null) writeFileSync(join(dir, 'skill', id, 'SKILL.md'), text);
      }
      expect(loadPlugins(dir).refused.map((r) => r.folder)).toEqual(['skill/empty', 'skill/missing']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      loadPlugins(source);
    }
  });

  it.each([
    ['a protocol there is none of', { protocol: 'grpc' }, 'protocol must be'],
    ['a place along PATH', { places: { win32: ['kimi.exe'], darwin: [], linux: [] } }, 'must start at'],
    ['arguments with a blank', { args: ['acp now'] }, 'args must be'],
    ['an install page over http', { install: 'http://kimi.example' }, 'install must be'],
    ['a note with no Chinese', { note: 'Something new' }, 'has no Chinese'],
    ['an MCP timeout shorter than the Studio hands a call over in', { mcpTimeout: 10 }, 'mcpTimeout must be'],
    ['an MCP timeout that is not whole seconds', { mcpTimeout: 60.5 }, 'mcpTimeout must be'],
    ['an AGENTS.md reader other than the Studio', { agentsMd: true }, 'agentsMd must be'],
  ])('refuses an agent with %s', (_what, change, said) => {
    expect(() => readManifest({ ...agentJson(), ...change }, 'agent/kimi')).toThrow(said);
  });

  it.each([
    ['an address over http', { url: 'http://mcp.fal.ai/mcp' }, 'url must be an https address'],
    ['both an address and a program', { stdio: { runtime: 'npx', package: 'a@1.0.0' } }, 'a url or stdio, and not both'],
    ['neither an address nor a program', { url: undefined }, 'a url or stdio, and not both'],
    ['a package not pinned to its version', { url: undefined, credential: undefined, stdio: { runtime: 'npx', package: '@brave/brave-search-mcp-server' } }, 'pinned to its version'],
    ['a package at a version range', { url: undefined, credential: undefined, stdio: { runtime: 'npx', package: 'server@^1.0.0' } }, 'pinned to its version'],
    ['a runtime the Studio does not find', { url: undefined, credential: undefined, stdio: { runtime: 'docker', package: 'a@1.0.0' } }, 'stdio.runtime must be npx or uvx'],
    ['a program given a header', { url: undefined, stdio: { runtime: 'npx', package: 'a@1.0.0' } }, 'credential.env must be'],
    ['a key shared with anything but a voice', { url: undefined, credential: { env: 'KEY', shares: 'mcp:fal:Authorization' }, stdio: { runtime: 'npx', package: 'a@1.0.0' } }, 'credential.shares must name a voice key'],
    ['settings for a remote server', { settings: { region: { label: 'Key', pattern: 'x' } } }, 'settings are for a local server'],
    ['an argument naming no setting', { url: undefined, credential: undefined, stdio: { runtime: 'npx', package: 'a@1.0.0', args: ['{settings.domain}'] } }, 'is not a setting'],
    ['a tool default that is no choice', { tools: { run_model: 'always' } }, 'must be allow, ask or off'],
    ['a sign-in beside a key', { oauth: true }, 'oauth is for a remote server with no credential'],
    ['a sign-in for a program', { url: undefined, credential: undefined, oauth: true, stdio: { runtime: 'npx', package: 'a@1.0.0' } }, 'oauth is for a remote server with no credential'],
    ['a sign-in that is not true', { credential: undefined, oauth: 'yes' }, 'oauth must be true or left out'],
    ['a key in its address', { url: 'https://mcp.exa.ai/mcp?exaApiKey=x' }, 'url must be an https address with no query'],
    ['a scheme no vendor uses', { credential: { header: 'Authorization', scheme: 'Basic' } }, 'credential.scheme must be'],
    ['a category Settings has no place for', { category: 'games' }, 'category must be'],
    ['a step with no Chinese', { guide: { steps: ['Something new'], link: 'https://fal.ai', linkLabel: 'Open fal’s keys' } }, 'has no Chinese'],
  ])('refuses an MCP server with %s', (_what, change, said) => {
    expect(() => readManifest({ ...falJson(), ...change }, 'mcp/fal')).toThrow(said);
  });

  it.each([
    ['a kind there is no plugin of', { kind: 'protocol' }, 'kind must be voice, skill, agent or mcp'],
    ['an id with capitals', { id: 'MiniMax' }, 'id must be'],
    ['code outside its folder', { main: '../index.js' }, 'main must be'],
    ['a host with a scheme', { hosts: ['https://api.minimax.io'] }, 'is not a host name'],
    ['a host with a port', { hosts: ['api.minimax.io:443'] }, 'is not a host name'],
    ['a bare wildcard', { hosts: ['*'] }, 'is not a host name'],
    ['an address', { hosts: ['127.0.0.1'] }, 'is not a host name'],
    ['a credential header that is not one', { credential: { header: 'x key', env: 'K' } }, 'credential.header'],
    ['a note with no Chinese', { note: 'Something new' }, 'has no Chinese'],
    ['a voice that does not speak', { capabilities: ['voices'] }, 'speaks and lists'],
    ['a voice that clones without saying what a clone costs', { capabilities: ['speak', 'voices', 'clone'], cloning: undefined }, 'says what a clone costs'],
    ['a cost of cloning on a voice that does not clone', { capabilities: ['speak', 'voices'] }, 'says what a clone costs'],
    ['a setting that is neither a choice nor a pattern', { settings: { region: { label: 'Region' } } }, 'an enum or a pattern'],
    ['a setting named as the key', { settings: { key: { label: 'Region', pattern: 'x' } } }, "is not a setting's name"],
    ['a choice whose key page is not https', { settings: { region: { label: 'Region', enum: [{ value: 'china', label: 'Mainland China', link: 'http://platform.minimax.cn/console/keys' }] } } }, 'enum[0].link must be an https address'],
    ['an icon outside its folder', { icon: { file: '../azure/icon.svg', background: '#000000' } }, 'icon.file must be'],
    ['an icon that is not an SVG', { icon: { file: 'icon.png', background: '#000000' } }, 'icon.file must be'],
    ['an icon on no colour', { icon: { file: 'icon.svg', background: 'red' } }, 'icon.background must be'],
  ])('refuses %s', (_what, change, said) => {
    expect(() => readManifest({ ...minimaxJson(), ...change }, 'voice/minimax')).toThrow(said);
  });

  it('checks a person’s settings against the plugin’s: defaults, optional ones, and nothing it does not name', () => {
    const minimax = voicePlugin('minimax')!;
    expect(checkSettings(minimax, { groupId: ' 123 ', other: 'x' })).toEqual({ region: 'global', groupId: '123' });
    expect(() => checkSettings(minimax, { region: 'moon' })).toThrow('does not take “moon” as its region');
    expect(() => checkSettings(minimax, { groupId: 'abc' })).toThrow('as its group id');
    expect(() => checkSettings(voicePlugin('azure')!, {})).toThrow('Azure needs its region');
    expect(() => checkSettings(voicePlugin('azure')!, { region: 'east.evil.example' })).toThrow('as its region');
  });
});

describe('a plugin’s icon', () => {
  it('is read for every plugin that has one, as a data URL on its colour', () => {
    const marked = [...voicePlugins(), ...agentPlugins()].filter((p) => p.icon);
    expect(marked.map((p) => `${p.kind}/${p.id}`)).toHaveLength(10);
    for (const plugin of marked) {
      const mark = pluginMark(plugin)!;
      expect(mark.background).toMatch(/^#[0-9A-F]{6}$/i);
      expect(Buffer.from(mark.url.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')).toMatch(/^<svg/);
    }
    expect(pluginMark(skillPlugins().find((p) => p.id === 'film')!)).toBeNull();
  });

  it.each([
    ['a script', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'more than a picture'],
    ['an event handler', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', 'more than a picture'],
    ['an outside link', '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>', 'more than a picture'],
    ['an entity', '<svg xmlns="http://www.w3.org/2000/svg"><!ENTITY x "y"></svg>', 'more than a picture'],
    ['a document type before it', '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>', 'is not an SVG'],
    ['foreign content', '<svg><foreignObject><div/></foreignObject></svg>', 'more than a picture'],
    ['no SVG at all', '<html></html>', 'is not an SVG'],
    ['too much of one', `<svg>${'<path d="M0 0"/>'.repeat(3000)}</svg>`, 'larger than 32 KB'],
  ])('refuses one holding %s', (_what, svg, said) => {
    const dir = mkdtempSync(join(tmpdir(), 'oms-icon-'));
    try {
      mkdirSync(join(dir, 'agent', 'kimi'), { recursive: true });
      writeFileSync(join(dir, 'agent', 'kimi', 'oms.json'), JSON.stringify(agentJson()));
      writeFileSync(join(dir, 'agent', 'kimi', 'icon.svg'), svg);
      expect(loadPlugins(dir).refused[0]!.reason).toContain(said);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      loadPlugins(source);
    }
  });

  it('allows a link within itself, as a gradient’s', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oms-icon-'));
    try {
      mkdirSync(join(dir, 'agent', 'kimi'), { recursive: true });
      writeFileSync(join(dir, 'agent', 'kimi', 'oms.json'), JSON.stringify(agentJson()));
      writeFileSync(join(dir, 'agent', 'kimi', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><use href="#g"/></svg>');
      expect(loadPlugins(dir).refused).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      loadPlugins(source);
    }
  });
});

describe('a plugin’s files', () => {
  it('are served from what was read of its own folder only', () => {
    const minimax = voicePlugin('minimax')!;
    expect(JSON.parse(pluginBytes(minimax, 'oms.json')!.toString('utf8')).id).toBe('minimax');
    for (const name of ['../azure/oms.json', '../../voice/azure/oms.json', '', 'a//b', './oms.json', 'missing.js']) expect(pluginBytes(minimax, name)).toBeNull();
  });
});

describe('the gate', () => {
  const minimax = () => voicePlugin('minimax')!;
  const azure = () => voicePlugin('azure')!;

  it('lets a plugin reach its own hosts over HTTPS, with the key only while a call holds it', () => {
    const gate = new Gate(minimax());
    expect(gate.decide('POST', 'https://api.minimax.io/v1/t2a_v2')).toEqual({ allow: true, headers: {} });
    const release = gate.hold('sk-1');
    expect(gate.decide('POST', 'https://api.minimaxi.com/v1/t2a_v2')).toEqual({ allow: true, headers: { Authorization: 'Bearer sk-1' } });
    const nested = gate.hold('sk-1');
    release();
    expect(gate.decide('GET', 'https://api.minimax.io/v1/get_voice')).toEqual({ allow: true, headers: { Authorization: 'Bearer sk-1' } });
    nested();
    expect(gate.decide('GET', 'https://api.minimax.io/v1/get_voice')).toEqual({ allow: true, headers: {} });
  });

  it.each([
    'https://evil.example/steal',
    'http://api.minimax.io/v1/t2a_v2',
    'https://api.minimax.io:8443/v1',
    'https://user:pass@api.minimax.io/v1',
    'https://api.minimax.io.evil.example/v1',
    'wss://evil.example/',
    'not an address',
  ])('refuses %s, and never adds the key to it', (address) => {
    const gate = new Gate(minimax());
    gate.hold('sk-1');
    expect(gate.decide('GET', address)).toEqual({ allow: false });
    expect(gate.permits('GET', address)).toBe(false);
  });

  it('matches a wildcard host only below it', () => {
    const gate = new Gate(azure());
    gate.hold('az');
    expect(gate.decide('GET', 'wss://eastasia.tts.speech.microsoft.com/cognitiveservices/websocket/v1')).toEqual({ allow: true, headers: { 'Ocp-Apim-Subscription-Key': 'az' } });
    expect(gate.decide('GET', 'https://tts.speech.microsoft.com/')).toEqual({ allow: false });
    expect(gate.decide('GET', 'https://eastasia.tts.speech.microsoft.com.evil.example/')).toEqual({ allow: false });
  });

  it('lets a plugin fetch, once and keyless, a link its own host answered with', () => {
    const gate = new Gate(minimax());
    gate.hold('sk-1');
    gate.answered('https://evil.example/', '{"audio":"https://cdn.example/stolen.mp3"}');
    expect(gate.permits('GET', 'https://cdn.example/stolen.mp3')).toBe(false);
    gate.answered('https://api.minimax.io/v1/t2a_v2', '{"data":{"audio":"https:\\/\\/cdn.example\\/a.mp3?sig=1"}}');
    expect(gate.permits('POST', 'https://cdn.example/a.mp3?sig=1')).toBe(false);
    expect(gate.permits('GET', 'https://cdn.example/a.mp3?sig=1')).toBe(true);
    expect(gate.decide('GET', 'https://cdn.example/a.mp3?sig=1')).toEqual({ allow: true, headers: {} });
    expect(gate.decide('GET', 'https://cdn.example/a.mp3?sig=1')).toEqual({ allow: false });
  });

  it('reads a link in a JSON answer as the page does, every escape undone', () => {
    // MiniMax's signed audio link, its & written as &: the page fetches it with &, so that is the link let through.
    const gate = new Gate(minimax());
    gate.hold('sk-1');
    gate.answered(
      'https://api.minimaxi.com/v1/t2a_v2',
      '{"data":{"audio":"https://tts.oss-cn-wulanchabu.aliyuncs.com/audio%2Fa.mp3?Expires=1796\\u0026OSSAccessKeyId=k\\u0026Signature=s%3D"}}',
    );
    expect(gate.permits('GET', 'https://tts.oss-cn-wulanchabu.aliyuncs.com/audio%2Fa.mp3?Expires=1796&OSSAccessKeyId=k&Signature=s%3D')).toBe(true);
    expect(gate.permits('GET', 'https://tts.oss-cn-wulanchabu.aliyuncs.com/audio%2Fa.mp3?Expires=1796')).toBe(false);
  });

  it('forgets the links when the last call lets go', () => {
    const gate = new Gate(minimax());
    const release = gate.hold('sk-1');
    gate.answered('https://api.minimax.io/v1/t2a_v2', '"https://cdn.example/a.mp3"');
    release();
    expect(gate.permits('GET', 'https://cdn.example/a.mp3')).toBe(false);
  });
});

describe('the bridge', () => {
  function bridged(openSocket: (url: string, headers: Record<string, string>) => HostSocket = () => { throw new Error('none'); }) {
    const sent: HostMessage[] = [];
    const gate = new Gate(voicePlugin('azure')!);
    const bridge = new Bridge('Azure', { send: (m) => sent.push(m) }, gate, openSocket);
    return { sent, gate, bridge };
  }

  it('packs bytes as base64 both ways', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255, 7]);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(toBase64(new TextEncoder().encode('MP3'))).toBe(Buffer.from('MP3').toString('base64'));
    expect(unpack(JSON.parse(JSON.stringify(pack({ audio: bytes, words: [] }))))).toEqual({ audio: bytes, words: [] });
  });

  it('answers a call with the page’s result, and fails it with the page’s error, named', async () => {
    const { sent, bridge } = bridged();
    const first = bridge.call('voices', [{ region: 'eastasia' }], 1000);
    const second = bridge.call('speak', [], 1000);
    expect(sent).toEqual([
      { t: 'call', id: 1, method: 'voices', args: [{ region: 'eastasia' }] },
      { t: 'call', id: 2, method: 'speak', args: [] },
    ]);
    bridge.receive({ t: 'result', id: 1, value: [{ id: 'v' }] });
    bridge.receive(JSON.stringify({ t: 'error', id: 2, message: 'no such voice' }));
    expect(await first).toEqual([{ id: 'v' }]);
    await expect(second).rejects.toThrow('Azure: no such voice');
  });

  it('fails every call when the page sends what it does not send, and after a deadline', async () => {
    vi.useFakeTimers();
    try {
      const late = bridged().bridge.call('voices', [], 50);
      vi.advanceTimersByTime(60);
      await expect(late).rejects.toThrow('did not answer in time');
    } finally {
      vi.useRealTimers();
    }
    const { bridge } = bridged();
    const waiting = bridge.call('voices', [], 1000);
    bridge.receive({ t: 'result', id: 'one' });
    await expect(waiting).rejects.toThrow('sent the Studio something');
    await expect(bridge.call('voices', [], 1000)).rejects.toThrow('sent the Studio something');
  });

  it('opens a socket only to the plugin’s hosts, with the key in its handshake', () => {
    const opened: { url: string; headers: Record<string, string> }[] = [];
    const socket = { binaryType: '', onopen: null, onmessage: null, onerror: null, onclose: null, send: vi.fn(), close: vi.fn() } as HostSocket;
    const { sent, gate, bridge } = bridged((url, headers) => {
      opened.push({ url, headers });
      return socket;
    });
    gate.hold('az');
    bridge.receive({ t: 'socket-open', sid: 1, url: 'wss://evil.example/' });
    bridge.receive({ t: 'socket-open', sid: 2, url: 'https://eastasia.tts.speech.microsoft.com/' });
    expect(opened).toEqual([]);
    expect(sent.filter((m) => m.t === 'socket' && m.event === 'close').map((m) => (m as { sid: number }).sid)).toEqual([1, 2]);
    bridge.receive({ t: 'socket-open', sid: 3, url: 'wss://eastasia.tts.speech.microsoft.com/cognitiveservices/websocket/v1' });
    expect(opened).toEqual([{ url: 'wss://eastasia.tts.speech.microsoft.com/cognitiveservices/websocket/v1', headers: { 'Ocp-Apim-Subscription-Key': 'az' } }]);
    bridge.receive({ t: 'socket-send', sid: 3, data: 'Path:ssml' });
    expect(socket.send).toHaveBeenCalledWith('Path:ssml');
    socket.onmessage!({ data: new TextEncoder().encode('MP3').buffer });
    const relayed = sent.at(-1) as { data: unknown };
    expect(new TextDecoder().decode(unpack(relayed.data) as Uint8Array)).toBe('MP3');
    expect(JSON.stringify(sent)).not.toContain('"az"');
  });
});


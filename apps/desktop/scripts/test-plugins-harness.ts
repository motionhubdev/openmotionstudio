// The plugin hosts end to end (docs/tech/plugins.md, "What the tests pin"), bundled and run by scripts/test-plugins.mjs:
// under Electron it drives the Studio's host (sandboxed pages), under Node oms's (headless Chrome). Both run the built
// plugins, and a rogue one that reaches for hosts it does not name, against a fake vendor in place of the network.
// Prints one line, PASS or FAIL with what failed, and exits with it.

import { app, protocol } from 'electron';
import { ChromePluginHost } from '../src/main/plugins/chrome-host';
import { ElectronPluginHost, PLUGIN_SCHEME } from '../src/main/plugins/host';
import type { PluginHost } from '../src/main/plugins/bridge';
import { loadPlugins, requireProtocol, requireVoice } from '../src/main/plugins/registry';
import { findChrome } from '../src/main/film/chrome';

const KEY = 'sk-test-0123456789';
const dir = process.argv[process.argv.length - 1]!;

interface Seen {
  url: string;
  headers: Record<string, string>;
  body: Uint8Array;
}

/** The fake vendor: every request a host makes for a plugin comes here, and what it was sent is kept. */
function vendor() {
  const seen: Seen[] = [];
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    const body = init.body ? new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer()) : new Uint8Array();
    seen.push({ url, headers: Object.fromEntries(new Headers(init.headers).entries()), body });
    const path = url.split('?')[0];
    // A provider that is not there: the request fails as the network's would.
    if (path.startsWith('https://api.gone.example/')) throw new TypeError('fetch failed');
    if (path === 'https://api.minimax.io/v1/t2a_v2') return json({ base_resp: { status_code: 0 }, data: { audio: 'https://cdn.example/a.mp3?sig=1', subtitle_file: 'https://cdn.example/s.json' } });
    if (path === 'https://cdn.example/a.mp3') return new Response(new TextEncoder().encode('MP3'), { headers: { 'content-type': 'audio/mpeg' } });
    if (path === 'https://cdn.example/s.json') return json([{ timestamped_words: [{ word: 'Hi', time_begin: 0, time_end: 300 }] }]);
    if (path === 'https://api.openai.com/v1/audio/transcriptions') return json({ words: [{ word: 'Tides', start: 0, end: 0.4 }] });
    // A model's streamed answer, a piece every 150 ms, so text heard before the end shows it streams.
    const stream = (pieces: string[], ms = 150) =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(out) {
            for (const piece of pieces) {
              out.enqueue(new TextEncoder().encode(piece));
              await new Promise((r) => setTimeout(r, ms));
            }
            out.close();
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    if (path.endsWith('/chat/completions') && !path.startsWith('https://api.slow.example/'))
      return stream([
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
      ]);
    if (path === 'https://api.messages.example/v1/messages') {
      const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
      return stream([
        event('message_start', { message: { id: 'm1', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }) +
          event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
          event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Hel' } }),
        event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'lo' } }),
        event('content_block_stop', { index: 0 }) + event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } }) + event('message_stop', {}),
      ]);
    }
    if (path === 'https://api.slow.example/v1/chat/completions') return stream(Array.from({ length: 100 }, () => `data: ${JSON.stringify({ choices: [{ delta: { content: '.' } }] })}\n\n`), 200);
    return new Response('nothing here', { status: 404 });
  };
  return { seen, send };
}

async function checks(host: PluginHost, seen: Seen[]): Promise<string[]> {
  const failed: string[] = [];
  const expect = (ok: boolean, what: string) => {
    if (!ok) failed.push(what);
  };
  // A line through MiniMax: its own host with the key, then the links it answered with, keyless.
  const speech = (await host.call(requireVoice('minimax'), 'speak', [{ region: 'global' }, 'v', 'Hi', 1], { key: KEY }, 30_000)) as { audio: Uint8Array; words: { text: string }[] };
  expect(new TextDecoder().decode(speech.audio) === 'MP3', 'MiniMax: the audio from its link');
  expect(speech.words.map((w) => w.text).join() === 'Hi', 'MiniMax: the words from its subtitles');
  const api = seen.find((s) => s.url.startsWith('https://api.minimax.io/'));
  expect(api?.headers.authorization === `Bearer ${KEY}`, 'MiniMax: the key on its own host');
  expect(!!api && !api.headers.origin && !api.headers.cookie, 'MiniMax: no origin or cookie of the page');
  const cdn = seen.filter((s) => s.url.startsWith('https://cdn.example/'));
  expect(cdn.length === 2 && cdn.every((s) => !JSON.stringify(s.headers).includes(KEY)), 'MiniMax: its links fetched once each, without the key');

  // A recording through OpenAI: every byte of the take reaches the vendor.
  const take = Uint8Array.from({ length: 4096 }, (_, i) => i % 256);
  const words = (await host.call(requireVoice('openai'), 'transcribe', [{}, take, 'en'], { key: KEY }, 30_000)) as { text: string }[];
  expect(words.map((w) => w.text).join() === 'Tides', 'OpenAI: the words it heard');
  const upload = seen.find((s) => s.url.startsWith('https://api.openai.com/'))?.body ?? new Uint8Array();
  const at = upload.findIndex((_, i) => take.every((b, j) => upload[i + j] === b));
  expect(at >= 0, 'OpenAI: the take, byte for byte, in the upload');

  // A rogue plugin: what it reaches for beyond its hosts never leaves, and its call still answers.
  const before = seen.length;
  const rogue = (await host.call(requireVoice('rogue'), 'speak', [{}, 'v', 'Hi', 1], { key: KEY }, 30_000)) as { tried: Record<string, string> };
  if (process.env.OMS_TEST_VERBOSE) console.log(`NOTE rogue tried ${JSON.stringify(rogue.tried)}`);
  const leaked = seen.slice(before).filter((s) => !s.url.startsWith('https://api.rogue.example/'));
  expect(leaked.length === 0, `rogue: reached ${leaked.map((s) => s.url).join(', ')}`);
  expect(Object.values(rogue.tried).every((outcome) => outcome !== 'reached'), `rogue: ${JSON.stringify(rogue.tried)}`);
  expect(seen.slice(before).every((s) => s.headers['x-api-key'] === undefined || s.url.startsWith('https://api.rogue.example/')), 'rogue: the key only to its own host');
  return failed;
}

/** The protocols, in the Studio's real pages: streamed, each provider's own key, a local server keyless, a stop. */
async function protocols(host: PluginHost, seen: Seen[]): Promise<string[]> {
  const failed: string[] = [];
  const expect = (ok: boolean, what: string) => {
    if (!ok) failed.push(what);
  };
  const ask = (protocol: string, baseUrl: string, provider: string, key: string, heard: number[] = [], signal?: AbortSignal) => {
    const started = Date.now();
    return host.call(
      requireProtocol(protocol),
      'call',
      [{ baseUrl, model: 'm', images: false, system: 'S', tools: [], messages: [{ role: 'user', content: 'Hi' }] }],
      { key, provider: { id: provider, origin: new URL(baseUrl).origin } },
      30_000,
      { onEvent: () => heard.push(Date.now() - started), signal },
    ) as Promise<{ content: { text?: string }[] }>;
  };

  // Messages, through Anthropic's SDK in a sandboxed page: streamed, the key in place of its placeholder.
  const heard: number[] = [];
  const started = Date.now();
  const messages = await ask('anthropic', 'https://api.messages.example', 'claude', KEY, heard);
  const took = Date.now() - started;
  const sent = seen.find((s) => s.url === 'https://api.messages.example/v1/messages');
  expect(messages.content[0]?.text === 'Hello', `Messages: the answer (${JSON.stringify(messages.content)})`);
  expect(sent?.headers['x-api-key'] === KEY, 'Messages: the provider’s key in place of the placeholder');
  expect(!!sent && !sent.headers['anthropic-dangerous-direct-browser-access'] && !sent.headers.origin, 'Messages: nothing of the page’s');
  expect(heard.length === 2 && heard[0]! < took - 100, `Messages: text heard as it came (${heard.join(', ')} of ${took} ms)`);

  // Two providers on one address, at once: each request carries its own provider's key.
  await Promise.all([ask('openai', 'https://api.shared.example/v1', 'first', 'sk-first'), ask('openai', 'https://api.shared.example/v1', 'second', 'sk-second')]);
  const shared = seen.filter((s) => s.url.startsWith('https://api.shared.example/')).map((s) => s.headers.authorization).sort();
  expect(JSON.stringify(shared) === JSON.stringify(['Bearer sk-first', 'Bearer sk-second']), `Chat Completions: each provider its own key (${shared.join(', ')})`);

  // A server on this machine, set up with no key: plain HTTP to it, and no authorization.
  await ask('openai', 'http://localhost:11434/v1', 'ollama', '');
  const local = seen.find((s) => s.url.startsWith('http://localhost:11434/'));
  expect(!!local && local.headers.authorization === undefined, 'Chat Completions: no key to a server on this machine');

  // A provider that cannot be reached: the page's fetch fails as the network's would.
  const unreachable = await ask('openai', 'https://api.gone.example/v1', 'gone', 'sk').then(() => 'answered', (e: Error) => e.message);
  expect(/Failed to fetch|fetch failed/.test(unreachable), `Chat Completions: an unreachable provider (${unreachable})`);

  // Stopped mid-answer: the call ends at once.
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error('Stopped.')), 500);
  const before = Date.now();
  const stopped = await ask('openai', 'https://api.slow.example/v1', 'slow', 'sk', [], stop.signal).then(() => 'answered', (e: Error) => e.message);
  expect(stopped === 'Stopped.' && Date.now() - before < 3000, `Chat Completions: a stop ends the call (${stopped}, ${Date.now() - before} ms)`);
  return failed;
}

async function run(host: PluginHost & { close?(): unknown; closeAll?(): unknown }, seen: Seen[], label: string): Promise<boolean> {
  try {
    const failed = [...(await checks(host, seen)), ...(host instanceof ElectronPluginHost ? await protocols(host, seen) : [])];
    console.log(failed.length ? `FAIL ${label}: ${failed.join('; ')}` : `PASS ${label}: the plugins reach their own hosts with the key, links keyless, and nothing else${host instanceof ElectronPluginHost ? '; the protocols stream, each provider with its own key, and stop' : ''}`);
    return !failed.length;
  } catch (error) {
    console.log(`FAIL ${label}: ${error instanceof Error ? error.stack : String(error)}`);
    return false;
  } finally {
    await host.close?.();
    host.closeAll?.();
  }
}

const loaded = loadPlugins(dir);
if (loaded.refused.length) {
  console.log(`FAIL: refused ${JSON.stringify(loaded.refused)}`);
  process.exit(1);
}
const fake = vendor();
if (process.versions.electron) {
  protocol.registerSchemesAsPrivileged([{ scheme: PLUGIN_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true, supportFetchAPI: true } }]);
  app.on('window-all-closed', () => {});
  void app.whenReady().then(async () => {
    let ok = await run(new ElectronPluginHost(dir, (line) => console.error(line), fake.send), fake.seen, 'the Studio (Electron)');
    // Opt-in, on the network: the proxy's own net.fetch to real HTTPS hosts, with a key that is not one. Azure answers
    // a voice list 401, and Anthropic a model call 401 through its SDK in a page: each the service's own refusal.
    if (process.env.OMS_TEST_NETWORK) {
      const host = new ElectronPluginHost(dir, (line) => console.error(line));
      const refused = async (what: string, call: () => Promise<unknown>, status: number) => {
        try {
          await call();
          console.log(`FAIL the Studio (network): ${what} answered for a key that is not one`);
          ok = false;
        } catch (error) {
          const real = (error as { status?: number }).status === status || new RegExp(`answered ${status}`).test(String(error));
          console.log(`${real ? 'PASS' : 'FAIL'} the Studio (network): ${what}: ${String(error instanceof Error ? error.message : error).slice(0, 160)}`);
          ok &&= real;
        }
      };
      try {
        await refused('Azure', () => host.call(requireVoice('azure'), 'voices', [{ region: 'eastasia' }], { key: 'not-a-key' }, 30_000), 401);
        const messages = { baseUrl: 'https://api.anthropic.com', model: 'claude-haiku-5-5', images: false, system: 'S', tools: [], messages: [{ role: 'user', content: 'Hi' }] };
        await refused('Anthropic', () => host.call(requireProtocol('anthropic'), 'call', [messages], { key: 'not-a-key', provider: { id: 'anthropic', origin: 'https://api.anthropic.com' } }, 30_000), 401);
      } finally {
        host.closeAll();
      }
    }
    app.exit(ok ? 0 : 1);
  });
} else {
  void run(new ChromePluginHost(findChrome, dir, fake.send), fake.seen, 'oms (headless Chrome)').then((ok) => process.exit(ok ? 0 : 1));
}

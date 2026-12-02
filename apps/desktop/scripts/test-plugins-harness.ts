// The plugin hosts end to end (docs/tech/plugins.md, "What the tests pin"), bundled and run by scripts/test-plugins.mjs:
// under Electron it drives the Studio's host (sandboxed pages), under Node oms's (headless Chrome). Both run the built
// plugins, and a rogue one that reaches for hosts it does not name, against a fake vendor in place of the network.
// Prints one line, PASS or FAIL with what failed, and exits with it.

import { app, protocol } from 'electron';
import { ChromePluginHost } from '../src/main/plugins/chrome-host';
import { ElectronPluginHost, PLUGIN_SCHEME } from '../src/main/plugins/host';
import type { PluginHost } from '../src/main/plugins/bridge';
import { loadPlugins, requireVoice } from '../src/main/plugins/registry';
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
    if (path === 'https://api.minimax.io/v1/t2a_v2') return json({ base_resp: { status_code: 0 }, data: { audio: 'https://cdn.example/a.mp3?sig=1', subtitle_file: 'https://cdn.example/s.json' } });
    if (path === 'https://cdn.example/a.mp3') return new Response(new TextEncoder().encode('MP3'), { headers: { 'content-type': 'audio/mpeg' } });
    if (path === 'https://cdn.example/s.json') return json([{ timestamped_words: [{ word: 'Hi', time_begin: 0, time_end: 300 }] }]);
    if (path === 'https://api.openai.com/v1/audio/transcriptions') return json({ words: [{ word: 'Tides', start: 0, end: 0.4 }] });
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
  const speech = (await host.call(requireVoice('minimax'), 'speak', [{ region: 'global' }, 'v', 'Hi', 1], KEY, 30_000)) as { audio: Uint8Array; words: { text: string }[] };
  expect(new TextDecoder().decode(speech.audio) === 'MP3', 'MiniMax: the audio from its link');
  expect(speech.words.map((w) => w.text).join() === 'Hi', 'MiniMax: the words from its subtitles');
  const api = seen.find((s) => s.url.startsWith('https://api.minimax.io/'));
  expect(api?.headers.authorization === `Bearer ${KEY}`, 'MiniMax: the key on its own host');
  expect(!!api && !api.headers.origin && !api.headers.cookie, 'MiniMax: no origin or cookie of the page');
  const cdn = seen.filter((s) => s.url.startsWith('https://cdn.example/'));
  expect(cdn.length === 2 && cdn.every((s) => !JSON.stringify(s.headers).includes(KEY)), 'MiniMax: its links fetched once each, without the key');

  // A recording through OpenAI: every byte of the take reaches the vendor.
  const take = Uint8Array.from({ length: 4096 }, (_, i) => i % 256);
  const words = (await host.call(requireVoice('openai'), 'transcribe', [{}, take, 'en'], KEY, 30_000)) as { text: string }[];
  expect(words.map((w) => w.text).join() === 'Tides', 'OpenAI: the words it heard');
  const upload = seen.find((s) => s.url.startsWith('https://api.openai.com/'))?.body ?? new Uint8Array();
  const at = upload.findIndex((_, i) => take.every((b, j) => upload[i + j] === b));
  expect(at >= 0, 'OpenAI: the take, byte for byte, in the upload');

  // A rogue plugin: what it reaches for beyond its hosts never leaves, and its call still answers.
  const before = seen.length;
  const rogue = (await host.call(requireVoice('rogue'), 'speak', [{}, 'v', 'Hi', 1], KEY, 30_000)) as { tried: Record<string, string> };
  if (process.env.OMS_TEST_VERBOSE) console.log(`NOTE rogue tried ${JSON.stringify(rogue.tried)}`);
  const leaked = seen.slice(before).filter((s) => !s.url.startsWith('https://api.rogue.example/'));
  expect(leaked.length === 0, `rogue: reached ${leaked.map((s) => s.url).join(', ')}`);
  expect(Object.values(rogue.tried).every((outcome) => outcome !== 'reached'), `rogue: ${JSON.stringify(rogue.tried)}`);
  expect(seen.slice(before).every((s) => s.headers['x-api-key'] === undefined || s.url.startsWith('https://api.rogue.example/')), 'rogue: the key only to its own host');
  return failed;
}

async function run(host: PluginHost & { close?(): unknown; closeAll?(): unknown }, seen: Seen[], label: string): Promise<boolean> {
  try {
    const failed = await checks(host, seen);
    console.log(failed.length ? `FAIL ${label}: ${failed.join('; ')}` : `PASS ${label}: the plugins reach their own hosts with the key, links keyless, and nothing else`);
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
    // Opt-in, on the network: the proxy's own net.fetch to a real HTTPS host, with a key that is not one. Azure answers
    // 401 through it, which the plugin reports as Azure's.
    if (process.env.OMS_TEST_NETWORK) {
      const host = new ElectronPluginHost(dir, (line) => console.error(line));
      try {
        await host.call(requireVoice('azure'), 'voices', [{ region: 'eastasia' }], 'not-a-key', 30_000);
        console.log('FAIL the Studio (network): Azure listed voices for a key that is not one');
        ok = false;
      } catch (error) {
        const said = String(error instanceof Error ? error.message : error);
        const real = /Azure answered 401/.test(said);
        console.log(`${real ? 'PASS' : 'FAIL'} the Studio (network): ${said.slice(0, 200)}`);
        ok &&= real;
      } finally {
        host.closeAll();
      }
    }
    app.exit(ok ? 0 : 1);
  });
} else {
  void run(new ChromePluginHost(findChrome, dir, fake.send), fake.seen, 'oms (headless Chrome)').then((ok) => process.exit(ok ? 0 : 1));
}

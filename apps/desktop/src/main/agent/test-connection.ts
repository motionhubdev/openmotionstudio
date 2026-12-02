// A connection test: one call to a provider as the person set it up, asking the model to call
// a tool, which is what the agent needs of it. It says whether the server answered, how fast,
// and whether the model called the tool; a failure is the provider's reason, never its key.
// For a model nothing else vouches for (one added by its address, or on this machine), it also
// shows the model a picture of one colour and asks which (ADR 0031): the agent sees its stills
// and the person's marks as pictures, and runs on no model that cannot.

import { deflateSync } from 'node:zlib';
import type { ProviderTest } from '../../shared/api';
import type { Provider } from '../providers';
import { caller, failure } from './model';

/** How long a test waits before it calls the provider unreachable. */
const TEST_MS = 45_000;

const PING = { name: 'ping', description: 'Answers a connection test.', input_schema: { type: 'object' as const, properties: {} } };

export async function testProvider(provider: Provider, picture = false): Promise<ProviderTest> {
  const started = Date.now();
  try {
    const call = caller(provider, 'You are checking a connection. Call the ping tool once, and say nothing else.', [PING]);
    const reply = await call([{ role: 'user', content: 'Call the ping tool.' }], () => {}, AbortSignal.timeout(TEST_MS));
    const calledTool = reply.content.some((block) => block.type === 'tool_use');
    const ms = Date.now() - started;
    return picture ? { ok: true, ms, calledTool, sawPicture: await seesPicture(provider) } : { ok: true, ms, calledTool };
  } catch (error) {
    return { ok: false, error: failure(error, provider.name) };
  }
}

/** The colours a picture test may show, each with the words that name it in English and Chinese. */
const COLOURS: { rgb: [number, number, number]; words: string[] }[] = [
  { rgb: [220, 30, 30], words: ['red', '红'] },
  { rgb: [30, 160, 60], words: ['green', '绿'] },
  { rgb: [30, 70, 220], words: ['blue', '蓝'] },
];

/** Whether the model names the colour of a picture filled with one, chosen at random so no answer is a safe guess. */
export async function seesPicture(provider: Provider, pick = Math.floor(Math.random() * COLOURS.length)): Promise<boolean> {
  const colour = COLOURS[pick % COLOURS.length]!;
  const call = caller(provider, 'You look at pictures and answer in one word.', [PING]);
  const reply = await call(
    [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: solidPng(colour.rgb).toString('base64') } },
          { type: 'text', text: 'What colour fills this picture? Answer with the colour alone, in one word.' },
        ],
      },
    ],
    () => {},
    AbortSignal.timeout(TEST_MS),
  );
  const said = reply.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join(' ').toLowerCase();
  return colour.words.some((word) => said.includes(word)) && !COLOURS.some((other) => other !== colour && other.words.some((word) => said.includes(word)));
}

/** A PNG of `size`×`size` pixels, all one colour. */
export function solidPng([r, g, b]: [number, number, number], size = 64): Buffer {
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits a channel, RGB, no interlace
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function crc32(bytes: Buffer): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

/**
 * The models a service lists itself, for one added by its address or on this machine: `/models` with its key, the
 * Chat Completions way (and Ollama's and LM Studio's), or Anthropic's `/v1/models`. Empty when it lists none.
 */
export async function serviceModels(provider: Provider): Promise<string[]> {
  const anthropic = provider.protocol === 'anthropic';
  const url = `${provider.baseUrl}${anthropic ? '/v1/models' : '/models'}`;
  const headers: Record<string, string> = anthropic
    ? { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01' }
    : provider.key
      ? { authorization: `Bearer ${provider.key}` }
      : {};
  let response: Response;
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error(`${provider.name} could not be reached.`);
  }
  if (response.status === 401) throw new Error(`${provider.name} refused the key. Check it in Settings.`);
  if (!response.ok) return [];
  const body = (await response.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
  return (body?.data ?? []).flatMap((m) => (typeof m.id === 'string' ? [m.id] : [])).sort();
}

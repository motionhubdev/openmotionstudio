// Azure's Speech service (ADR 0012): a line spoken over its WebSocket with each word's boundary, and its voices listed.
// The key is never here: the host adds it to every request to *.tts.speech.microsoft.com (docs/tech/plugins.md).

import type { PluginIo, PluginSetup, PluginSpeech, SpeechPart, VoicePlugin, Word } from '../../sdk/plugin';
import { answer, marked, round } from '../../sdk/words';

/** How long one line may take to be spoken before the call gives up. */
const LINE_MS = 90_000;

/** The text as SSML takes it. */
const escape = (text: string) => text.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

/** A rate as SSML's prosody gives it: 1.25 is "+25%". */
const rate = (speed: number) => `${speed >= 1 ? '+' : ''}${Math.round((speed - 1) * 100)}%`;

/** Azure's message: its headers, a blank line, its body. */
const message = (path: string, type: string, body: string, request: string) =>
  `Path:${path}\r\nX-RequestId:${request}\r\nX-Timestamp:${new Date().toISOString()}\r\nContent-Type:${type}\r\n\r\n${body}`;

const uuid = () => crypto.randomUUID().replace(/-/g, '');

/** An Azure binary frame: two bytes giving its headers' length, its headers, then its audio. */
export function azureAudio(frame: ArrayBuffer): { path: string; audio: Uint8Array } {
  const bytes = new Uint8Array(frame);
  const length = new DataView(frame).getUint16(0);
  const headers = new TextDecoder().decode(bytes.subarray(2, 2 + length));
  return { path: /Path:\s*([\w.]+)/i.exec(headers)?.[1] ?? '', audio: bytes.subarray(2 + length) };
}

/** An Azure text frame's path and body. */
export function azureText(frame: string): { path: string; body: string } {
  const at = frame.indexOf('\r\n\r\n');
  const headers = at < 0 ? frame : frame.slice(0, at);
  return { path: /Path:\s*([\w.]+)/i.exec(headers)?.[1] ?? '', body: at < 0 ? '' : frame.slice(at + 4) };
}

/** The words in an Azure `audio.metadata` body: each WordBoundary, its offset and length in 100-ns ticks. */
export function azureWords(body: string): Word[] {
  const metadata = (JSON.parse(body) as { Metadata?: { Type?: string; Data?: { Offset?: number; Duration?: number; text?: { Text?: string } } }[] }).Metadata ?? [];
  return metadata
    .filter((m) => m.Type === 'WordBoundary' && m.Data?.text?.Text)
    .map((m) => ({ text: m.Data!.text!.Text!, start: round((m.Data!.Offset ?? 0) / 1e7), end: round(((m.Data!.Offset ?? 0) + (m.Data!.Duration ?? 0)) / 1e7) }));
}

function region(setup: PluginSetup): string {
  const value = setup.region?.trim();
  if (!value || !/^[a-z0-9]+$/.test(value)) throw new Error('Azure needs its region, as eastasia or eastus: Models has it beside the key.');
  return value;
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/**
 * A line's parts as SSML: its words escaped, each pause a <break> of at most 5 seconds (the most Azure is sure to keep),
 * a longer pause several.
 */
export const azureSsml = (parts: SpeechPart[]): string =>
  marked(
    parts,
    (s) => {
      const breaks: string[] = [];
      for (let left = Math.round(s * 1000); left > 0; left -= 5000) breaks.push(`<break time="${Math.min(5000, left)}ms"/>`);
      return breaks.join(' ');
    },
    escape,
  );

export function speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech> {
  return synthesize(setup, voice, escape(text), speed, io);
}

export function speakParts(setup: PluginSetup, voice: string, parts: SpeechPart[], speed: number, io: PluginIo): Promise<PluginSpeech> {
  return synthesize(setup, voice, azureSsml(parts), speed, io);
}

/** Speaks `ssml`, the inside of a <prosody>, already escaped. */
function synthesize(setup: PluginSetup, voice: string, ssml: string, speed: number, io: PluginIo): Promise<PluginSpeech> {
  const host = region(setup);
  const lang = /^([a-z]{2,3}-[A-Z]{2})-/.exec(voice)?.[1] ?? 'en-US';
  const request = uuid();
  return new Promise<PluginSpeech>((done, fail) => {
    const socket = io.socket(`wss://${host}.tts.speech.microsoft.com/cognitiveservices/websocket/v1?X-ConnectionId=${uuid()}`);
    socket.binaryType = 'arraybuffer';
    const audio: Uint8Array[] = [];
    const words: Word[] = [];
    let ended = false;
    const timer = setTimeout(() => finish(new Error('Azure did not finish speaking the line in time.')), LINE_MS);
    const finish = (error?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.close();
      if (error) fail(error);
      else if (!audio.length) fail(new Error('Azure answered with no speech: check the voice’s name.'));
      else done({ audio: concat(audio), words });
    };
    socket.onopen = () => {
      socket.send(message('speech.config', 'application/json', JSON.stringify({ context: { system: { name: 'SpeechSDK', version: '1.0.0', build: 'JavaScript', lang: 'JavaScript' } } }), request));
      socket.send(
        message(
          'synthesis.context',
          'application/json',
          JSON.stringify({
            synthesis: {
              audio: {
                metadataOptions: { bookmarkEnabled: false, punctuationBoundaryEnabled: false, sentenceBoundaryEnabled: false, wordBoundaryEnabled: true },
                outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
              },
              language: { autoDetection: false },
            },
          }),
          request,
        ),
      );
      socket.send(
        message(
          'ssml',
          'application/ssml+xml',
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang}'><voice name='${escape(voice)}'><prosody rate='${rate(speed)}'>${ssml}</prosody></voice></speak>`,
          request,
        ),
      );
    };
    socket.onmessage = ({ data }) => {
      if (typeof data === 'string') {
        const { path, body } = azureText(data);
        if (path === 'audio.metadata') words.push(...azureWords(body));
        else if (path === 'turn.end') finish();
      } else {
        const frame = azureAudio(data);
        if (frame.path === 'audio' && frame.audio.length) audio.push(frame.audio);
      }
    };
    socket.onerror = () => finish(new Error('Azure refused the connection: check the key, and that the region is the resource’s own.'));
    socket.onclose = ({ code, reason }) => finish(new Error(`Azure closed the connection before the line was spoken (${code}${reason ? `: ${reason}` : ''}).`));
  });
}

export async function voices(setup: PluginSetup, io: PluginIo): Promise<{ id: string; name: string; language?: string }[]> {
  const list = await answer<{ ShortName: string; LocalName?: string; DisplayName?: string; Locale?: string; Gender?: string }[]>(
    await io.fetch(`https://${region(setup)}.tts.speech.microsoft.com/cognitiveservices/voices/list`),
    'Azure',
  );
  return list.map((v) => ({ id: v.ShortName, name: `${v.LocalName ?? v.DisplayName ?? v.ShortName}${v.Gender ? ` · ${v.Gender}` : ''}`, language: v.Locale }));
}

export default { speak, speakParts, voices } satisfies VoicePlugin;

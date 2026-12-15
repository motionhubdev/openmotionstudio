// The four voice plugins' code, against recorded answers, as their page runs it: through the io the host gives, with
// no key anywhere in what they send (the host adds it, docs/tech/plugins.md).

import { describe, expect, it, vi } from 'vitest';
import type { PluginIo, SocketLike } from '../../../../../../plugins/sdk/plugin';
import { groupWords } from '../../../../../../plugins/sdk/words';
import azure, { azureAudio, azureSsml, azureWords } from '../../../../../../plugins/voice/azure/index';
import elevenlabs, { elevenLabsText, elevenLabsWords } from '../../../../../../plugins/voice/elevenlabs/index';
import minimax, { miniMaxMisread, miniMaxText, miniMaxWords } from '../../../../../../plugins/voice/minimax/index';
import openai, { openAiWords } from '../../../../../../plugins/voice/openai/index';

/** A fetch that answers each call in turn, and keeps what it was asked. */
function answers(...replies: (object | ArrayBuffer | string | Response)[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const reply = replies.shift();
    if (reply instanceof Response) return reply;
    if (reply instanceof ArrayBuffer) return new Response(reply);
    return new Response(typeof reply === 'string' ? reply : JSON.stringify(reply), { headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof globalThis.fetch;
  const io: PluginIo = { fetch, socket: () => { throw new Error('No socket here.'); } };
  return { io, calls };
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const text = (data: Uint8Array) => new TextDecoder().decode(data);
/** Whatever a plugin sent that could carry a key: it never sends one. */
const noKey = (calls: { init?: RequestInit }[]) => {
  for (const call of calls) {
    const headers = new Headers(call.init?.headers);
    expect([headers.get('authorization'), headers.get('xi-api-key'), headers.get('ocp-apim-subscription-key')]).toEqual([null, null, null]);
  }
};

describe('the words of a provider’s answer', () => {
  it('groups characters at the blanks, and keeps each character of text written without spaces', () => {
    const at = (t: string, i: number) => ({ text: t, start: i / 10, end: (i + 1) / 10 });
    expect(groupWords([at('H', 0), at('i', 1), at(' ', 2), at('y', 3), at('o', 4), at('u', 5)])).toEqual([
      { text: 'Hi', start: 0, end: 0.2 },
      { text: 'you', start: 0.3, end: 0.6 },
    ]);
    expect(groupWords([at('热', 0), at('量', 1), at('，', 2)]).map((w) => w.text)).toEqual(['热', '量', '，']);
  });

  it('reads Azure’s word boundaries, in 100-ns ticks, and its binary frames’ audio', () => {
    expect(
      azureWords(
        JSON.stringify({
          Metadata: [
            { Type: 'WordBoundary', Data: { Offset: 1_000_000, Duration: 3_000_000, text: { Text: 'Heat' } } },
            { Type: 'SentenceBoundary', Data: { Offset: 0, Duration: 0, text: { Text: 'Heat moves.' } } },
            { Type: 'WordBoundary', Data: { Offset: 5_000_000, Duration: 4_000_000, text: { Text: 'moves' } } },
          ],
        }),
      ),
    ).toEqual([
      { text: 'Heat', start: 0.1, end: 0.4 },
      { text: 'moves', start: 0.5, end: 0.9 },
    ]);
    const headers = Buffer.from('X-RequestId:1\r\nPath:audio\r\n');
    const frame = Buffer.concat([Buffer.from([0, headers.length]), headers, Buffer.from('MP3')]);
    const read = azureAudio(frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.length) as ArrayBuffer);
    expect([read.path, text(read.audio)]).toEqual(['audio', 'MP3']);
  });

  it('reads MiniMax’s subtitles and OpenAI’s transcription into the same words', () => {
    expect(
      miniMaxWords([
        { timestamped_words: [{ word: 'Heat', time_begin: 0, time_end: 300 }, { word: ' ', time_begin: 300, time_end: 350 }, { word: 'mo', time_begin: 350, time_end: 500 }, { word: 'ves', time_begin: 500, time_end: 700 }] },
      ]),
    ).toEqual([
      { text: 'Heat', start: 0, end: 0.3 },
      { text: 'moves', start: 0.35, end: 0.7 },
    ]);
    expect(openAiWords({ words: [{ word: ' Heat', start: 0.04, end: 0.38 }, { word: '', start: 0.4, end: 0.4 }] })).toEqual([{ text: 'Heat', start: 0.04, end: 0.38 }]);
  });
});

describe('MiniMax’s pieces of one written word', () => {
  // As MiniMax gives them: a written word again for each piece it says it as.
  const sun = [{ timestamped_words: [
    { word: 'the', word_begin: 0, word_end: 3, pronounce_word: 'the', time_begin: 0, time_end: 200 },
    { word: ' ', word_begin: 3, word_end: 4, pronounce_word: ' ', time_begin: 200, time_end: 240 },
    { word: 'Sun.', word_begin: 4, word_end: 8, pronounce_word: 'Sun', time_begin: 240, time_end: 400 },
    { word: 'Sun.', word_begin: 4, word_end: 8, pronounce_word: 'day', time_begin: 400, time_end: 700 },
    { word: ' ', word_begin: 8, word_end: 9, pronounce_word: ' ', time_begin: 700, time_end: 740 },
    { word: '29.5', word_begin: 9, word_end: 13, pronounce_word: 'twenty', time_begin: 740, time_end: 900 },
    { word: '29.5', word_begin: 9, word_end: 13, pronounce_word: ' nine', time_begin: 900, time_end: 1100 },
  ] }];

  it('are one word, from the first piece’s start to the last’s end', () => {
    expect(miniMaxWords(sun)).toEqual([
      { text: 'the', start: 0, end: 0.2 },
      { text: 'Sun.', start: 0.24, end: 0.7 },
      { text: '29.5', start: 0.74, end: 1.1 },
    ]);
  });

  it('say which words were read as other words, and not figures, which are always read out', () => {
    expect(miniMaxMisread(sun)).toEqual([{ written: 'Sun.', said: 'Sunday' }]);
  });
});

describe('speaking a line', () => {
  it('through ElevenLabs: the voice and a speed within its range, and its characters as words', async () => {
    const { io, calls } = answers({
      audio_base64: Buffer.from('MP3').toString('base64'),
      alignment: { characters: ['H', 'i'], character_start_times_seconds: [0, 0.1], character_end_times_seconds: [0.1, 0.25] },
    });
    const speech = await elevenlabs.speak({}, 'voice-1', 'Hi', 2, io);
    expect([text(speech.audio), speech.words]).toEqual(['MP3', [{ text: 'Hi', start: 0, end: 0.25 }]]);
    expect(calls[0]!.url).toContain('/v1/text-to-speech/voice-1/with-timestamps');
    expect(JSON.parse(String(calls[0]!.init!.body)).voice_settings.speed).toBe(1.2);
    noKey(calls);
  });

  it('through MiniMax: its group id, its site, the audio and subtitles fetched from its links', async () => {
    const { io, calls } = answers(
      { base_resp: { status_code: 0 }, data: { audio: 'https://cdn.example/a.mp3', subtitle_file: 'https://cdn.example/s.json' } },
      bytes('MP3'),
      [{ timestamped_words: [{ word: '你', time_begin: 0, time_end: 200 }, { word: '好', time_begin: 200, time_end: 400 }] }],
    );
    const speech = await minimax.speak({ groupId: 'g1', region: 'china' }, 'female-shaonv', '你好', 1, io);
    expect(calls.map((c) => c.url)).toEqual(['https://api.minimaxi.com/v1/t2a_v2?GroupId=g1', 'https://cdn.example/a.mp3', 'https://cdn.example/s.json']);
    expect(text(speech.audio)).toBe('MP3');
    expect(speech.words.map((w) => w.text)).toEqual(['你', '好']);
    noKey(calls);
    const refused = answers({ base_resp: { status_code: 1004, status_msg: 'invalid api key' } });
    await expect(minimax.speak({ groupId: 'g' }, 'v', 'x', 1, refused.io)).rejects.toThrow('invalid api key');
  });

  it.each(['global', 'china'])('through MiniMax without a group id on its %s site', async (region) => {
    const { io, calls } = answers({ base_resp: { status_code: 0 }, data: { audio: 'https://cdn.example/a.mp3' } }, bytes('MP3'));
    const speech = await minimax.speak({ region }, 'v', 'Hi', 1, io);
    expect(calls[0]!.url).toBe(`https://${region === 'china' ? 'api.minimaxi.com' : 'api.minimax.io'}/v1/t2a_v2`);
    expect(text(speech.audio)).toBe('MP3');
  });

  it('through OpenAI: its speech, then one transcription of it for the words', async () => {
    const { io, calls } = answers(bytes('MP3'), { words: [{ word: 'Heat', start: 0, end: 0.4 }] });
    const speech = await openai.speak({}, 'nova', 'Heat', 1, io);
    expect(speech.words).toEqual([{ text: 'Heat', start: 0, end: 0.4 }]);
    expect(calls.map((c) => c.url)).toEqual(['https://api.openai.com/v1/audio/speech', 'https://api.openai.com/v1/audio/transcriptions']);
    const form = calls[1]!.init!.body as FormData;
    expect([form.get('timestamp_granularities[]'), form.get('response_format')]).toEqual(['word', 'verbose_json']);
    noKey(calls);
  });

  it('through Azure: a socket the host opens, the SSML in the voice’s language, until the turn ends', async () => {
    const sent: string[] = [];
    const opened: string[] = [];
    const socket = (url: string): SocketLike => {
      opened.push(url);
      const s: SocketLike = {
        binaryType: '',
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send(data: string) {
          sent.push(data);
          if (!data.includes('Path:ssml')) return;
          const headers = Buffer.from('Path:audio\r\n');
          const frame = Buffer.concat([Buffer.from([0, headers.length]), headers, Buffer.from('MP3')]);
          setTimeout(() => {
            s.onmessage?.({ data: 'Path:turn.start\r\n\r\n{}' });
            s.onmessage?.({ data: frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.length) as ArrayBuffer });
            s.onmessage?.({ data: `Path:audio.metadata\r\n\r\n${JSON.stringify({ Metadata: [{ Type: 'WordBoundary', Data: { Offset: 0, Duration: 2_000_000, text: { Text: '热' } } }] })}` });
            s.onmessage?.({ data: 'Path:turn.end\r\n\r\n' });
          });
        },
        close() {},
      };
      setTimeout(() => s.onopen?.());
      return s;
    };
    const speech = await azure.speak({ region: 'eastasia' }, 'zh-CN-XiaoxiaoNeural', '热 & 冷', 1.25, { fetch: globalThis.fetch, socket });
    expect([text(speech.audio), speech.words]).toEqual(['MP3', [{ text: '热', start: 0, end: 0.2 }]]);
    expect(opened[0]).toMatch(/^wss:\/\/eastasia\.tts\.speech\.microsoft\.com\/cognitiveservices\/websocket\/v1\?X-ConnectionId=/);
    const ssml = sent.find((m) => m.includes('Path:ssml'))!;
    expect(ssml).toContain("xml:lang='zh-CN'");
    expect(ssml).toContain("<voice name='zh-CN-XiaoxiaoNeural'><prosody rate='+25%'>热 &amp; 冷</prosody>");
    expect(sent.find((m) => m.includes('Path:synthesis.context'))).toContain('"wordBoundaryEnabled":true');
    expect(() => azure.speak({ region: 'East Asia' }, 'v', 'x', 1, { fetch: globalThis.fetch, socket })).toThrow('region');
  });
});

describe('the voices a provider offers', () => {
  it('as Models lists them', async () => {
    const { io, calls } = answers([{ ShortName: 'zh-CN-XiaoxiaoNeural', LocalName: '晓晓', Locale: 'zh-CN', Gender: 'Female' }]);
    expect(await azure.voices({ region: 'eastasia' }, io)).toEqual([{ id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 · Female', language: 'zh-CN' }]);
    noKey(calls);
    expect((await openai.voices({}, answers().io)).map((v) => v.id)).toContain('nova');
  });
});

describe('transcribing a recording', () => {
  it("asks each provider for each word's time and reads its answer into one shape", async () => {
    const mini = answers({ segments: [{ text: '潮', start: 0.1, end: 0.3 }, { text: ' ', start: 0.3, end: 0.3 }], base_resp: { status_code: 0 } });
    expect(await minimax.transcribe({ region: 'china' }, new TextEncoder().encode('flac'), 'zh', mini.io)).toEqual([{ text: '潮', start: 0.1, end: 0.3 }]);
    expect(mini.calls[0]!.url).toBe('https://api.minimaxi.com/v1/speech_to_text?language=zh');
    const form = mini.calls[0]!.init!.body as FormData;
    expect([form.get('model'), form.get('timestamp_level')]).toEqual(['asr-1.0', 'word']);

    const open = answers({ words: [{ word: ' Tides', start: 0, end: 0.4 }] });
    expect(await openai.transcribe({}, new TextEncoder().encode('flac'), 'en', open.io)).toEqual([{ text: 'Tides', start: 0, end: 0.4 }]);
    expect((open.calls[0]!.init!.body as FormData).getAll('timestamp_granularities[]')).toEqual(['word']);

    const eleven = answers({ words: [{ text: 'Tides', start: 0, end: 0.4, type: 'word' }, { text: ' ', start: 0.4, end: 0.5, type: 'spacing' }] });
    expect(await elevenlabs.transcribe({}, new TextEncoder().encode('flac'), 'en', eleven.io)).toEqual([{ text: 'Tides', start: 0, end: 0.4 }]);
    noKey([...mini.calls, ...open.calls, ...eleven.calls]);
  });
});

describe('a line\'s pauses, each in its provider\'s own markup', () => {
  const parts = [{ text: 'Thursday:' }, { pause: 0.3 }, { text: 'Q & A <now>' }, { pause: 4.5 }, { text: 'done' }];

  it('MiniMax writes <#seconds#>, from 0.01 to 99.99', () => {
    expect(miniMaxText(parts)).toBe('Thursday: <#0.3#> Q & A <now> <#4.5#> done');
    expect(miniMaxText([{ text: 'a' }, { pause: 0.004 }, { text: 'b' }])).toBe('a <#0.01#> b');
  });

  it('Azure writes SSML breaks of at most 5 seconds, its words escaped', () => {
    expect(azureSsml(parts)).toBe('Thursday: <break time="300ms"/> Q &amp; A &lt;now&gt; <break time="4500ms"/> done');
    expect(azureSsml([{ text: 'a' }, { pause: 8 }, { text: 'b' }])).toBe('a <break time="5000ms"/> <break time="3000ms"/> b');
  });

  it('ElevenLabs writes breaks of at most 3 seconds, several for a longer pause, and its v3 pause tags', () => {
    expect(elevenLabsText(parts, 'eleven_multilingual_v2')).toBe('Thursday: <break time="0.3s" /> Q & A <now> <break time="3s" /> <break time="1.5s" /> done');
    expect(elevenLabsText(parts, 'eleven_v3')).toBe('Thursday: [short pause] Q & A <now> [long pause] done');
  });

  it('the pauses ElevenLabs was asked for are no words, and a line\'s own < and > are kept', () => {
    const timed = (text: string) => ({ characters: [...text], character_start_times_seconds: [...text].map((_, i) => i / 10), character_end_times_seconds: [...text].map((_, i) => (i + 1) / 10) });
    const words = (text: string, pauses: boolean) => elevenLabsWords(timed(text), pauses).map((w) => w.text);
    expect(words('One [short pause] two [long pause] three [pause] four', true)).toEqual(['One', 'two', 'three', 'four']);
    expect(words('One <break time="3s" /> <break time="1.5s" /> two', true)).toEqual(['One', 'two']);
    expect(words('a > b <now>', false)).toEqual(['a', '>', 'b', '<now>']);
    expect(elevenLabsWords(timed('One [pause] two'), true).at(-1)).toEqual({ text: 'two', start: 1.2, end: 1.5 });
  });

  it('the pauses MiniMax was asked for are no words in its subtitles', () => {
    const subtitles = { timestamped_words: [{ word: 'One', time_begin: 0, time_end: 300 }, { word: ' ', time_begin: 300, time_end: 300 }, { word: '<#0.5#>', time_begin: 300, time_end: 800 }, { word: ' ', time_begin: 800, time_end: 800 }, { word: 'two', time_begin: 800, time_end: 1100 }] };
    expect(miniMaxWords(subtitles).map((w) => w.text)).toEqual(['One', 'two']);
  });
});

describe('cloning a voice from the person\'s sample', () => {
  const sample = new TextEncoder().encode('MP3');
  const request = { sample, name: 'Ada', voiceId: 'omsabc12345', language: 'en', denoise: true };

  it('at MiniMax: the sample uploaded for cloning, then cloned under the Studio\'s id with its 64-bit file id kept whole', async () => {
    const { io, calls } = answers(
      '{"file":{"file_id":362738191912345678,"purpose":"voice_clone"},"base_resp":{"status_code":0}}',
      { base_resp: { status_code: 0 } },
    );
    const before = Date.now();
    const made = await minimax.clone({ groupId: 'g1' }, request, io);
    expect(calls.map((c) => c.url)).toEqual(['https://api.minimax.io/v1/files/upload?GroupId=g1', 'https://api.minimax.io/v1/voice_clone?GroupId=g1']);
    const form = calls[0]!.init!.body as FormData;
    expect([form.get('purpose'), (form.get('file') as File).name]).toEqual(['voice_clone', 'sample.mp3']);
    const body = String(calls[1]!.init!.body);
    expect(body).toContain('"file_id":362738191912345678');
    expect(JSON.parse(body)).toMatchObject({ voice_id: 'omsabc12345', need_noise_reduction: true, need_volume_normalization: true });
    expect(made.voiceId).toBe('omsabc12345');
    expect(Date.parse(made.expires!) - before).toBeGreaterThanOrEqual(7 * 24 * 3600 * 1000 - 1000);
    noKey(calls);
  });

  it('at MiniMax: a refusal says why, and a sample it found unfit is refused', async () => {
    const upload = '{"file":{"file_id":1},"base_resp":{"status_code":0}}';
    await expect(minimax.clone({}, request, answers(upload, { base_resp: { status_code: 2038 } }).io)).rejects.toThrow('may not clone voices yet');
    await expect(minimax.clone({}, request, answers(upload, { base_resp: { status_code: 0 }, input_sensitive: { type: 2 } }).io)).rejects.toThrow('unfit (2)');
    await expect(minimax.clone({}, request, answers('{"base_resp":{"status_code":1008}}').io)).rejects.toThrow('balance is too low');
  });

  it('at MiniMax: forgotten by its id, and one it no longer holds is gone already', async () => {
    const { io, calls } = answers({ base_resp: { status_code: 0 } });
    await minimax.forget({}, 'omsabc12345', io);
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ voice_type: 'voice_cloning', voice_id: 'omsabc12345' });
    await expect(minimax.forget({}, 'x', answers({ base_resp: { status_code: 2013 } }).io)).resolves.toBeUndefined();
    await expect(minimax.forget({}, 'x', answers({ base_resp: { status_code: 1004, status_msg: 'invalid api key' } }).io)).rejects.toThrow('invalid api key');
    noKey(calls);
  });

  it('at MiniMax: the account\'s clones are listed before its system voices', async () => {
    const { io, calls } = answers({ voice_cloning: [{ voice_id: 'omsabc12345', description: ['Ada'] }], system_voice: [{ voice_id: 'female-shaonv', voice_name: '少女' }] });
    expect((await minimax.voices({}, io)).map((v) => [v.id, v.name])).toEqual([['omsabc12345', 'Ada'], ['female-shaonv', '少女']]);
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ voice_type: 'all' });
  });

  it('at ElevenLabs: the sample added as a voice under its name, with the id ElevenLabs gives it', async () => {
    const { io, calls } = answers({ voice_id: 'el-123', requires_verification: false });
    expect(await elevenlabs.clone({}, request, io)).toEqual({ voiceId: 'el-123' });
    expect(calls[0]!.url).toBe('https://api.elevenlabs.io/v1/voices/add');
    const form = calls[0]!.init!.body as FormData;
    expect([form.get('name'), form.get('remove_background_noise'), (form.get('files') as File).name]).toEqual(['Ada', 'true', 'sample.mp3']);
    noKey(calls);
  });

  it('at ElevenLabs: a clone it asks to verify is deleted again, and the person told why', async () => {
    const { io, calls } = answers({ voice_id: 'el-123', requires_verification: true }, { status: 'ok' });
    await expect(elevenlabs.clone({}, request, io)).rejects.toThrow('asks to verify');
    expect([calls[1]!.url, calls[1]!.init!.method]).toEqual(['https://api.elevenlabs.io/v1/voices/el-123', 'DELETE']);
  });

  it('at ElevenLabs: forgotten by its id, a voice it no longer holds is gone already, and any other failure is said', async () => {
    await expect(elevenlabs.forget({}, 'el-123', answers(new Response('{"detail":"not found"}', { status: 404 })).io)).resolves.toBeUndefined();
    await expect(elevenlabs.forget({}, 'el-123', answers(new Response('{"detail":"unauthorized"}', { status: 401 })).io)).rejects.toThrow();
  });
});

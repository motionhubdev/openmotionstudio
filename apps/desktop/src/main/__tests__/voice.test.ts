// voice.ts, the call into a voice plugin: the person's settings checked against the plugin's, the key handed to the
// host and never to the plugin's code, and what the plugin answers checked before it is kept. The plugins' own code is
// tested beside them (plugins/voice/__tests__/).

import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PluginHost } from '../plugins/bridge';
import { loadPlugins } from '../plugins/registry';
import { speak, transcribe, voicesOf } from '../voice';

beforeAll(() => {
  loadPlugins(fileURLToPath(new URL('../../../plugins/', import.meta.url)));
});

/** A host that answers every call with `value`, and keeps what it was asked. */
function host(value: unknown) {
  const calls: { plugin: string; method: string; args: unknown[]; key: string }[] = [];
  const via: PluginHost = {
    call: async (plugin, method, args, key) => {
      calls.push({ plugin: plugin.id, method, args, key });
      return value;
    },
  };
  return { via, calls };
}

describe('speaking through a voice plugin', () => {
  it('gives the plugin its settings, with their defaults, and the host the key', async () => {
    const { via, calls } = host({ audio: new TextEncoder().encode('MP3'), words: [{ text: 'Hi', start: 0, end: 0.2 }], misread: [{ written: 'Sun.', said: 'Sunday' }, { bad: 1 }] });
    const speech = await speak({ kind: 'minimax', key: 'sk-1', groupId: '12' }, 'v', 'Hi', 1.1, via);
    expect(calls).toEqual([{ plugin: 'minimax', method: 'speak', args: [{ region: 'global', groupId: '12' }, 'v', 'Hi', 1.1], key: 'sk-1' }]);
    expect(JSON.stringify(calls[0]!.args)).not.toContain('sk-1');
    expect(speech).toEqual({ audio: Buffer.from('MP3'), words: [{ text: 'Hi', start: 0, end: 0.2 }], misread: [{ written: 'Sun.', said: 'Sunday' }] });
  });

  it.each([
    ['no audio', { words: [] }, 'no speech'],
    ['audio that is not bytes', { audio: 'MP3', words: [] }, 'no speech'],
    ['no words', { audio: new Uint8Array([1]) }, 'without its words'],
    ['a word with no time', { audio: new Uint8Array([1]), words: [{ text: 'Hi', start: -1, end: 0 }] }, 'has no time'],
  ])('refuses an answer with %s', async (_what, value, said) => {
    await expect(speak({ kind: 'openai', key: 'k' }, 'nova', 'Hi', 1, host(value).via)).rejects.toThrow(said);
  });

  it('refuses a line with no words, a provider it has no plugin for, and settings the plugin does not take', async () => {
    await expect(speak({ kind: 'openai', key: 'k' }, 'nova', '  ', 1, host({}).via)).rejects.toThrow('no words');
    await expect(speak({ kind: 'edge', key: 'k' }, 'v', 'Hi', 1, host({}).via)).rejects.toThrow('Not a voice provider');
    await expect(speak({ kind: 'azure', key: 'k', region: 'East Asia' }, 'v', 'Hi', 1, host({}).via)).rejects.toThrow('as its region');
  });

  it('lists the voices a plugin answers with, leaving out any without an id', async () => {
    const { via } = host([{ id: 'nova', name: 'Nova' }, { name: 'no id' }, { id: 'x', language: 'en' }]);
    expect(await voicesOf({ kind: 'openai', key: 'k' }, via)).toEqual([{ id: 'nova', name: 'Nova' }, { id: 'x', name: 'x', language: 'en' }]);
  });

  it('transcribes only through a plugin that can', async () => {
    const { via, calls } = host([{ text: 'Tides', start: 0, end: 0.4 }]);
    expect(await transcribe({ kind: 'openai', key: 'k' }, Buffer.from('flac'), 'en', via)).toEqual([{ text: 'Tides', start: 0, end: 0.4 }]);
    expect(calls[0]!.args[1]).toEqual(new Uint8Array(Buffer.from('flac')));
    await expect(transcribe({ kind: 'azure', key: 'k', region: 'eastasia' }, Buffer.from(''), 'en', via)).rejects.toThrow('does not transcribe');
  });
});

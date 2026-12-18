import { describe, expect, it } from 'vitest';
import { byMaker } from '../model-service';

const rows = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase().replace(/ /g, '-'), name }));
const shape = (groups: ReturnType<typeof byMaker>) => groups.map((g) => [g.maker, g.models.map((m) => m.name)]);

describe("a long model list's groups", () => {
  it('leads with what no maker makes, keeps each maker in the order first named, and ends with Other', () => {
    const models = rows('Auto', 'Grok 4.7', 'Claude Opus 5.5', 'Composer 2.5', 'Grok 4.6', 'GPT-6.3', 'Claude Sonnet 5.5');
    expect(shape(byMaker(models, true))).toEqual([
      [null, ['Auto']],
      ['xAI', ['Grok 4.7', 'Grok 4.6']],
      ['Anthropic', ['Claude Opus 5.5', 'Claude Sonnet 5.5']],
      ['OpenAI', ['GPT-6.3']],
      ['Other', ['Composer 2.5']],
    ]);
  });

  it('leaves a short list as it is', () => {
    const models = rows('Grok 4.7', 'Claude Opus 5.5');
    expect(shape(byMaker(models, false))).toEqual([[null, ['Grok 4.7', 'Claude Opus 5.5']]]);
  });
});

import { describe, expect, it } from 'vitest';
import { askPlace, changesOf, hex, lookOf, specRequest, weightChoices } from '../preview';
import { type PickedElement, declaredWeights } from '../../../shared/preview';

const title: PickedElement = {
  path: 'div#root > h1',
  text: 'A new film',
  ownText: 'A new film',
  attributes: {},
  styles: { 'font-size': '130px', color: 'rgb(255, 204, 0)', 'background-color': 'rgba(0, 0, 0, 0)' },
};

describe('the look tried on a picked element', () => {
  it('offers words only for an element of text alone, type for one with words, and a fill only where one is drawn', () => {
    expect(lookOf(title)).toEqual({ text: 'A new film', 'font-size': '130px', 'font-weight': '400', color: 'rgb(255, 204, 0)', opacity: '1' });
    const box: PickedElement = { path: 'div', text: '', attributes: {}, styles: { 'background-color': 'rgb(10, 20, 30)' } };
    expect(lookOf(box)).toEqual({ 'background-color': 'rgb(10, 20, 30)', opacity: '1' });
  });

  it('reads a colour for the colour field, and none from a transparent one', () => {
    expect(hex('rgb(255, 204, 0)')).toBe('#ffcc00');
    expect(hex('rgba(0, 0, 0, 0)')).toBeNull();
    expect(hex('transparent')).toBeNull();
  });

  it('names only what changed, from what the film draws', () => {
    expect(changesOf(title, { 'font-size': '130px', color: '#000000', text: 'Hello' })).toEqual([
      { property: 'color', from: 'rgb(255, 204, 0)', to: '#000000' },
      { property: 'text', from: 'A new film', to: 'Hello' },
    ]);
    expect(changesOf(title, { 'background-color': '#ffffff' })).toEqual([]);
  });
});

it('puts the box below a mark where there is room, and else where it covers least of the mark', () => {
  expect(askPlace({ left: 100, top: 50, width: 100, height: 40 }, 300, 200, 1000, 600)).toEqual({ left: 100, top: 98 });
  // A wide headline near the top of a short stage: no side has room, and below covers less of it than anywhere else.
  const at = askPlace({ left: 70, top: 150, width: 860, height: 150 }, 300, 370, 1000, 590);
  expect(at).toEqual({ left: 70, top: 212 });
});

describe('asking the agent for another size or rate', () => {
  const film = { width: 1920, height: 1080, fps: 30 };

  it('changes the rate alone, and keeps the scenes in seconds', () => {
    const text = specRequest(film, { fps: 60 });
    expect(text).toContain('frame rate from 30 to 60 fps');
    expect(text).toContain('in seconds');
    expect(text).toContain('Change nothing else.');
  });

  it('scales a frame of the same shape', () => {
    expect(specRequest(film, { width: 3840, height: 2160 })).toContain('keeps its shape: scale every position, size, type size and stroke by 2,');
  });

  it('lays every scene out again for a new shape', () => {
    const text = specRequest(film, { width: 1080, height: 1920 });
    expect(text).toContain('size from 1920×1080 to 1080×1920');
    expect(text).toContain('(landscape to portrait): lay every scene out again');
    expect(text).not.toContain('Change nothing else.');
  });

  it('asks for a size and a rate chosen together in one request', () => {
    expect(specRequest(film, { width: 1080, height: 1920, fps: 60 })).toContain('size from 1920×1080 to 1080×1920 and its frame rate from 30 to 60 fps');
  });
});

describe('the weights a picked text is offered', () => {
  const faces = [
    { family: '"Noto Sans SC"', weight: '400' },
    { family: 'Noto Sans SC', weight: '900' },
    { family: 'Inter', weight: '100 900' },
    { family: 'Serif Book', weight: 'normal' },
    { family: 'Serif Book', weight: 'bold' },
  ];

  it('are those its face is declared in, a variable face giving each hundred of its range', () => {
    expect(declaredWeights("'Noto Sans SC', sans-serif", faces)).toEqual(['400', '900']);
    expect(declaredWeights('Inter', faces)).toEqual(['100', '200', '300', '400', '500', '600', '700', '800', '900']);
    expect(declaredWeights('"Serif Book"', faces)).toEqual(['400', '700']);
    // A face the film does not declare draws in whatever the machine has.
    expect(declaredWeights('system-ui, sans-serif', faces)).toBeUndefined();
  });

  it('keep its own weight among them, and offer every weight for a face the film does not declare', () => {
    const text = { path: 'div', text: '几万 °C', attributes: {}, styles: {} };
    expect(weightChoices({ ...text, weights: ['400', '900'] }, '900')).toEqual(['400', '900']);
    expect(weightChoices({ ...text, weights: ['400', '900'] }, '700')).toEqual(['700', '400', '900']);
    expect(weightChoices(text, '400')).toHaveLength(9);
  });
});

describe('a build error in one line', () => {
  it('says what and where, without the marker', async () => {
    const { problemLine } = await import('../preview');
    expect(problemLine('X [ERROR] Could not resolve "../media/audio/ep02/music-main.mp3"\n\n    parts/files.ts:2:15:\n      2 │ import f0 from ...')).toEqual({
      what: 'Could not resolve "../media/audio/ep02/music-main.mp3"',
      where: 'parts/files.ts:2',
    });
    expect(problemLine('TypeError: x is undefined')).toEqual({ what: 'TypeError: x is undefined', where: undefined });
  });
});

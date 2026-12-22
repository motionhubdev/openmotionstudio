import { expect, it } from 'vitest';
import { hasAnswer, selectOption, writeAnswer } from '../conversation';

it('keeps a single choice until a real free-form answer replaces it', () => {
  const first = selectOption({ selected: [], text: 'Custom' }, 'A', false);
  expect(first).toEqual({ selected: ['A'], text: '' });
  const second = selectOption(first, 'B', false);
  expect(selectOption(second, 'B', false)).toEqual(second);
  const blank = writeAnswer(second, '  ', false);
  expect(blank).toEqual({ selected: ['B'], text: '  ' });
  expect(hasAnswer(blank)).toBe(true);
  const typed = writeAnswer(blank, ' Other ', false);
  expect(typed).toEqual({ selected: [], text: ' Other ' });
  expect(hasAnswer(typed)).toBe(true);
  expect(hasAnswer(writeAnswer(typed, '\n ', false))).toBe(false);
  expect(first.selected).toEqual(['A']);
});

it('toggles several choices independently of additional text without changing the prior draft', () => {
  const first = { selected: ['A'], text: '' };
  const both = selectOption(first, 'B', true);
  expect(both.selected).toEqual(['A', 'B']);
  const text = writeAnswer(both, 'Also C', true);
  expect(selectOption(text, 'A', true)).toEqual({ selected: ['B'], text: 'Also C' });
  expect(text.selected).toEqual(['A', 'B']);
  expect(hasAnswer(selectOption(first, 'A', true))).toBe(false);
  expect(first).toEqual({ selected: ['A'], text: '' });
});

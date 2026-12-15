import { expect, it } from 'vitest';
import type { LineTakes } from '../../../shared/api';
import { anIssue, clock, lineStateOf, peaksOf, toDo } from '../voice-takes';

const takes = (text: string, heard?: number): LineTakes => ({
  line: 'a',
  chosen: 'h',
  cuts: [],
  takes: [{ hash: 'h', at: '2026-12-14T10:00:00Z', seconds: 2, text, ...(heard !== undefined ? { heard, said: 'x' } : {}) }],
});

it('tells a line\'s state from its takes', () => {
  expect(lineStateOf('热量走。', undefined)).toBe('to-record');
  expect(lineStateOf('热量走。', { ...takes('热量走。'), chosen: null })).toBe('to-record');
  expect(lineStateOf('热量走。', takes('热量走。'))).toBe('take');
  expect(lineStateOf('热量走。', takes('热量走。', 0.9))).toBe('take');
  expect(lineStateOf('热量走。', takes('热量走。', 0.6))).toBe('read-otherwise');
  expect(lineStateOf('热量走了。', takes('热量走。'))).toBe('words-changed');
  expect(['to-record', 'words-changed'].every((s) => toDo(s as never))).toBe(true);
  expect(anIssue('read-otherwise') && anIssue('words-changed') && !anIssue('take') && !anIssue('to-record')).toBe(true);
});

it('draws a take by its loudest sample in each stretch, and its length as a clock', () => {
  const samples = new Float32Array([0, 0.5, -0.9, 0.1, 0, 0]);
  peaksOf(samples, 3).forEach((peak, i) => expect(peak).toBeCloseTo([0.5, 0.9, 0][i]!, 5));
  expect(clock(108)).toBe('1:48');
  expect(clock(5.4)).toBe('0:05');
});

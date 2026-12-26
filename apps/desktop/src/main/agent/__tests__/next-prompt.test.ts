import { expect, it } from 'vitest';
import { completionGuide, usablePrompt } from '../next-prompt';

it('identifies the actual tool in each host and gives no alternate response protocol', () => {
  expect(completionGuide('built-in')).toContain('call suggest_next exactly once');
  for (const id of ['codex', 'claude']) expect(completionGuide(id)).toContain('mcp__open_motion_studio__suggest_next');
  expect(completionGuide('kimi')).toContain('suggest_next on the open_motion_studio MCP server');
  for (const id of ['built-in', 'codex', 'claude', 'kimi']) {
    const guide = completionGuide(id);
    expect(guide).toContain('ask_person');
    expect(guide).toContain('{"text":');
    expect(guide).not.toContain('<!--');
  }
});

it('rejects the retired fallback, duplicates and malformed drafts', () => {
  for (const value of ['下一步你建议做什么？为什么？', 'What next step would you recommend, and why?', 'a\nb', 'a'.repeat(201), null])
    expect(usablePrompt(value)).toBe('');
  expect(usablePrompt('Try the side view!', 'try the side view.')).toBe('');
  expect(usablePrompt('继续制作。', '', '继续制作')).toBe('');
  expect(usablePrompt('对比两个版本的音色和节奏。')).toBe('对比两个版本的音色和节奏。');
});

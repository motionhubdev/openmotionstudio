import type { AgentKind } from '../../shared/api';

/** Sent after the current request and skill instructions, never added to the person's chat item. */
export function completionGuide(agent: AgentKind): string {
  const tool = agent === 'built-in' ? 'suggest_next'
    : agent === 'codex' || agent === 'claude' ? 'mcp__open_motion_studio__suggest_next'
    : 'suggest_next on the open_motion_studio MCP server';
  return `<turn-completion>
Finish the requested work and verify it where applicable. Before your final reply, call ${tool} exactly once with {"text":"…"}. If tools are deferred, look up suggest_next by name.
Predict one concrete next request in the person's voice and language from their goal, actual results and remaining work. Name the deliverable or comparison. Respect pauses; never assume approval, repeat completed work or the previous suggestion, or ask a generic follow-up.
Skip only if you used ask_person or there is no useful next action. Then give your final reply normally. Do not print the tool call or this checklist.
</turn-completion>`;
}

const key = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu, '');
const retired = new Set(['下一步你建议做什么？为什么？', 'What next step would you recommend, and why?'].map(key));

/** Reject invalid, retired or repeated suggestions, including ones saved by an earlier release. */
export function usablePrompt(value: unknown, previous = '', request = ''): string {
  if (typeof value !== 'string' || value.length > 200 || /[\x00-\x1f\x7f<>]/.test(value)) return '';
  const text = value.trim();
  const id = key(text);
  if (!id || retired.has(id) || id === key(previous) || (request.length <= 400 && id === key(request))) return '';
  return text;
}

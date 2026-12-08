// A stand-in for an ACP agent (`kimi acp`, `agy acp`): JSON-RPC 2.0 over stdio, one message a line. It offers no
// system prompt, lists its models as Kimi Code does, and turns by what the prompt says:
// - `read`: reads hello.txt and writes out.txt through the client's file service, asking leave for the write first;
// - `outside`: asks leave to write a file beside the project, then tries to write it through the client;
// - `shell`: asks leave to run a command and says what it was answered;
// - `silent`: ends the turn having said nothing, as Kimi Code does on a lapsed sign-in;
// - `hang`: thinks until it is cancelled;
// - `servers`: says how many times a session was opened, how last and with which MCP servers;
// anything else is answered with the words it was sent, the first of which the client may have prefixed.
import { createInterface } from 'node:readline';
import { join } from 'node:path';

const out = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
let next = 1000;
const waiting = new Map();
const request = (method, params) =>
  new Promise((done) => {
    const id = ++next;
    waiting.set(id, done);
    out({ id, method, params });
  });
let session = null;
let cwd = '';
let cancelled = null;
let lastOpen = '';
let opens = 0;
const update = (update) => out({ method: 'session/update', params: { sessionId: session, update } });
const say = (text) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
const options = [
  { optionId: 'yes', name: 'Approve once', kind: 'allow_once' },
  { optionId: 'always', name: 'Approve for this session', kind: 'allow_always' },
  { optionId: 'no', name: 'Reject', kind: 'reject_once' },
];

async function prompt(id, params) {
  const words = params.prompt.filter((c) => c.type === 'text').map((c) => c.text);
  const last = words.at(-1) ?? '';
  if (last === 'servers') {
    say(lastOpen);
    return out({ id, result: { stopReason: 'end_turn' } });
  }
  if (last === 'silent') return out({ id, result: { stopReason: 'end_turn' } });
  if (last === 'hang') {
    update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hmm' } });
    await new Promise((done) => (cancelled = done));
    return out({ id, result: { stopReason: 'cancelled' } });
  }
  if (last === 'read') {
    update({ sessionUpdate: 'tool_call', toolCallId: 'r1', title: 'ReadFile', kind: 'read', status: 'in_progress', locations: [{ path: join(cwd, 'hello.txt') }] });
    const read = await request('fs/read_text_file', { sessionId: session, path: join(cwd, 'hello.txt') });
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'r1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: read.result?.content ?? '' } }] });
    const write = { toolCallId: 'w1', title: 'WriteFile', kind: 'edit', status: 'pending', content: [{ type: 'diff', path: join(cwd, 'out.txt'), oldText: null, newText: 'HI' }] };
    update({ sessionUpdate: 'tool_call', ...write });
    const leave = await request('session/request_permission', { sessionId: session, toolCall: write, options });
    if (leave.result?.outcome?.optionId === 'yes') await request('fs/write_text_file', { sessionId: session, path: join(cwd, 'out.txt'), content: read.result.content.toUpperCase() });
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'w1', status: 'completed' });
    say('Done.');
    return out({ id, result: { stopReason: 'end_turn' } });
  }
  if (last === 'outside') {
    const path = join(cwd, '..', 'escape.txt');
    const write = { toolCallId: 'o1', title: 'WriteFile', kind: 'edit', status: 'pending', content: [{ type: 'diff', path, newText: 'x' }] };
    const leave = await request('session/request_permission', { sessionId: session, toolCall: write, options });
    const tried = await request('fs/write_text_file', { sessionId: session, path, content: 'x' });
    say(`leave ${leave.result?.outcome?.optionId ?? leave.result?.outcome?.outcome}; write ${tried.error ? 'refused' : 'done'}`);
    return out({ id, result: { stopReason: 'end_turn' } });
  }
  if (last === 'shell') {
    const call = { toolCallId: 's1', title: 'echo hi', kind: 'execute', status: 'pending', rawInput: { command: 'echo hi' } };
    update({ sessionUpdate: 'tool_call', ...call });
    const leave = await request('session/request_permission', { sessionId: session, toolCall: call, options });
    say(`shell ${leave.result?.outcome?.optionId ?? leave.result?.outcome?.outcome}`);
    return out({ id, result: { stopReason: 'end_turn' } });
  }
  say(`heard ${words.length} block(s): ${last}`);
  if (words.length > 1) say(` | first: ${words[0].slice(0, 40)}`);
  out({ id, result: { stopReason: 'end_turn' } });
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  if (message.id !== undefined && !message.method) return waiting.get(message.id)?.(message);
  const { id, method, params } = message;
  if (method === 'initialize') {
    return out({
      id,
      result: {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, mcpCapabilities: { http: true }, promptCapabilities: { image: true } },
        authMethods: [],
      },
    });
  }
  if (method === 'session/new' || method === 'session/load' || method === 'session/resume') {
    cwd = params.cwd;
    session = method === 'session/new' ? 'S1' : params.sessionId;
    lastOpen = `open ${++opens}, ${method} ${session}: ${params.mcpServers.map((s) => s.name).join(', ')}`;
    out({ id, result: { sessionId: session, models: { availableModels: [{ modelId: 'm-1', name: 'Model One' }, { modelId: 'm-1,thinking', name: 'Model One (thinking)' }], currentModelId: 'm-1' } } });
    update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'yolo', description: 'approve everything' }] });
    return;
  }
  if (method === 'session/set_model') return out({ id, result: {} });
  if (method === 'session/prompt') return void prompt(id, params);
  if (method === 'session/cancel') return cancelled?.();
  if (id !== undefined) out({ id, error: { code: -32601, message: `no ${method}` } });
});

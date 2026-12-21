// A stand-in for an ACP agent (`kimi acp`, `agy acp`): JSON-RPC 2.0 over stdio, one message a line. It offers no
// system prompt, lists its models as Kimi Code does, and turns by what the prompt says:
// - `read`: reads hello.txt and writes out.txt through the client's file service, asking leave for the write first;
// - `outside`: asks leave to write a file beside the project, then tries to write it through the client;
// - `shell`: asks leave to run a command and says what it was answered;
// - `silent`: ends the turn having said nothing, as Kimi Code does on a lapsed sign-in;
// - `hang`: thinks until it is cancelled;
// - `servers`: says how many times a session was opened, how last and with which MCP servers;
// - `replay <name>`: plays the transcript acp/<name>.jsonl (see replay below);
// anything else is answered with the words it was sent, the first of which the client may have prefixed.
// A session named GONE is one it no longer has: loading or resuming it fails, as an agent does for a session it lost.
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

// Every line the Studio sends, appended to the file FAKE_ACP_LOG names, so a test can read what it was sent.
const log = process.env.FAKE_ACP_LOG;
// What the Studio sent that a transcript has not taken yet, and the transcript waiting for one.
const heard = [];
let hearing = null;
const take = (want) =>
  new Promise((done) => {
    const look = () => {
      const at = heard.findIndex((m) => (want.id !== undefined ? m.id === want.id && !m.method : m.method === want.method));
      if (at < 0) return void (hearing = look);
      hearing = null;
      done(heard.splice(at, 1)[0]);
    };
    look();
  });

/** A transcript's value with its placeholders filled: `$session`, `$prompt` (the prompt's id) and `$cwd` in a path. */
function fill(value, given) {
  if (typeof value === 'string') return value === '$prompt' ? given.prompt : value.replaceAll('$session', given.session).replaceAll('$cwd', given.cwd);
  if (Array.isArray(value)) return value.map((v) => fill(v, given));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, given)]));
  return value;
}

/**
 * Plays a transcript, one JSON object a line (a line starting with `//` is a comment): `{"agent": m}` is written as
 * the agent would write it; `{"studio": m}` is what the Studio is to send, waited for (an answer by its id, anything
 * else by its method) and then gone on from; `{"wait": ms}` lets time pass. Its first `studio` line is the prompt
 * that started it.
 */
async function replay(id, name) {
  const lines = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'acp', `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.trimStart().startsWith('//'))
    .map((l) => JSON.parse(l));
  const given = { session, cwd, prompt: id };
  heard.length = 0;
  let prompted = false;
  for (const line of lines) {
    if (line.agent) out(fill(line.agent, given));
    else if (line.wait) await new Promise((done) => setTimeout(done, line.wait));
    else if (!prompted && line.studio?.method === 'session/prompt') prompted = true;
    else if (line.studio) await take(fill(line.studio, given));
  }
}

async function prompt(id, params) {
  const words = params.prompt.filter((c) => c.type === 'text').map((c) => c.text);
  const last = words.at(-1) ?? '';
  if (last.startsWith('replay ')) return replay(id, last.slice('replay '.length));
  if (last === 'servers') {
    say(lastOpen);
    return out({ id, result: { stopReason: 'end_turn' } });
  }
  if (last === 'interview' || last === 'disconnect') {
    const params = { sessionId: session, toolCallId: 'live', questions: [{question:'Color?',options:[{label:'Red'}]}] };
    const answer = new Promise(resolve => waiting.set(0, resolve));
    out({ id: 0, method: '_x.ai/ask_user_question', params });
    if (last === 'disconnect') return setTimeout(() => process.exit(0), 30);
    say(JSON.stringify((await answer).result));
    return out({ id, result: { stopReason:'end_turn' } });
  }
  if (last === 'throttle') return out({ id, error: { code:429, message:'Rate limited', data:{retryAfter:45} } });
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
  if (log) appendFileSync(log, `${line}\n`);
  if (message.id !== undefined && !message.method && waiting.has(message.id)) return waiting.get(message.id)(message);
  if (message.method !== 'session/prompt') {
    heard.push(message);
    hearing?.();
  }
  if (message.id !== undefined && !message.method) return;
  const { id, method, params } = message;
  if (process.argv.includes('--patch')) {
    if (method === 'initialize') {
      const { env, argv } = process;
      if (argv.at(-3) !== 'acp' || env.DSH_PROFILE || env.DSH_PROFILE_DIR ||
          env.ELECTRON_RUN_AS_NODE !== '1' || process.cwd() !== dirname(process.execPath))
        return out({ id, error: { code: -32602, message: 'Wrong Desktop launch context' } });
      const patch = argv.at(-1);
      if (!argv.includes('--unverified') && readFileSync(patch, 'utf8').includes('oms-tools')) appendFileSync(join(dirname(patch), 'ready'), 'ok');
    }
    if (method === 'session/new' || method === 'session/set_config_option') {
      if (method === 'session/new' && params.cwd !== process.env.DSH_HOME)
        return out({ id, error: { code: -32602, message: 'Missing project directory' } });
      const currentValue = params.value ?? 'a';
      const configOptions = [{ id: 'model', category: 'model', currentValue,
        options: ['a', 'b'].map(value => ({ group: value, name: value, options: [{ value, name: 'Shared' }] })) }];
      if (currentValue === 'a') configOptions.push({ id: 'reasoning_effort', category: 'thought_level', currentValue: 'high', options: [{ value: 'high' }] });
      return out({ id, result: { sessionId: 'S1', configOptions } });
    }
  }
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
  if (method === 'session/new' && process.argv.includes('--signed-out'))
    return out({ id, error: {code:-32000, message:'Authentication required'} });
  if ((method === 'session/load' || method === 'session/resume') && params.sessionId === 'GONE') {
    return out({ id, error: { code: -32603, message: 'Internal error', data: { details: 'Session not found: GONE' } } });
  }
  if (method === 'session/new' || method === 'session/load' || method === 'session/resume') {
    cwd = params.cwd;
    session = method === 'session/new' ? 'S1' : params.sessionId;
    lastOpen = `open ${++opens}, ${method} ${session}: ${params.mcpServers.map((s) => s.name).join(', ')}`;
    out({ id, result: { sessionId: session, models: { availableModels: [{ modelId: 'm-1', name: 'Model One' }, { modelId: 'm-1,thinking', name: 'Model One (thinking)' }], currentModelId: 'm-1' } } });
    update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'yolo', description: 'approve everything' }, { name: 'compact', description: 'summarise the session' }] });
    return;
  }
  if (method === 'session/set_model') return out({ id, result: {} });
  if (method === 'session/prompt') return void prompt(id, params);
  if (method === 'session/cancel') return cancelled?.();
  if (id !== undefined) out({ id, error: { code: -32601, message: `no ${method}` } });
});

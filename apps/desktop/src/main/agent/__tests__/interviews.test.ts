import { expect, it } from 'vitest';
import { Interviews, studioQuestions } from '../interviews';
import { type AcpReading, studioTool, translateAcp } from '../acp';
import { applyEvent, type AgentEvent, type ChatItem } from '../../../shared/api';

it('shows a Grok MCP question before tools/call and only once, even without an approval', () => {
  const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), plans: 0 };
  expect(studioTool({ title: 'Search tools open_motion_studio__ask_person' })).toBeUndefined();
  const toolCallId = 'call-1\nfc-2';
  const ask = { question: 'Which?', options: ['Blue', 'Red'] };
  const update = { sessionUpdate: 'tool_call_update', toolCallId, title: 'open_motion_studio__ask_person',
    rawInput: { variant: 'MCPTool', tool_input: ask } };
  const rows = [ { sessionUpdate: 'tool_call', toolCallId, title: 'use_tool' }, update, { ...update, status: 'completed' } ]
    .flatMap(event => translateAcp(event, reading)).reduce<ChatItem[]>(applyEvent, []);
  expect(rows).toEqual([expect.objectContaining({ name: 'ask_person', ask, result: expect.objectContaining({ ok: true }) })]);
});

it('answers native questions in the same turn, once, and cancels on stop', async () => {
  const requests = new Interviews();
  const controller = new AbortController();
  const events: AgentEvent[] = [];
  const ask = () => requests.request([{ question: 'Color?', options: [{ label: 'Red' }] },
    { question: 'Shapes?', options: [], multiSelect: true }], e => events.push(e), controller.signal);
  const first = ask();
  const event = events[0]!;
  if (event.type !== 'tool') throw new Error('No card');
  expect(() => requests.answer(event.id, [['Blue', 'Green'], []])).toThrow();
  requests.answer(event.id, [['Red'], ['Circle', 'Square']]);
  expect(await first).toEqual({ outcome: 'accepted', answers: { 'Color?': 'Red', 'Shapes?': 'Circle, Square' } });
  expect(() => requests.answer(event.id, null)).toThrow();
  const next = ask();
  controller.abort();
  expect(await next).toEqual({ outcome: 'cancelled' });
  expect(events.map(e => e.type)).toEqual(['tool', 'tool-result', 'tool', 'tool-result']);
});

it.each([true, false])('uses only the MCP question when ACP arrives first = %s', first => {
  const events: AgentEvent[] = [];
  const receive = studioQuestions(event => events.push(event));
  const acp = () => receive({ type:'tool', name:'ask_person', id:'deferred', summary:'Asking you' });
  if (first) acp();
  const ask = { question:'Season?', options:['Winter'] };
  receive({type:'asked', ask});
  if (!first) acp();
  receive({type:'tool-result',id:'deferred',ok:true,text:''});
  expect(() => receive({type:'asked', ask})).toThrow('already open');
  expect(events.reduce<ChatItem[]>(applyEvent, [])).toEqual([expect.objectContaining({ ask, result: {ok:true,text:'Asked.'} })]);
});

it('keeps live requests scoped to one window and cancels all outstanding questions at turn end', async () => {
  const owner = new Interviews();
  const other = new Interviews();
  const signal = new AbortController();
  const ids: string[] = [];
  const ask = (question: string) => owner.request([{question,options:[]}], e => {
    if (e.type === 'tool') ids.push(e.id);
  }, signal.signal);
  const a = ask('First?');
  const b = ask('Second?');
  expect(() => other.answer(ids[0], [['wrong window']])).toThrow();
  owner.answer(ids[1], [['second']]);
  expect(await b).toEqual({outcome:'accepted',answers:{'Second?':'second'}});
  signal.abort();
  expect(await a).toEqual({outcome:'cancelled'});
  expect(() => owner.answer(ids[0], [['late']])).toThrow();
  expect(owner.waiting).toBe(false);
});

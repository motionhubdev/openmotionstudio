import { describe, expect, it } from 'vitest';
import { type AgentEvent, type ChatItem, type Plan, applyEvent, openQuestion, turnStart } from '../../../shared/api';
import type { FilmInfo } from '../../../shared/preview';
import { apply } from '../assistant';
import { blocks, changeKey, changeLine, failingRun, filmChanges, outcomeOf, sentMessages, turnFacts, turnLine } from '../activity';

const tool = (id: string, name: string, summary: string, ok?: boolean): ChatItem => ({
  kind: 'tool',
  id,
  name,
  summary,
  ...(ok === undefined ? {} : { result: { ok, text: '' } }),
});

describe('a turn’s plan and the conversation’s dividers', () => {
  const plan = (revision: number, ...steps: Plan['steps']): AgentEvent => ({ type: 'plan', plan: { steps, revision } });
  const run = (events: AgentEvent[], from: ChatItem[] = []) => events.reduce(applyEvent, from);

  it('keeps none of the agent’s thinking in the conversation, which is saved', () => {
    expect(run([{ type: 'thinking', text: 'Fade the title.' }, { type: 'text', text: 'Done.' }])).toEqual([{ kind: 'assistant', text: 'Done.' }]);
  });

  it('keeps none of a suggestion in the conversation: not the call an outside agent reports, its result, or the suggestion', () => {
    expect(
      run([
        { type: 'tool', id: 'n', name: 'suggest_next', summary: 'suggest_next' },
        { type: 'tool-result', id: 'n', ok: true, text: 'Shown.' },
        { type: 'suggestion', text: 'Make it bolder' },
        { type: 'text', text: 'Done.' },
      ]),
    ).toEqual([{ kind: 'assistant', text: 'Done.' }]);
  });

  it('keeps one plan for a turn, its last snapshot, where the turn first reported one', () => {
    const items = run([
      { type: 'text', text: 'On it.' },
      plan(1, { text: 'Draft', status: 'active' }, { text: 'Check', status: 'pending' }),
      { type: 'tool', id: '1', name: 'edit_file', summary: 'Editing film.tsx' },
      plan(2, { text: 'Draft', status: 'done' }, { text: 'Check', status: 'active' }),
      { type: 'end' },
    ], [{ kind: 'user', text: 'Go', marks: [] }]);
    expect(items.map((item) => item.kind)).toEqual(['user', 'assistant', 'plan', 'tool']);
    expect(items[2]).toEqual({ kind: 'plan', plan: { steps: [{ text: 'Draft', status: 'done' }, { text: 'Check', status: 'active' }], revision: 2 } });
  });

  it('starts a new turn’s plan after the person’s next message, leaving the last turn’s as it ended', () => {
    const first = run([plan(1, { text: 'Draft', status: 'done' })], [{ kind: 'user', text: 'Go', marks: [] }]);
    const items = run([plan(1, { text: 'Recolour', status: 'active' })], [...first, { kind: 'user', text: 'Again', marks: [] }]);
    expect(items.filter((item) => item.kind === 'plan').map((item) => item.kind === 'plan' && item.plan.steps[0]!.text)).toEqual(['Draft', 'Recolour']);
  });

  it('keeps the turn’s one plan across words steered into it, updated in place with the later snapshot', () => {
    const steered: ChatItem = { kind: 'user', text: 'And make it blue', marks: [], steered: true };
    const first = run([plan(1, { text: 'Draft', status: 'active' })], [{ kind: 'user', text: 'Go', marks: [] }]);
    const items = run([plan(2, { text: 'Draft', status: 'done' }, { text: 'Blue', status: 'active' }), { type: 'end' }], [...first, steered]);
    expect(items.map((item) => item.kind)).toEqual(['user', 'plan', 'user']);
    expect(items[1]).toEqual({ kind: 'plan', plan: { steps: [{ text: 'Draft', status: 'done' }, { text: 'Blue', status: 'active' }], revision: 2 } });
    // The turn still begins at the message that started it; the steered words are the last thing the person said.
    expect(turnStart(items)).toBe(1);
    expect(openQuestion(items)).toBeUndefined();
  });

  it('draws a divider on its own, with what the person was told, and leaves the context out of the conversation', () => {
    const items = run([
      { type: 'context', used: 9000, window: 200000 },
      { type: 'marker', marker: 'compacted', text: 'Earlier turns were summarised.' },
    ], [{ kind: 'user', text: 'Go', marks: [] }]);
    expect(items).toEqual([{ kind: 'user', text: 'Go', marks: [] }, { kind: 'marker', marker: 'compacted', text: 'Earlier turns were summarised.' }]);
    expect(blocks(items).map((block) => block.kind === 'item' && block.item.kind)).toEqual(['user', 'marker']);
  });
});

describe('the conversation as blocks', () => {
  it('does not fold a reply across a handoff into an empty work group', () => {
    const drawn = blocks([
      { kind: 'assistant', text: 'Ready for review.' },
      { kind: 'workspace-request', request: { workspace: 'code', participation: true } },
      { kind: 'assistant', text: 'File offered.' },
      { kind: 'user', text: 'Check it', marks: [], steered: true },
      tool('1', 'check', 'Checking the film', true),
    ]);
    expect(drawn.map(b => b.kind === 'item' ? b.item.kind : b.kind === 'work' ? b.tools.length : b.kind))
      .toEqual(['assistant', 'workspace-request', 'assistant', 'user', 1]);
  });

  it('folds a turn’s work into one block, with what the agent said between its calls, and keeps its answer and a question out', () => {
    const items: ChatItem[] = [
      { kind: 'user', text: 'Go', marks: [] },
      { kind: 'assistant', text: 'Let me look.' },
      tool('1', 'read_file', 'Reading film.tsx', true),
      tool('2', 'edit_file', 'Editing film.tsx', true),
      { kind: 'assistant', text: 'Now checking.' },
      tool('3', 'check', 'Checking the film', true),
      { kind: 'assistant', text: 'Done. Which look?' },
      { ...(tool('4', 'ask_person', 'Asking you', true) as Extract<ChatItem, { kind: 'tool' }>), ask: { question: 'Which?', options: [] } },
      { kind: 'user', text: 'The first', marks: [] },
      tool('5', 'edit_file', 'Editing film.tsx', true),
      { kind: 'assistant', text: 'Done.' },
    ];
    const drawn = blocks(items);
    expect(drawn.map((b) => (b.kind === 'work' ? `work:${b.steps.length}/${b.tools.length}` : b.kind === 'item' ? b.item.kind : b.kind))).toEqual([
      'user',
      'work:5/3',
      'assistant',
      'ask',
      'user',
      'work:1/1',
      'assistant',
    ]);
    const work = drawn[1] as Extract<(typeof drawn)[number], { kind: 'work' }>;
    expect(work.steps.flatMap((s) => (s.kind === 'said' ? [s.text] : []))).toEqual(['Let me look.', 'Now checking.']);
  });

  it('keeps words steered into a turn inside it, where they were sent between its work, and its facts whole', () => {
    const items: ChatItem[] = [
      { kind: 'user', text: 'Go', marks: [] },
      tool('1', 'check', 'Checking the film', false),
      { kind: 'plan', plan: { steps: [{ text: 'Fix', status: 'active' }], revision: 2 } },
      { kind: 'user', text: 'Blue too', marks: [], steered: true },
      tool('2', 'edit_file', 'Editing film.tsx', true),
      { kind: 'assistant', text: 'Fixed, and blue.' },
    ];
    const drawn = blocks(items);
    expect(drawn.map((b) => (b.kind === 'work' ? `work:${b.tools.length}` : b.kind === 'item' ? b.item.kind : b.kind))).toEqual([
      'user', 'work:1', 'plan', 'user', 'work:1', 'assistant',
    ]);
    // The turn's facts reach back past the steered words to its own message: its first check counts.
    expect(turnFacts(items, items.length)).toEqual({ answer: 'Fixed, and blue.', check: false });
  });

  it('says what a turn gave: its answer after its last call, and how its last check came out', () => {
    const items: ChatItem[] = [
      { kind: 'user', text: 'Go', marks: [] },
      tool('1', 'check', 'Checking the film', false),
      { kind: 'assistant', text: 'Fixing the overlap.' },
      tool('2', 'edit_file', 'Editing parts/gauge.tsx', true),
      tool('3', 'check', 'Checking the film', true),
      { kind: 'assistant', text: 'The gauge sits clear of the caption.' },
    ];
    expect(turnFacts(items, items.length)).toEqual({ answer: 'The gauge sits clear of the caption.', check: true });
    expect(turnFacts(items.slice(0, 3), 3)).toEqual({ answer: 'Fixing the overlap.', check: false });
    expect(outcomeOf(undefined)).toBe('done');
    expect(outcomeOf({ error: false })).toBe('stopped');
    expect(outcomeOf({ error: true })).toBe('failed');
  });

  it('says a turn’s work in a few words, with how many failed', () => {
    const run = [
      tool('1', 'edit_file', 'Editing film.tsx', true),
      tool('2', 'edit_file', 'Editing film.tsx', true),
      tool('3', 'check', 'Checking the film', false),
      tool('4', 'check', 'Checking the film', true),
      tool('5', 'still', 'Looking at 1.0 s', true),
      tool('6', 'read_file', 'Reading film.tsx', true),
      tool('7', 'edit_file', 'Editing parts/gauge.tsx and 2 more', true),
      tool('8', 'still', 'Looking at 2.0 s', true),
    ] as Extract<ChatItem, { kind: 'tool' }>[];
    expect(turnLine(run)).toBe('read 1 file · edited 2 files · checked twice · looked at 2 frames · 1 failed');
  });

  it('gives the last question step the question the Studio was asked, where the agent’s call did not say it', () => {
    const ask = { question: 'Which city?', options: ['Paris', 'Rome'] };
    const step = { kind: 'tool' as const, id: 'a', name: 'ask_person', summary: 'Asking you' };
    expect(apply([step], { type: 'asked', ask }, null)).toEqual([{ ...step, ask }]);
    // A step that says its question already (the built-in agent's, Claude Code's) keeps it: no second card.
    const said = { ...step, ask: { question: 'Which colour?', options: [] } };
    expect(apply([said], { type: 'asked', ask }, null)).toEqual([said]);
  });

  it('never names a tool in a turn’s line: one it has no words for is one of its other steps', () => {
    const run = [
      tool('1', 'browse_open', 'Opening example.com', true),
      tool('2', 'browse_act', 'Clicking in the page', true),
      tool('3', 'update_plan', 'Updating the plan', true),
      tool('4', 'list_voices', 'Listing the voices', true),
      tool('5', 'mcp__figma__get_file', 'figma: get_file', true),
      tool('6', 'export_film', 'Exporting the MP4', true),
    ] as Extract<ChatItem, { kind: 'tool' }>[];
    expect(turnLine(run)).toBe('browsed the web · exported the film · 2 other steps');
  });

  it('counts the same tool failing in a row since the person last spoke', () => {
    const items: ChatItem[] = [
      tool('0', 'check', 'Checking the film', false),
      { kind: 'user', text: 'Again', marks: [] },
      tool('1', 'check', 'Checking the film', false),
      tool('2', 'edit_file', 'Editing film.tsx', true),
      tool('3', 'check', 'Checking the film', false),
      tool('4', 'check', 'Checking the film', false),
    ];
    expect(failingRun(items)).toEqual({ name: 'check', times: 2 });
    expect(failingRun([...items, tool('5', 'check', 'Checking the film', true)])).toBeNull();
  });
});

describe('what a turn changed', () => {
  const before: FilmInfo = {
    seconds: 7,
    width: 1920,
    height: 1080,
    fps: 30,
    layers: [{ id: 'logo', x: 0, y: 0, w: 100, h: 100, z: 0 }],
    sounds: [],
    captions: false,
    voice: null,
    narration: [],
    speech: {},
    scenes: [
      { id: 'intro', start: 0, duration: 4, layers: [{ id: 'title', x: 0, y: 0, w: 1920, h: 200, z: 0 }], lines: [{ id: 'l1', text: 'Hello', start: 0, end: 4 }] },
      { id: 'outro', start: 4, duration: 3, layers: [], lines: [] },
    ],
  };
  const after: FilmInfo = {
    ...before,
    seconds: 8,
    scenes: [
      {
        id: 'intro',
        start: 0,
        duration: 5,
        layers: [
          { id: 'title', x: 0, y: 100, w: 1920, h: 200, z: 0 },
          { id: 'subtitle', x: 0, y: 400, w: 1920, h: 100, z: 1 },
        ],
        lines: [{ id: 'l1', text: 'Hello there', start: 0, end: 4 }],
      },
      { id: 'end', start: 5, duration: 3, layers: [], lines: [] },
    ],
  };

  it('names each scene, layer and line added, changed or removed', () => {
    const changes = filmChanges(before, after);
    expect(changes.map((c) => `${c.change} ${changeKey(c.ref)}`).sort()).toEqual(
      [
        'changed scene:intro::',
        'changed layer:intro:title:',
        'added layer:intro:subtitle:',
        'changed line:intro::l1',
        'added scene:end::',
        'removed scene:outro::',
      ].sort(),
    );
    expect(changeLine(changes)).toBe('3 scenes · 2 layers · 1 line');
    expect(filmChanges(before, before)).toEqual([]);
  });
});

describe('the question waiting for its answer', () => {
  const asked: ChatItem = {
    kind: 'tool',
    id: 'call-7',
    name: 'ask_person',
    summary: 'Asking you',
    ask: { question: 'Which look?', options: ['Calm', 'Bold'] },
    result: { ok: true, text: 'Asked.' },
  };
  const said: ChatItem = { kind: 'assistant', text: 'I will wait for your choice.' };

  it('stays open whatever the agent says or does after asking, and after the conversation is read back', () => {
    const items: ChatItem[] = [{ kind: 'user', text: 'Make it', marks: [] }, asked, said, tool('8', 'read_file', 'Reading film.tsx', true), said];
    expect(openQuestion(items)?.id).toBe('call-7');
    // An outside agent's conversation is kept in .oms/agent.json and read back as it was written.
    expect(openQuestion(JSON.parse(JSON.stringify(items)))?.id).toBe('call-7');
    expect(openQuestion([...items, { kind: 'notice', text: 'The model failed.', error: true }])?.id).toBe('call-7');
  });

  it('closes once the person answers, the turn is stopped, or the agent is reset', () => {
    expect(openQuestion([asked, said, { kind: 'user', text: 'Calm', marks: [] }])).toBeUndefined();
    expect(openQuestion([asked, said, { kind: 'notice', text: 'Stopped.', error: false }])).toBeUndefined();
    expect(openQuestion([asked, said, { kind: 'turn', before: null, outcome: 'stopped' }])).toBeUndefined();
    expect(openQuestion([{ ...asked, result: { ok: false, text: 'Stopped.' } }])).toBeUndefined();
    expect(openQuestion([])).toBeUndefined();
    expect(openQuestion([asked, said, { kind: 'marker', marker: 'reset', text: 'Started afresh.' }])).toBeUndefined();
    expect(openQuestion([asked, said, { kind: 'marker', marker: 'switched', text: 'Now talking to Codex.' }])?.id).toBe('call-7');
  });

  it('is the last question asked, and reads an item written before questions were known', () => {
    const later = { ...asked, id: 'call-9' } as ChatItem;
    expect(openQuestion([asked, said, later])?.id).toBe('call-9');
    expect(openQuestion([tool('1', 'ask_person', 'Asking you'), said])).toBeUndefined();
  });
});

describe('what the person sent, for the composer’s ↑ and ↓', () => {
  it('gives their words oldest first, each once where they repeat in a row, and none of a message of marks alone', () => {
    const user = (text: string, steered?: true): ChatItem => ({ kind: 'user', text, marks: [], ...(steered ? { steered } : {}) });
    expect(
      sentMessages([user('Make a film'), { kind: 'assistant', text: 'Done.' }, user(' Bolder '), user('Bolder'), user(''), user('Slower', true), user('Bolder')]),
    ).toEqual(['Make a film', 'Bolder', 'Slower', 'Bolder']);
  });
});

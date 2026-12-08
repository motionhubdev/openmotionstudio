# The agent harness

> **Status:** Plan · **Updated:** 2026-12-08

How every agent the Studio drives (its built-in agent and the person's own coding agents) runs behind one turn
pipeline with the same habits, while each keeps what it does best, and the order in which that is built.

## Conclusion

- **The Studio keeps one contract for every agent**: its tools, the panel's events, approvals and questions,
  checkpoints and the turn's account, and the project's state in `.oms/`. Each agent joins it through an adapter.
- **The built-in agent stays on the Studio's own loop** ([ADR 0039](../adr/0039-the-built-in-agent-runs-on-the-studios-own-loop.md)).
  No agent framework is embedded; the loop gains a step hook, steer, still pruning, compaction and plans.
- **Every agent can run commands, in a sandbox, and asks beyond it**: the built-in agent through a `shell` tool of the
  Studio's (ADR 0037), Claude Code through its `Bash` asking on the Studio's card (ADR 0038), Codex and ACP agents as
  today.
- **Every agent honours the project's `AGENTS.md`**, and only the Studio's settings otherwise: the person's global
  instructions, skills, hooks and other MCP servers stay out ([ADR 0008](../adr/0008-the-persons-own-coding-agent.md)).
- **An agent's native plan, compaction and session are used, not rebuilt**; the Studio translates them into its events.

This replaces the plans proposed in pull requests #102 (project continuity) and #104 (agent harness). The Blender
work from #102 is [Blender and live 3D](blender-and-live-3d.md).

## Decisions behind this plan

| Question | Decision |
| --- | --- |
| Embed an agent framework (pi, the AI SDK, the OpenAI Agents SDK, Mastra…)? | No, not now. See [When to revisit the built-in loop](#when-to-revisit-the-built-in-loop) |
| Does the built-in agent get a shell? | Yes: sandboxed, and anything beyond the sandbox asks (ADR 0037) |
| Does Claude Code get `Bash`? | Yes, asking through the Studio's card (ADR 0038) |
| Does an agent read the project's `AGENTS.md`? | Yes, the project root's only, after the film skill, whose rules hold over it (ADR 0026) |
| The person's global agent configuration? | Off, as ADR 0008 decided. Turned off where the agent allows it; where it does not, documented as a known difference. Never by moving the agent's home, which would move the person's sign-in |
| Compatibility with files from earlier releases | None needed (CLAUDE.md's stage rule): old files are left in place, unread |

## Where it is today

| | Built-in | Claude Code | Codex | ACP (Kimi, Gemini, Antigravity) |
| --- | --- | --- | --- | --- |
| Loop | `loop.ts`; Anthropic Messages (`model.ts`) and Chat Completions (`openai.ts`) | `claude -p` stream-json | `codex app-server` | ACP JSON-RPC |
| Commands | none | `Bash` in its sandbox, cards beyond it (ADR 0038); `CLAUDE_TOOLS` otherwise reads, writes and has `TodoWrite`, planning only | in its sandbox, cards beyond it | its own shell, cards through `session/request_permission` |
| Steer | yes, at the next step | yes | no | no |
| Native plan | `update_plan`, emitted as `plan` | `TodoWrite` in `--tools`, unasked, as `plan`; it is planning only, writing and running nothing | `turn/plan/updated` as `plan`, its explanation the goal | `plan` as `plan` |
| Context | `context` after each call: its input with the cache, the window from the catalogue; the last one decides compaction at the next turn's start | `context` at each `result`: the last call's input with the cache, the window from `modelUsage` | `context` from `thread/tokenUsage/updated` (`last.inputTokens`, cached included; `modelContextWindow`) | none: ACP's usage is unstable |
| Compaction | at a turn's start past 75% of the window, a summary in place of all but the latest turn; old stills pruned from what is sent | native; `compact_boundary` as a `compacted` marker | native; a `contextCompaction` item as a `compacted` marker | the agent's own, not reported |
| Compress (on request) | the same summary, keeping the latest turn | not offered: its `/compact` would pass `--disable-slash-commands` | `thread/compact/start` | the agent's own `/compact`, only where its session lists it; the divider the Studio's |
| Person's configuration | none read | off (`--setting-sources ''`, `--strict-mcp-config`) | MCP, apps and plugins off; global instructions and skills still apply | the agent's own files apply; trust files noticed |

- Every agent runs behind `AgentSession` (`harness.ts`), one adapter each: `builtin.ts`, `claude.ts`, `codex.ts`,
  `acp.ts`. The workspace keeps one session per open project, and both turn paths (the built-in `sendMessage` handler
  and `outsideTurn`) end in `finishTurn`, where a finished turn stays finished whatever fails after it.
- Steer is asked of the session's `caps.steer`, true for the built-in agent and Claude Code; the renderer follows
  `steerAgent`'s answer rather than the agent's name. Compress is offered by `caps.compact`, which the renderer reads
  as `Agents.compact`, and runs through `compactConversation` as a turn with no message, ended by `finishTurn`.
- Each outside agent's module translates its own plan, context and compaction into `plan`, `context` and `marker`
  (`claude.ts`, `codex.ts`, `acp.ts`), pinned by recorded transcripts written from the vendors' published protocols,
  not yet captured from the agents themselves.
- The built-in agent keeps every still in `.oms/native-session.json` and sends the latest three (`KEEP_STILLS`); older ones
  go as a line naming them.
- The conversation the person sees is the panel's items in `.oms/agent.json` for every agent, kept across a switch of
  agent with a `switched` marker; a native session (a thread, the built-in `.oms/native-session.json`) is replaceable state
  (ADR 0040).

## Target design

### One turn pipeline, one session interface

- **`finishTurn`** (M0) is the one place a turn ends, for every agent: the checkpoint, motionhub files put back, the
  usage log, the `end` event, the notification and the panel's items saved. Each phase that fails is logged with its
  name and reported as itself; a finished run stays finished.
- **`AgentSession`** (M1) is implemented by four adapters (built-in, Claude Code, Codex, ACP), so it is not an
  interface with one implementation. It opens or resumes the project's native session, runs a turn into an event
  sink, steers when it can, compacts on request when it can, and closes. `AgentCaps` holds the capabilities something
  branches on, `steer` and `compact`, and grows only when a caller needs a field.
- The binding in `.oms/agent.json` holds the agent, its native session and the relayed MCP set it was opened with, so
  a changed set reopens the session (`session/resume` or `session/load` for ACP).

### Events and the panel

`AgentEvent` and `ChatItem` (`shared/api.ts`) grow only by what the panel shows:

| Event | From | Shown as |
| --- | --- | --- |
| `plan`: a full snapshot (goal, steps `pending`, `active`, `done`, `blocked`, `skipped`), with a revision | ACP `plan`, Codex `turn/plan/updated`, Claude Code `TodoWrite`, the built-in `update_plan` | a compact card while the turn runs, folded into the turn after |
| `context`: tokens used and the window | the built-in agent, Codex token usage, Claude Code's `result` (for a turn stopped before it, its last call, in the window the last `result` said) | a meter in the panel's head; Compress beside it, where the agent compacts on request |
| `marker`: compacted, recovered, switched, reset | the pipeline and adapters | a divider in the conversation |

A plan snapshot replaces the visible plan whole; a turn has one source of plans. Words steered into a turn are a
`user` item marked `steered`: they show where they were sent, and the turn they join keeps its one plan, its work and
its Undo (`turnStart` in `shared/api.ts`). The activity row is derived from real
events (the words streaming, the call under way, the plan's step under way), not from a phase an agent reports; a turn
with no plan shows no checklist. A question
is pending by its id until answered, stopped or reset, whatever follows it.

### Continuity across agents

- The panel's items are the conversation the person sees, for every agent; a native session is replaceable state
  (built, [ADR 0040](../adr/0040-the-visible-conversation-is-the-projects-and-a-native-session-is-replaceable.md)).
  The items are kept in `.oms/agent.json` beside the agent and an outside agent's thread, folded from the events by
  `applyEvent` and saved when a turn starts and in `finishTurn`; the built-in agent's native session is
  `.oms/native-session.json` (`NATIVE_SESSION`), an earlier release's `.oms/session.json` never read or written, and
  `transcript()` is gone. A switch of agent keeps the items, adds a `switched` marker ("Now
  talking to Codex.") and leaves the new agent with no native session: no thread, an empty `native-session.json`. Switching
  back opens a new native session too; none is kept per agent.
- **Reset (built)** replaced New conversation and past conversations: one channel (`resetConversation`) keeps every
  item, adds one `reset` marker ("Started afresh: the agent no longer remembers what is above.", none after another
  reset) and clears the native session for every agent alike, as a switch does: no thread, an empty
  `native-session.json`, `state.session` closed. What pended on that session goes with it: an open question
  (`openQuestion` stops at a `reset` marker), the last turn's Undo, and the MCP tools and commands the person allowed
  for the session. It cannot run during a turn. The items after the last `reset` marker are the conversation that
  counts for a handoff (`handoffFor`): the next message after a reset opens a new native session with no handoff and no
  `recovered` marker, while a switch after a reset with turns after it hands over those turns only. Compress on a
  session opened new after a reset says there is nothing to compact yet. The archives an earlier release wrote in
  `.oms/conversations/<ms>.json` are left on disk and no longer read.
- When a native session is gone, or the person switches agent, the next turn opens a new session and gives it a
  bounded handoff built from the project, not from a vendor's transcript: `film.md`, the latest request, the current
  plan, open questions and the paths of current artifacts. A `marker` says what was handed over.
- **The handoff (built)**: `handoff()` in `film/film.ts`, beside the skill and `AGENTS.md`. At most 8 KB of text
  (`HANDOFF_CHARS`, AGENTS.md's share, about 2,000 tokens) since it goes with the first message of every new session:
  `film.md`'s first 3.5 KB (never through a symbolic link), the person's latest request before this message, the last
  `plan` item, the question this message answers (`openQuestion`, `shared/api.ts`, the panel's own rule), and the
  paths of the film, the latest MP4 exported while the project is open and the assets the film uses. Each part has a
  share, so none crowds out another. It is a text of its own before the person's words, tagged `<handoff>`, in what
  is sent to the agent only: the person's item in `.oms/agent.json` holds their words alone.
- **When it is given**: the workspace offers it (`Opening.handoff`) whenever the panel's items (`.oms/agent.json`) hold a turn of the person's, and an adapter uses it only when it opens a new native
  session: Claude Code with a new session id, or when `--resume` fails (`No conversation found with session ID` on
  stderr; the turn starts a new session and goes on in it, its id kept for `.oms/agent.json`); Codex when
  `thread/resume` fails or there is no thread; an ACP agent when its session cannot be resumed or loaded; the built-in
  agent when `.oms/native-session.json` is empty. A resumed session gets nothing. Where a session was lost, the adapter adds a
  `recovered` marker ("<agent> started a new session; it was given the film, the latest request and the plan.");
  after a switch of agent the switch's own marker stands alone.
- A durable timeline file beside the panel's items is not built until a slice needs what the items cannot hold.

### The built-in agent

[ADR 0039](../adr/0039-the-built-in-agent-runs-on-the-studios-own-loop.md) is its contract. What it gains:

| Capability | How |
| --- | --- |
| A step hook (built) | `runTurn` calls a function before each model call with the conversation; steer, pruning and compaction use it |
| Steer (built) | a message sent while a turn runs joins at the next step |
| Still pruning (built) | older stills in tool results become a short placeholder, keeping the latest three |
| Anthropic context management | on `api.anthropic.com`, the API clears old tool results past a threshold |
| Compaction (built) | at a turn's first step, when the last call read 75% of the catalogue's window or more (none without a window), a model call summarises all but the latest finished turn and the new message, and the summary takes their place in the native session (`.oms/native-session.json`), the panel's items untouched; cut only at a message of the person's, so tool calls stay with their results; a failed summary changes nothing and is said at the turn's end, beside the turn's own notice (logged, and an `unsaved` line of the end) when it has one; its usage counts in the turn's; a `compacted` marker. Compress does the same between turns, keeping the latest turn |
| `reasoning_content` | Chat Completions reasoning returned where a provider requires it |
| `update_plan` (built) | a Studio tool emitting `plan` |
| `context` (built) | after each model call: its input and cache tokens, the window from the catalogue; the last one, against the window, decides compaction |
| `shell` | ADR 0037 |
| `AGENTS.md` | read each turn, size-capped, not through a symbolic link |

### The person's own agents

- **Claude Code**: `Bash` and the permission prompt tool on the Studio's MCP server (ADR 0038); `TodoWrite` added
  and translated to `plan`; the project's `AGENTS.md` appended to its system prompt, since it reads `CLAUDE.md` only.
- **Codex**: the person's global instructions and skills turned off for the session where the app-server allows;
  `turn/plan/updated` translated.
- **ACP**: the relayed MCP set reopens the session; `plan` translated. What each agent reads of its own configuration
  is listed per plugin, since ACP has no common switch.
- **Approvals**: a command that runs outside a sandbox is allowed once or denied, never for the session, for every
  agent. "For this session" is offered only for the built-in agent's network access inside its sandbox, by program,
  and never for a program that runs code it is given (a shell, an interpreter, a package or build runner).

## Execution plan

Each step is a pull request through the real panel in English and Chinese, with the gate before every push. Branches
named are the ones under way.

### Phase 1, independent (in parallel)

| Item | Branch |
| --- | --- |
| `.oms/` without migrating `.motion-studio/` (replaces #103) | `claude/sleepy-babbage-jtly0c` |
| Questions pending by id | `claude/m0-question-id` |
| `finishTurn`: a finished turn stays finished | `claude/m0-finalise` |
| An MCP server turned on mid-conversation reaches ACP | `claude/m0-acp-mcp-reopen` |
| `.glb` as a film asset | `claude/m0-glb-asset` |
| `reasoning_content`; Anthropic context management | `claude/builtin-protocol-fixes` |
| History in content-addressed blobs (ADR 0036) | `claude/history-blobs` |
| The built-in agent's `shell` (ADR 0037) | `claude/builtin-shell` |
| Claude Code's `Bash` through the Studio (ADR 0038) | `claude/claude-code-bash` |
| `AGENTS.md` for every agent | `claude/agents-md` |
| Codex isolated from the person's global configuration | `claude/codex-isolation` |
| This plan and ADR 0039 | `claude/agent-harness-plan` |

Merge order, fewest conflicts first: `.oms/`, docs, GLB, History, protocol fixes, Codex, `finishTurn`, question ids,
ACP reopen, `AGENTS.md`, the built-in shell, Claude Code's `Bash`.

### Phase 2: M1, after phase 1

Built: `AgentSession`, `AgentCaps` (`steer` alone) and `TurnOutcome` in `harness.ts`, with four adapters moved from
`workspace.ts` into each agent's module: `BuiltInAdapter` (`builtin.ts`, beside the loop), `ClaudeAdapter`,
`CodexAdapter` and `AcpAdapter`. The three outside adapters also implement `OutsideSession.open(opening)`, which opens
or resumes the native session before a turn as the workspace did: Claude Code started again, resumed, on a changed
setting, skill or relayed set; ACP reopened on a changed MCP set, with its notice; Codex's `config/read` and model
list. The workspace keeps one `session` per project in place of `claude`, `codex` and `acp`, both turn paths end in
`finishTurn`, which now works out the turn's usage from the session's `spent`, and `steerAgent` asks `caps.steer`.
The Studio's tools are built once (`studioTools`) for both paths.

The two turn paths stay two: the built-in agent writes through the Studio's tools in-process, each write recorded as
it happens, keeps its conversation as the protocol's messages in `.oms/native-session.json` and offers the person's MCP tools
to the model itself, while an outside agent needs the Studio's MCP server, its session opened, the project's files
noted before the turn and its panel items kept. One path would branch on each of these lines. M1 made the built-in
adapter for each turn; since phase 3 gave it steer, it is kept for the project as the others are, and its own `open`
gives it each turn's conversation, call and tools.

Recorded protocol lines per agent as test fixtures (a plain turn, a question with trailing text, an approval allowed
and denied, Stop mid-tool) are written on their own branches, one per agent. Nothing on disk or on screen changed.

### Phase 3: M2 and the built-in agent's gains, after M1, in parallel

- **M2**: `plan`, `context` and `marker`; the native plan translations; the plan card and the context meter; the
  activity row from real events. Built on `claude/m2-panel`: the events, the `plan` and `marker` items `applyEvent`
  keeps (one plan per turn, its last snapshot, in `.oms/agent.json`), the plan card while a turn
  runs and folded after, the context meter in the panel's head without Compress, the divider, the activity row, and the
  `phase` event deleted with every place that emitted it. The native translations are `claude/m2-native`'s; the
  built-in agent's `update_plan` and its `context` are `claude/builtin-steps`'s.
- **Built-in** (`claude/builtin-steps`): built. `runTurn` takes a step hook (`Turn.step`), called before each model
  call and once more when the model ends its turn, so a message sent during its last call is answered. The built-in
  adapter is kept for the project in `state.session`, opened for each turn with its conversation, call and tools,
  and says `caps.steer`; its hook joins steered words (after the last tool results, or as a message of their own)
  and saves them, and prunes all but the latest three stills from what is sent. Words that arrive after the last
  step (a Stop, a refusal) are kept in the conversation unanswered. `update_plan` emits `plan`, revision rising
  from 1 in the turn, and shows no step row of its own; `context` follows each call. Next: compaction on the same hook.

### Phase 4: continuity, after M2

- **One visible conversation** (`claude/one-conversation`): built. The panel's items in `.oms/agent.json` for every
  agent, kept across a switch with a `switched` marker; the new agent starts with no native session (ADR 0040).
- **The handoff** (`claude/handoff`): built, as [Continuity across agents](#continuity-across-agents) says, with each
  adapter's lost session pinned by its recorded-protocol fixtures (`claude-lost-session.jsonl`,
  `codex-lost-thread.jsonl`, fake-acp's lost `GONE` session), written from the vendors' docs, not captured. New
  conversation now also ends the project's agent process, so Claude Code does not go on in the session it cleared.
- **Compaction** (`claude/compaction`): built. The built-in agent compacts at a turn's first step on its step hook.
  The threshold is 75% of the window (`COMPACT_AT`): what the turn about to run needs (the message with its stills, a
  film read whole, a few checks) and the summary call itself, which reads the conversation once more and writes a few
  thousand tokens, still fit, 50k tokens of a 200k window and 8k of a 32k one. Kept as it was: the latest finished turn
  and the new message, so the model still has the exchange it is answering in its own words; the rest becomes the
  summary, which the model writes on the turn's own system prompt (the prompt cache holds) and is asked to keep paths,
  names, times and what is open. Compress is a capability (`AgentCaps.compact`, `Agents.compact` for the renderer) and
  one channel (`compactConversation`): the built-in agent keeps the latest turn; Codex `thread/compact/start`; an ACP
  agent only where it lists a `compact` command. Claude Code is not offered it: `claudeArgs` passes
  `--disable-slash-commands` to keep the person's own commands out (ADR 0008), and "all skills and commands" may take
  `/compact` with it, which would then reach the model as words, a turn billed for nothing. Its own compaction still
  shows as the divider. A capture that offers it later should check that `claude -p --input-format stream-json` with
  `--disable-slash-commands` answers a `/compact` message with a `system` `compact_boundary` (`compact_metadata.trigger`
  `manual`) and a `success` result, and makes no model call that answers the words. The marker is an event, and
  joins the panel's items through `applyEvent`; only the native session is compacted. A compacted session still holds
  its summary and kept turns, so it never reads as lost and brings no handoff; Compress on a session opened new for it
  (none before, or the one before lost) says there is nothing to compact yet, its handoff waiting for the next message.
- **Not verified live**: Codex's compaction on request is pinned by a transcript written from its published protocol
  (`ThreadCompactStart` and the app-server's own compaction tests), not captured. An ACP agent's `compact` command is
  learned from its session, so Compress appears for it only once the panel reads the agents again after a session
  opened (opening the project, closing Models).
- **A reset that keeps the visible history (built)** replaced New conversation, as Continuity across agents says.

### Phase 5: Blender, after M1 and GLB

[Blender and live 3D](blender-and-live-3d.md): GLB readiness, scene ownership, render jobs, final verification.
Final verification is built: `verify_film`, a tool for every agent, its result kept in `.oms/verified.json` against
the film's content revision (ADR 0043).

## When to revisit the built-in loop

Embedding a framework is reconsidered when any of these holds: a third wire protocol is needed (OpenAI's Responses API,
Gemini's native API, a signed cloud endpoint); provider quirks in `openai.ts` keep growing (three fixes like
`reasoning_content` in a quarter); or a framework's feature would cost more to write than to adopt.

Findings from the review of 2026-12-07, from the packages' code, not yet run:

- **AI SDK** (`ai` 7.x, Apache-2.0, three dependencies): its Anthropic provider covers server-side fallbacks, effort,
  prompt caching, thinking signatures and context management; `prepareStep` fits the step hook. But its
  OpenAI-compatible provider serialises an image in a tool result into the tool message's text unless multi-part tool
  content is turned on, where `openai.ts` sends the still as a user message; and a model named by a string goes
  through Vercel's gateway. A spike would check both.
- **pi** (`@earendil-works/pi-agent-core` 1.x, MIT): the core has steering but no compaction; compaction, sessions and
  settings are in `pi-coding-agent` (28 MB unpacked, with a terminal UI and its own MCP client). `pi-ai` falls back to
  keys from the environment and the home directory, and carries Bedrock and OAuth code.
- **OpenAI Agents SDK** (0.x), **Mastra**, **LangGraph**, **Google ADK**, **VoltAgent**, **Strands**: pre-1.0,
  vendor-first or a framework far larger than the loop it would replace.

Once M1 lands, the built-in agent's loop is behind one adapter, so a later change replaces one file and the format of
`.oms/native-session.json`.

## Risks

- **Sandboxes differ by platform.** Where the built-in agent has no sandbox, every command asks and says so (ADR 0037).
- **Agents change their protocols.** Recorded fixtures per `minVersion`, and capability checks over version checks.
- **An imported film file can carry an `AGENTS.md`.** It reaches the agent as the project's instructions; the film
  skill's rules hold over it, writes stay inside the project and commands ask beyond the sandbox.
- **Parallel branches touch `workspace.ts`.** Merged in the order above, each rebased and gated.

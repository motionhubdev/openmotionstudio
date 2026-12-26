# The agent harness

> **Status:** Current · **Updated:** 2026-12-26

How every agent the Studio drives (its built-in agent and the person's own coding agents) runs behind one turn
pipeline with the same habits, while each keeps what it does best.

## Conclusion

- **One contract for every agent**: the Studio's tools, the panel's events, approvals and questions, checkpoints and
  the turn's account, and the project's state in `.oms/`. Each agent joins it through an adapter behind
  `AgentSession` (`agent/external.ts`): `builtin.ts`, `claude.ts`, `codex.ts`, `acp.ts`.
- **One place a turn ends**: `finishTurn`, for both turn paths; a finished turn stays finished whatever fails after it.
- **The built-in agent runs on the Studio's own loop** ([ADR 0039](../adr/0039-the-built-in-agent-runs-on-the-studios-own-loop.md)),
  with a step hook that carries steer, still pruning, compaction and its plan. No agent framework is embedded. The loop
  is a package of its own, `@motionhub/harness` ([ADR 0070](../adr/0070-the-agent-loop-is-a-package-other-products-share.md));
  `agent/loop.ts` gives it the Studio's tools, events and words.
- **[Built-in actions](slash-skills.md)** narrow Studio's tool dispatch for a task, whether selected explicitly or through `read_command`. That restriction includes Studio's third-party relay but not a coding agent's independent file or shell access.
- **Outside a restricted action, agents other than DeepSeek Harness can run shell commands in a sandbox and ask beyond it**: the built-in agent through its `shell`
  ([ADR 0037](../adr/0037-the-built-in-agent-runs-commands-in-a-sandbox-and-asks-beyond-it.md)), Claude Code through
  its `Bash` asking on the Studio's card ([ADR 0038](../adr/0038-claude-code-asks-through-the-studio-and-has-a-shell.md)), Codex and ACP
  agents through their own sandboxes and the Studio's cards.
- **Every agent writes its working files in `.oms/scratch/`**, the one folder of the Studio's state an agent writes:
  `projectPath` lets it through for every agent's file writes and approvals, the built-in shell opens it again after
  keeping `.oms/` (a later Seatbelt rule, a later bubblewrap bind), and Claude Code's sandbox, which cannot, keeps
  `.oms/`'s other entries instead, those there and every name the Studio writes (`STATE_ENTRIES`, which a test holds
  to the code). The Studio makes it, and never opens it where it or `.oms` is a symbolic link, since a bind follows a
  link; an outside agent's write reached through any link in the project is refused (`placeIn`). History keeps no
  checkpoint of it.
- **Every agent honours the project's `AGENTS.md`**, and only the Studio's settings otherwise, as far as the agent
  allows ([ADR 0008](../adr/0008-the-persons-own-coding-agent.md)).
- **An agent's native plan, compaction and session are used, not rebuilt**: each is translated into the panel's
  `plan`, `context` and `marker` events.
- **The conversation the person sees is the project's**, in `.oms/agent.json`, kept across a switch of agent and a
  reset; a native session is replaceable state, and a new one is given a bounded handoff
  ([ADR 0040](../adr/0040-the-visible-conversation-is-the-projects-and-a-native-session-is-replaceable.md)).

## Each agent

| | Built-in | Claude Code | Codex | ACP (Kimi, Gemini, Antigravity, Grok, DeepSeek Harness) |
| --- | --- | --- | --- | --- |
| Loop | `packages/harness`: `loop.ts`; Anthropic Messages (`messages.ts`) and Chat Completions (`chat.ts`) | `claude -p` stream-json | `codex app-server` | ACP JSON-RPC |
| Commands | `shell`, in the OS sandbox, cards beyond it (ADR 0037) | `Bash` in its sandbox, cards beyond it (ADR 0038); `CLAUDE_TOOLS` otherwise reads, writes and has `TodoWrite` | in its sandbox, cards beyond it | its own shell (not exposed for DeepSeek Harness), cards through `session/request_permission` |
| Add to this turn (text only) | at the next step | another user line | `turn/steer` on a supported active turn | not offered |
| Stop | the turn's signal, at the next step | stream-json's `interrupt` `control_request`: the turn ends with its `result` and the process goes on; ended after 5 s without one | `turn/interrupt` | `session/cancel` |
| Native plan | `update_plan` | `TodoWrite`, unasked | `turn/plan/updated` | `plan` |
| Context | after each model call: its input with the cache, the window from the catalogue | at each `result`: the last call's input with the cache, the window from `modelUsage` | `thread/tokenUsage/updated` | none: ACP's usage is unstable |
| Compaction | at a turn's start, or inside a long one, past 75% of the window; old stills pruned from what is sent | native; `compact_boundary` as a divider | native; a `contextCompaction` item as a divider | the agent's own, not reported |
| Compress (on request) | the same summary, keeping the latest turn | not offered: `--disable-slash-commands` may take `/compact` with it | `thread/compact/start` | the agent's own `/compact`, only where its session lists it |
| Person's configuration | none read | off (`--setting-sources ''`, `--strict-mcp-config`) | hooks, notify, memories, skills list, apps, plugins and MCP servers off (`ISOLATION`); global `AGENTS.md` and rules have no switch | the agent's own files apply; trust files noticed; see [DeepSeek Harness](#deepseek-harness-desktop) for desktop settings |

**Queue message** and **Stop and send** work with every agent. They run in the Studio, not in the protocols above
([ADR 0069](../adr/0069-the-studio-queues-messages-by-project.md)). The first is the default during a turn; the
second puts a new message first and waits for the current turn to settle. They do not require native steering.

### Codex corrections

For **Add to this turn**, send only text with the current thread and the `expectedTurnId` returned by `turn/start`.
The reply must name that turn. A turn still starting, already ended or stopped, or being compacted cannot take the
message. A definite refusal can leave the message for a separate turn; a missing method disables steering for that
session. A lost connection, unexpected error or mismatched acknowledgement leaves delivery uncertain: report it and
let the person check the conversation rather than sending the text twice. A completion event can arrive before the
reply: settle outstanding deliveries before finishing the turn.

### DeepSeek Harness Desktop

On Windows and macOS, `agent/dsh` starts the desktop app's ACP runtime, not a standalone `dsh` on `PATH` or the
person's open desktop session. A temporary configuration brings in supported desktop model providers
(`llm-pi-ai`, including Kimi) and the Codex subscription plugin when enabled. DSH resolves credentials.
The model menu shows what the ACP session advertises, not a guarantee of access or remaining quota.

Harness Desktop can steer a queued message into a running turn in its own UI. Its ACP server (verified with
0.3.0-rc.1) exposes no steering request and rejects a second prompt while the first is running. In the Studio,
**Stop and send** interrupts the turn; it is not the native Harness action.

The Studio does not import the desktop skill catalogue or its MCP connections. It disables filesystem skill
discovery, upstream skills, the skill tool and generic MCP resource browsing for this run. A temporary DSH host
plugin limits the model's tools to `read`, `edit`, `write`, `glob`, `grep`, `read_image`, `apply_patch` and the MCP
tools supplied by the Studio, including servers enabled there. The Studio still sends the film instructions via ACP.

This tool list is not a filesystem sandbox. DSH performs its own file operations rather than using ACP's client
file service. Only permission requests it sends to the Studio can appear on Studio approval cards.

### Grok CLI

The Grok plugin starts `grok agent --no-leader stdio` (or the unified `agent` binary in the same directory).
Sign in with `grok login` before using it. Version 2.0.21 was tested on Windows.

- A native `_x.ai/ask_user_question` request stays open while the person answers in the panel. The RPC result
  maps each question text to the selected labels or typed answer. Stop and turn completion cancel pending requests.
- The Studio's `ask_person` still ends a turn. The ACP adapter unwraps `MCPTool.tool_input` and ignores tool
  discovery when identifying calls. The answer comes in the next message.
- For requested image and video generation, Grok uses its account's GenerateImage and GenerateVideo tools.
  Its session alone has `import_grok_media`, which takes the output basename from this project's Grok asset cache,
  checks dimensions and video duration, and copies the file into `media/` without overwriting existing assets.

After building in `apps/desktop`, run `node scripts/test-grok.mjs` for the live question tests.
This uses the signed-in account. Add `--media` to spend generation credits on one image and one short video.
To test imports separately, set `OMS_GROK_FIXTURE` to a directory containing `boat.jpg` and `boat.mp4`
and run with `--only-media`.

## The turn pipeline

- **`finishTurn`** is the one place a turn ends, for every agent: the checkpoint, motionhub files put back, the usage
  log, the `end` event and the panel's items saved. Each phase that fails is logged with its name and reported as
  itself; a finished run stays finished. Background notifications follow the project's task status rather than a
  particular agent's turn ([ADR 0068](../adr/0068-home-and-project-editors-have-separate-windows.md)).
- **`AgentSession`** opens or resumes the project's native session, runs a turn into an event sink, steers when it can,
  compacts on request when it can, and closes. `AgentCaps` holds what something branches on, `steer` and `compact`:
  the renderer reads `MessageQueueState.canSteer` and `Agents.compact`, never the agent's name. `steerAgent`
  still checks the active session when the message arrives.
- **The workspace keeps one session per open project** (`state.session`). The outside adapters also implement
  `OutsideSession.open(opening)`, which opens or resumes the native session before a turn: Claude Code started again,
  resumed, on a changed setting, skill or relayed set; an ACP agent reopened on a changed MCP set; Codex's
  `config/read` and model list. The built-in adapter's own `open` gives it each turn's conversation, call and tools.
- **Two turn paths stay two.** The built-in agent writes through the Studio's tools in-process, each write recorded as
  it happens, and offers the person's MCP tools to the model itself; an outside agent needs the Studio's MCP server,
  its session opened, the project's files noted before the turn. Both end in `finishTurn`, and the Studio's tools are
  built once (`studioTools`) for both.
- **The binding** in `.oms/agent.json` holds the agent, its native session and the relayed MCP set it was opened with,
  so a changed set reopens the session (`session/resume` or `session/load` for ACP).
- **A new project talks to the agent last chosen** (`settings.json` `lastAgent`, kept when the person switches agent in
  a project or creates one from Home's prompt), while it is installed and ready; else to the built-in agent. A project
  with an `agent.json` keeps its own. With no project open, `Agents.current` is that agent, so Home's prompt starts on it.
- **Finding the agents is shared and answered from the last finding** (`agentChecks` in `workspace.ts`): Home and every
  project's window read one check, a window opening is answered with it at once and, past 15 seconds, it is made again
  behind, every surface told (`onAgentsChanged`, sent as `settings:changed`) when it differs; the person's Check again
  waits for a new one (`agents(true)`). The models Codex and an ACP agent list are kept in `settings.json`
  (`agentModels`), shown at once and asked again behind them once while the app runs.

## Events and the panel

`AgentEvent` and `ChatItem` (`shared/api.ts`) grow only by what the panel shows:

| Event | From | Shown as |
| --- | --- | --- |
| `plan`: a full snapshot (title, steps `pending`, `active`, `done`, `blocked`, `skipped`), with a revision | ACP `plan`, Codex `turn/plan/updated`, Claude Code `TodoWrite`, the built-in `update_plan` | a compact card while the turn runs, folded into the turn after; one plan per turn, its last snapshot |
| `context`: tokens used and the window | the built-in agent, Codex token usage, Claude Code's `result` (for a turn ended before it, its last call, in the window the last `result` said) | a meter in the panel's head; Compress beside it where the agent compacts on request |
| `marker`: compacted, recovered, switched, reset | the pipeline and adapters | a divider in the conversation |

A plan snapshot replaces the visible plan whole. Words steered into a turn are a `user` item marked `steered`: the
turn keeps its one plan, its work and its Undo (`turnStart`). The activity row is derived from real events (the words
streaming, the call under way, the plan's step under way); a turn with no plan shows no checklist. A question is
pending by its id until answered, stopped or reset.

## Continuity across agents

- **The panel's items are the conversation**, in `.oms/agent.json`, folded from the events by `applyEvent`, saved when
  a turn starts and in `finishTurn`. A picture in them is an address: the main process keeps each picture whole in
  `.oms/pictures/` as its event passes (`pictures.ts`), the original a sent picture was shrunk from where it was;
  every picture an agent is sent is at most 1024 × 1536 as JPEG at quality 75, never enlarged, and a small marked
  box goes up close beside its frame
  ([ADR 0066](../adr/0066-the-conversation-keeps-every-picture-the-agent-is-sent-what-it-needs.md)). The built-in
  agent's native session is `.oms/native-session.json`
  (`NATIVE_SESSION`); an earlier release's `.oms/session.json` is never read or written.
- **A switch of agent** keeps the items, adds a `switched` marker ("Now talking to Codex.") and leaves the new agent
  with no native session. Switching back opens a new one too; none is kept per agent.
- **Reset** (`resetConversation`) keeps every item, adds one `reset` marker and clears the native session for every
  agent alike. What pended on that session goes with it: an open question, the last turn's Undo, and the MCP tools and
  commands allowed for the session. It cannot run during a turn. The items after the last `reset` are the conversation
  that counts for a handoff (`handoffFor`). The archives an earlier release wrote in `.oms/conversations/<ms>.json` are
  left on disk, unread.
- **Project memory**: the film skill asks agents to maintain `## Project memory` near the top of `film.md` on writable
  creative turns. Each regular message includes the section within the first 3.5 KB as reference data, even on a resumed
  thread. With no brief beyond a title, the Studio can instead provide a bounded text excerpt of the latest generated
  design and following feedback since reset, not a decision or an image attachment. It does not rewrite old projects.
- **The handoff** (`handoff()` in `film/film.ts`) is at most 8 KB (`HANDOFF_CHARS`): `film.md`'s first 3.5 KB (never
  through a symbolic link), the person's latest request, the last `plan`, the question this message answers
  (`openQuestion`), and the paths of the film, the latest MP4 exported while the project is open and the assets the
  film uses, each part with its own share. It goes tagged `<handoff>` before the person's words, to the agent only.
- **When it is given**: the workspace offers it whenever the panel's items hold a turn of the person's, and an adapter
  uses it only when it opens a new native session: Claude Code with a new session id or when `--resume` fails
  (`CLAUDE_LOST`), Codex when `thread/resume` fails or there is no thread, an ACP agent when its session cannot be
  resumed or loaded, the built-in agent when `.oms/native-session.json` is empty. A lost session adds a `recovered`
  marker; after a switch the switch's marker stands alone.

## The built-in agent

| Capability | How |
| --- | --- |
| Step hook | `runTurn` calls `Turn.step` before each model call and once more when the model ends its turn, so a message sent during its last call is answered |
| Steer | a correction joins at the next step, after the last tool results or as a message of its own, even if the model was writing its final reply; stopping can leave it unanswered |
| Still pruning | all but the latest three stills (`KEEP_PICTURES` in `packages/harness`) go as a line naming them; every still stays in `.oms/native-session.json` |
| Anthropic context management | `clear_tool_uses` past half the window (at most 200k tokens), keeping six tool uses and `ask_person` (`clearing` in `packages/harness`) |
| Compaction | at a turn's first step, when the last call read 75% of the window or more (`COMPACT_AT`), a summary takes the place of all but the latest finished turn and the new message in the native session, cut only at a message of the person's; later in a turn of six steps or more, of all but its last two steps and what the person asked (`stepCut`), or of the turns before a shorter one; a failed summary changes nothing and is said at the turn's end; a `compacted` marker. Compress does the same between turns |
| `reasoning_content` | a thinking model's reasoning on Chat Completions, kept and returned where the provider requires it (`chat.ts`) |
| `update_plan` | emits `plan`, its revision rising from 1 in the turn |
| Getting nowhere | five steps in a row in which every call failed (`MAX_FAILURES`), or two replies in a row cut at their length limit, end the turn and say so; a word from the person starts the count again. A cut reply's calls are not run |
| A stream that stops | a Chat Completions answer with neither a `finish_reason` nor `[DONE]` fails the turn (`AnswerLost`), so half an answer is never kept as a whole one |
| A reply that says nothing | is not kept in the conversation, since no server takes an empty message back |
| `<think>` in the text | thinking a server puts at the start of the reply's text is left out of the answer (`withoutThinking`) |
| `context` | after each model call |
| `shell` | ADR 0037 |
| `AGENTS.md` | read each turn after the film skill, its first 8 KB (`AGENTS_MD_BYTES`), never through a symbolic link (`film/film.ts`) |

## The person's own agents

- **Claude Code**: `Bash` and the permission prompt tool on the Studio's MCP server (ADR 0038); `TodoWrite` translated
  to `plan`; the project's `AGENTS.md` appended to its system prompt, since it reads `CLAUDE.md` only. Stop writes the
  `interrupt` `control_request`; the turn ends at the next `result`, counted from it. A message steered in that
  Claude Code had not yet taken in would run after that result as a turn of its own, so then the process is ended and
  the next message resumes the session. With no `result` within `STOP_MS` the process is ended, the turn counted from the calls it
  streamed, its cost unknown, and the next message resumes the session.
- **Codex**: the person's hooks, notify program, memories, skills list, apps and plugins switched off (`ISOLATION`),
  their MCP servers off by name; `turn/plan/updated` translated.
- **ACP**: the relayed MCP set reopens the session; `plan` translated. What each agent reads of its own configuration
  is listed per plugin, since ACP has no common switch.
- **Recorded protocol fixtures** pin each translation (`agent/__tests__/fixtures/`): a plain turn, a question, approvals
  allowed and denied, Stop mid-tool, plan and compaction, a lost session. They are written from the vendors' published
  protocols, not captured.

## Decisions

| Question | Decision |
| --- | --- |
| Embed an agent framework (pi, the AI SDK, the OpenAI Agents SDK, Mastra…)? | No, not now. See [When to revisit the built-in loop](#when-to-revisit-the-built-in-loop) |
| Does the built-in agent get a shell? | Yes: sandboxed, and anything beyond the sandbox asks (ADR 0037) |
| Does Claude Code get `Bash`? | Yes, asking through the Studio's card (ADR 0038), every command allowable for the session (ADR 0062) |
| Does an agent read the project's `AGENTS.md`? | Yes, the project root's only, after the film skill, whose rules hold over it (ADR 0026) |
| The person's global agent configuration? | Off, as ADR 0008 decided. Turned off where the agent allows it; where it does not, documented as a known difference. Never by moving the agent's home, which would move the person's sign-in |
| Compatibility with files from earlier releases | None (CLAUDE.md's stage rule): old files are left in place, unread |

## Not yet

- **Fixtures recorded from the real agents.** Every Claude Code, Codex and ACP transcript was written from published
  protocols. A capture should check in particular Claude Code's answer to the `interrupt` (the interrupted
  `tool_result`, the `result`'s subtype, whether its usage and cost are the turn's), its `/compact` under
  `--disable-slash-commands`, and Codex's `thread/compact/start`.
- **Compress for Claude Code**, once a capture shows `/compact` reaches Claude Code and not the model.
- **An ACP agent's `compact` command** is learned from its session, so Compress appears for it only once the panel reads
  the agents again after a session opened.
- **A durable timeline file** beside the panel's items, until a slice needs what the items cannot hold.

## When to revisit the built-in loop

Embedding a framework is reconsidered when any of these holds: a third wire protocol is needed (OpenAI's Responses API,
Gemini's native API, a signed cloud endpoint); provider quirks in `chat.ts` keep growing (three fixes like
`reasoning_content` in a quarter); or a framework's feature would cost more to write than to adopt.

Findings from the review of 2026-12-07, from the packages' code, not yet run:

- **AI SDK** (`ai` 7.x, Apache-2.0, three dependencies): its Anthropic provider covers server-side fallbacks, effort,
  prompt caching, thinking signatures and context management; `prepareStep` fits the step hook. But its
  OpenAI-compatible provider serialises an image in a tool result into the tool message's text unless multi-part tool
  content is turned on, where `chat.ts` sends the still as a user message; and a model named by a string goes
  through Vercel's gateway. A spike would check both.
- **pi** (`@earendil-works/pi-agent-core` 1.x, MIT): the core has steering but no compaction; compaction, sessions and
  settings are in `pi-coding-agent` (28 MB unpacked, with a terminal UI and its own MCP client). `pi-ai` falls back to
  keys from the environment and the home directory, and carries Bedrock and OAuth code.
- **OpenAI Agents SDK** (0.x), **Mastra**, **LangGraph**, **Google ADK**, **VoltAgent**, **Strands**: pre-1.0,
  vendor-first or a framework far larger than the loop it would replace.

The built-in agent's loop is behind one adapter, so a later change replaces one file and the format of
`.oms/native-session.json`.

## Risks

- **Sandboxes differ by platform.** Where the built-in agent has no sandbox, every command asks and says so (ADR 0037).
- **Agents change their protocols.** Recorded fixtures per `minVersion`, and capability checks over version checks.
- **An imported film file can carry an `AGENTS.md`.** It reaches the agent as the project's instructions; the film
  skill's rules hold over it, writes stay inside the project and commands ask beyond the sandbox.
- **Parallel branches touch `workspace.ts`.** Merged one at a time, each on the latest main and gated.

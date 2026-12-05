# The agent harness

> **Status:** Plan · **Updated:** 2026-12-05

How every agent the Studio drives (its built-in agent and the person's own coding agents) runs behind one harness with the same habits, while each keeps what it does best, and the order in which that is built.

## Conclusion

The Studio owns one contract, and each agent joins it through an adapter that declares what it can do.

- **The Studio's contract is the same for every agent**: the Studio tools, the panel's events, approvals and questions, checkpoints and the turn's account, and the project's state.
- **An adapter declares its capabilities** (`AgentCaps`), probed at run time where the protocol says them. The UI and the turn pipeline branch on capabilities, never on a protocol's name. Native capabilities come first; the Studio fills in only what an agent lacks.
- **The built-in agent is built on pi** (`@earendil-works/pi-ai` and `pi-agent-core`, MIT, embedded in the main process through its SDK). It keeps the Studio's tools, key store, model catalogue and on-disk state, and replaces the hand-written loop and the two protocol translations.
- **opencode and dsh are local agent plugins** on the Agent Client Protocol, found where their vendors install them, like Kimi Code and Gemini CLI. Neither is bundled.

The review behind this plan is on [pull request #102](https://github.com/motionhubdev/openmotionstudio/pull/102). Two decisions here need ADRs before their slices land: the built-in agent on pi (amending ADR 0003) and Claude Code asking through the Studio (amending ADR 0008).

## Where it is today

Four turn paths, each with its own wiring:

| | Built-in | Claude Code | Codex | ACP (Kimi, Gemini, Antigravity) |
| --- | --- | --- | --- | --- |
| Loop | `loop.ts`, Messages shape, Chat Completions translated by `openai.ts` | `claude -p` stream-json | `codex app-server` | ACP JSON-RPC |
| Commands | none | none (`CLAUDE_TOOLS` reads and writes only) | in its sandbox, cards beyond it | its own shell, cards through `session/request_permission` |
| Steer | no | yes | no | no |
| Native plan | none | `TodoWrite`, not translated | `turn/plan/updated`, not translated | `plan`, dropped |
| Compaction | none | native, but slash commands are off | native | the agent's own |
| Person's config | n/a | off (`--setting-sources ''`) | person's MCP, apps, plugins off | partly, through trust files |

- The built-in turn (`workspace.ts`, the `sendMessage` handler) and `outsideTurn` each wire the tool context, the MCP relay, the usage log, the checkpoint and the away notification. The `history.record` failure that reports a finished turn as failed exists in one of them only.
- Steer is gated on `protocol !== 'claude-stream'` (`workspace.ts`), not on what the agent can do.
- The built-in agent has no context limit: every still's image stays in `.oms/session.json` and in every request.

## Target design

### AgentSession and AgentCaps

A new module `main/agent/session.ts` holds the one interface every adapter implements. It has four implementations, so it is not an interface with one caller.

```ts
interface AgentCaps {
  resume: boolean;            // goes on with a native session across restarts
  steer: boolean;             // takes a message while a turn runs
  nativePlan: boolean;        // reports its own plan as snapshots
  nativeCompact: boolean;     // compacts its own context
  shell: 'none' | 'sandboxed' | 'approved';
  imagesIn: boolean;
  systemPrompt: boolean;      // appends the Studio's skill as a system prompt
  sessionApprovals: boolean;  // "for this session" is a real answer
  mcpTimeout?: number;        // seconds, when the agent gives up on a tool call
  reportsCost: boolean;
  contextWindow?: number;     // tokens, when known
}

interface AgentSession {
  readonly caps: AgentCaps;
  /** Opens or goes on with the project's session; a handoff is given when a native session cannot be resumed. */
  open(binding: NativeBinding | undefined, handoff?: ContinuityPacket): Promise<NativeBinding>;
  turn(input: TurnInput, sink: EventSink, signal: AbortSignal): Promise<TurnResult>;
  steer?(input: TurnInput): boolean;
  compact?(): Promise<void>;
  choose(choice: AgentChoice): Promise<void>;
  close(): void;
}
```

- **Static capabilities** come from the agent plugin's manifest, as `sessionApprovals`, `mcpTimeout` and `trust` already do. **Dynamic ones** come from the protocol: ACP `agentCapabilities` and `sessionCapabilities`, Codex `model/list` and `thread/tokenUsage/updated` (`modelContextWindow`), Claude Code's `result` events, and pi's model definition for the built-in agent.
- `NativeBinding` is what `.oms/agent.json` already keeps (agent id, thread or session id), plus the relayed MCP server set the session was opened with, so a changed set reopens the session.
- `ContinuityPacket` is the bounded handoff: the brief, the latest user request, the current plan, open questions and artifact paths. It is built from the panel's items and the project's files, never from a vendor's transcript, and is used only when a native session is gone or the agent changes.

### One turn pipeline

`main/agent/turn.ts` takes over what both paths in `workspace.ts` do today:

1. **Prepare**: the message with its marks and references (`markedMessage`, `describeReferences`), the tool context, the relayed MCP tools.
2. **Run**: `session.turn(input, sink, signal)`. The sink translates nothing; adapters emit `AgentEvent`s.
3. **Finalise, once for every agent**: the checkpoint (`history.write` entries for the built-in agent, the `noteFiles` diff for outside agents), putting motionhub files back, `logTurn`, the `end` event, the away notification, and the panel's items saved. Each phase that fails is logged with its name and stack and reported as itself. A finished run stays finished when a later phase fails; the notice says what was not saved.

`workspace.ts` keeps the IPC handlers and the project's state; the pipeline gets them as arguments.

### Events

`AgentEvent` and `ChatItem` in `shared/api.ts` grow by what the panel needs to show every agent the same way:

| Event | From | Shown as |
| --- | --- | --- |
| `plan` (a full snapshot: `turnId`, `revision`, `goal`, steps with `pending`, `active`, `done`, `blocked`, `skipped`) | ACP `plan`, Codex `turn/plan/updated`, Claude `TodoWrite`, built-in `update_plan` | a compact card under the assistant's header while the turn runs, folded into the turn when it ends |
| `reasoning` (a summary, optional) | pi `thinking_delta`, Claude thinking blocks, Codex reasoning summaries, ACP `agent_thought_chunk` text | a collapsible line; nothing when an agent gives none |
| `context` (`used`, `window`) | pi, Codex token usage, Claude `result` usage | the head's context meter; it suggests Compress when near the window |
| `marker` (`compacted`, `recovered`, `switched`, `reset`, `restored`) | the pipeline and adapters | a divider in the conversation |

A plan replaces the visible plan as a whole; `turnId` and `revision` reject a stale snapshot. A turn has one visible source: the built-in agent's `update_plan`, or the outside agent's native plan. The fixed Thinking, Editing, Checking, Looking row becomes activity derived from real events, and a turn with no plan shows no checklist.

Questions are pending by a stable `questionId` and its answer, not by what follows them in the list, so trailing assistant text no longer hides the options.

### The built-in agent on pi

`main/agent/builtin.ts` implements `AgentSession` on `createAgentSession` from `@earendil-works/pi-coding-agent`, or on `pi-agent-core`'s `Agent` if the dependency audit in the spike rules the coding-agent package out. It replaces `loop.ts`, `model.ts` and `openai.ts`; `transcript()` moves to the session store.

- **Nothing of the person's is read**: a resource loader of the Studio's own (no `~/.pi`, no project `AGENTS.md`, no extensions), `SettingsManager.inMemory()`, and `noTools: "builtin"` so pi's read, bash, edit and write never exist.
- **The model is the Studio's provider**: a pi model definition built from `Provider` (`protocol`, `baseUrl`, `model`) and the catalogue's offering (context window, reasoning, input kinds). `protocol: 'anthropic'` maps to pi's Anthropic Messages API and `'openai'` to its Chat Completions API; `api.openai.com` moves to the Responses API and Gemini to its native API once the spike confirms them. The catalogue (ADR 0031) stays the only list a person picks from.
- **The key is opened at the moment of a call**: a `CredentialStore` of the Studio's that unseals `keys.json` per request. A key is never in pi's `auth.json`, a log or an error.
- **The tools are the Studio's**: each entry of `TOOLS` becomes a `defineTool` whose `execute` calls `runTool` with the same `ToolContext`, so writes go through `history.write` and `writablePath` as now. Relayed MCP tools are registered the same way, asked first through `useMcpTool`. `ask_person` ends the turn as now.
- **Events**: `message_update` text deltas become `text`, thinking deltas `reasoning`, `tool_execution_start` and `_end` become `tool` and `tool-result`, `compaction_*` a `marker`, `auto_retry_*` a progress line, and `agent_end` the turn's account (tokens per call summed as today in `usage.ts`).
- **Steer**: `session.steer()` while a turn runs; the composer's send becomes a steer for every agent whose `caps.steer` is true.
- **Context**: old stills are replaced by a placeholder before each call, keeping the latest few, then pi's compaction at a turn boundary with tool calls and results kept paired. Its thresholds come from the model's context window.
- **`update_plan`**: a Studio tool for the built-in agent only, emitting `plan`.
- **The conversation is the Studio's**: the session runs in memory (`SessionManager.inMemory()`), built from `.oms/session.json` at open and written back after each step (see Disk formats).
- `test-connection.ts` calls the model through the same pi model definition.

### The person's own agents

- **Claude Code, Codex and ACP** move behind `AgentSession` without changing their protocols, then gain native plan translation and capability probes.
- **The relayed MCP set** is part of the binding: when it changes, ACP reopens with `session/resume` or `session/load` and the new `mcpServers`; Claude Code restarts as it does now.
- **opencode**: `plugins/agent/opencode/oms.json`, `protocol: "acp"`, `args: ["acp"]`, `minVersion` at least 2.2.0 (earlier 2.x ignored an embedder's permission configuration over ACP), places where its installer puts it.
- **dsh**: `plugins/agent/dsh/oms.json`, `protocol: "acp"`, `args: ["--profile", "acp"]`, once it leaves developer preview. Its ACP server sends no plans or questions, so it is listed with that said.
- **Claude Code asks through the Studio**: `--permission-prompt-tool` names a Studio MCP tool that puts the same approval card Codex and ACP use. Claude Code then gets `Bash` under that approval. This amends ADR 0008 and gets its own ADR.
- **Approvals by command**: "for this session" approves one executable or command prefix, not every command; running arbitrary Python or opening a network connection is asked separately.
- **Native strengths in tiers**: subagents with the parent's permissions, native compaction, native plans and read-only web search behind approval are on; the person's own settings, skills and hooks are an explicit opt-in per agent, off by default.

### Tests

- **Adapter conformance**: one case list run against every adapter from recorded protocol lines (JSONL fixtures under `main/agent/__tests__/fixtures/`): a plain turn, a question with trailing text, an approval allowed and denied, Stop mid-tool, a missing native session, an image result, a plan, signed out, a tool timeout. These pin the protocol translations, as `CLAUDE.md` asks.
- **The pipeline**: a finished turn whose checkpoint fails stays finished and says Undo is unavailable; finalisation runs once for each agent family.
- **The built-in agent on pi**: a fake model stream (pi's faux provider, or a local HTTP server speaking Messages and Chat Completions) drives write, check, question, steer, Stop and compaction without a key.
- **A cross-agent eval** (`apps/desktop/scripts/eval-agents.mjs`, not part of the gate): fixed briefs on each installed agent, compared on whether `check` passes and the film exports, tokens and time, from `usage.jsonl`.

## Disk formats

| File | Today | After | Migration |
| --- | --- | --- | --- |
| `.oms/session.json` | the built-in conversation, Anthropic Messages `MessageParam[]` | `{ "version": 2, "messages": [...] }`, pi's provider-neutral messages, thinking signatures kept per provider | a bare array is version 1: read, converted (user, assistant, `tool_use` and `tool_result` blocks, images) and written as version 2 on the next save; the original kept beside it as `session.v1.json` until a version-2 file is read back |
| `.oms/agent.json` | `{ kind, thread, items }` | adds `relayed` (the MCP set the session was opened with) | absent means unknown: the next turn reopens once |
| panel items | `ChatItem[]` in `agent.json` and derived from `session.json` | gain `plan`, `marker` and `questionId` | items without them read as today |
| `.oms/usage.jsonl` | one line a turn | unchanged; `context` is not logged | none |

Archived conversations under `.oms/conversations/` keep their format and stay readable.

## Execution plan

Each milestone is one or more pull requests, each a vertical slice through the real panel in English and Chinese, with the gate (`pnpm typecheck && pnpm test && pnpm build`) before every push. Later milestones depend on M1; M0 depends on nothing.

### M0 — Fixes that need no new design

Small, independent pull requests:

1. **Pending questions by id**: `questionId` on `ask` items and on the answer message; the question sheet stays until answered, stopped or reset. Regression: a question followed by assistant text, for the built-in agent and an ACP agent, survives reopening.
2. **A finished turn stays finished**: `history.record` moves out of the try that decides the outcome; its failure is logged with the phase, file count, bytes and stack, and the turn says Undo is unavailable.
3. **MCP enabled mid-session reaches ACP**: the relayed set kept in the binding; a changed set reopens with resume or load.
4. **GLB as a film asset**: `.glb` in `ASSETS`, `model/gltf-binary` served, a type declaration; a still and an export load one.
5. **The opencode plugin**.

### M1 — AgentSession and one turn pipeline

- `session.ts` (the interface and `AgentCaps`), `turn.ts` (prepare, run, finalise), and the four adapters wrapping today's code: `builtin.ts` around `runTurn` for now, `claude.ts`, `codex.ts`, `acp.ts`.
- `workspace.ts` loses both turn bodies; steer is gated on `caps.steer`.
- No change to any file on disk or to what the person sees, except the M0-2 behaviour now holding for every agent.
- Accepted when the conformance suite (first cases: plain turn, question, approval, Stop) passes for all four adapters.

### M2 — Plans and the new events

- `plan`, `reasoning`, `context` and `marker` in `shared/api.ts`, with `applyEvent` and the panel.
- Translation of ACP `plan`, Codex `turn/plan/updated` and Claude `TodoWrite`; the fixed four-phase row replaced by activity from real events.
- The plan card and the context meter, with every new label through `t()` and its Chinese in `translations.ts`.
- Accepted when a complex turn on Codex and on Kimi Code shows one plan that advances, and an exploratory question shows none.

### M3 — The pi spike (decision gate, not merged)

On a branch: `builtin.ts` on pi with the Studio's tools only, the Studio's credential store, an in-memory session and the current `session.json` read and written.

It answers, in writing on its pull request:

- the dependency weight of `pi-coding-agent` against `pi-agent-core` alone, and whether either pulls in a terminal UI;
- whether a model definition built in memory (base URL, API kind, context window) works for Anthropic Messages, Chat Completions, Ollama and LM Studio;
- whether a per-request `CredentialStore` works, or a key must be set for the session;
- whether thinking signatures and tool results survive a conversion from today's `session.json`;
- how pi's events map to `AgentEvent`, and what is missing;
- a turn on a small local model (Ollama) against today's loop.

If it holds, ADR 0036 is written. If not, the same interface is kept and the built-in agent gains compaction and steer in its own loop.

### M4 — The built-in agent on pi

- ADR 0036, "The built-in agent's loop and providers are pi's", amending ADR 0003; the CHANGELOG entry for the new `session.json` version.
- `builtin.ts` on pi; `loop.ts`, `model.ts` and `openai.ts` deleted with the tests that covered only them; `test-connection.ts` on pi.
- The version-1 to version-2 reader for `session.json`, tested against fixtures from released versions, including a crash between write and read-back.
- `update_plan`, steer for the built-in agent, still pruning, compaction at the model's window, the `context` event.
- Accepted when a released project's conversation opens and continues, a long session with many stills stays under the model's window, and steer joins a running turn.

### M5 — Claude Code asks through the Studio

- ADR 0037, amending ADR 0008: `--permission-prompt-tool` on a Studio MCP tool, `Bash` added under it.
- Approvals by executable or command prefix for every agent, with arbitrary code and network asked separately.
- Accepted when Claude Code runs a command after an approval card and a denied one never runs.

### M6 — Conformance and evaluation

- The full conformance case list for all adapters, fixtures recorded from real sessions of each agent at its `minVersion`.
- The cross-agent eval script and a short report on each agent's results.
- `maxTestedVersion` in agent manifests, with a notice when an installed agent is newer.

### M7 — Native strengths

- The tiered native capabilities and their per-agent opt-in in Settings.
- The film skill served on demand (a core in the system prompt, the rest as a Studio MCP resource or `read_skill`).
- Deferred tool loading for the built-in agent when the relayed MCP tools grow large.
- The dsh plugin, once it leaves developer preview.

The Blender and project-continuity work in pull request #102 continues on its own track after M1: History in content-addressed blobs (its own ADR), GLB readiness through the preview's existing `waitFor` (its film-facing API proposed in motionhub first), render jobs once their owner is decided, and final verification by content digest.

## Risks

- **pi moves fast** (0.x, a renamed npm scope). It is pinned, used only behind `builtin.ts`, and held by the conformance and fake-model tests; an upgrade is its own pull request.
- **Two model catalogues.** pi ships its own registry; the Studio uses only model definitions it builds from its own catalogue.
- **Migration from released state.** The `session.json` reader is tested against real files from 0.1 to 0.3; a failed conversion leaves the original in place and says so.
- **Bundle size.** The spike measures it; the installer's size before and after is in the M4 pull request.
- **Agents change their protocols.** Capability probes over version checks, recorded fixtures per `minVersion`, and the `maxTestedVersion` notice.

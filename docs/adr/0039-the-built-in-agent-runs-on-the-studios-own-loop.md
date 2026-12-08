# 39. The built-in agent runs on the Studio's own loop

> **Status:** Accepted · **Date:** 2026-12-07

Whether the built-in agent's loop and protocols stay the Studio's own code or move onto an agent framework, and what
any implementation of it must keep.

## Context

[ADR 0003](0003-a-built-in-agent-on-the-persons-own-model.md) gave the Studio its own agent loop on the person's own
model, and [ADR 0028](0028-the-studios-providers-and-skills-are-plugins-of-its-own.md) kept the two wire protocols
(Anthropic Messages and OpenAI Chat Completions) as the Studio's code. The loop (`agent/loop.ts`) and the protocols
(`agent/model.ts`, `agent/openai.ts`) are under 500 lines.

The review of pull requests #102 and #104 found what the loop lacks: steer, a bound on its context (every still is
sent again in every request), compaction, plans, `reasoning_content` for Chat Completions providers that require it,
and commands. #104 proposed moving the loop onto pi. Embeddable frameworks were compared on 2026-12-07 (findings in
[the agent harness](../tech/agent-harness.md#when-to-revisit-the-built-in-loop)): none removes the work the gaps
need (pruning, compaction and steer are written either way), each adds a dependency, a conversation format and a
release cadence, and the two closest each break something the loop does today (the AI SDK's OpenAI-compatible provider
puts a still's bytes into a tool message's text by default; `pi-ai` falls back to keys from the environment and the
home directory).

ADR 0003 also left open a `shell` that asks first, and ADR 0008 deferred commands until a permission route was
settled. The developer decided that making video needs commands, run as the local coding agents run them.

## Decision

- **The built-in agent's loop and protocol translations stay the Studio's own code.** No agent framework is embedded.
  The loop gains a hook before each model call, through which steer, still pruning and compaction work.
- **Whatever implements the built-in agent keeps this contract:**
  1. Its tools are the Studio's alone; every write goes through `writablePath` and History
     ([ADR 0007](0007-local-checkpoints-track-agent-source-writes.md)).
  2. A tool that reaches beyond the Studio asks first on the assistant's card: an MCP call
     ([ADR 0032](0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md)) and a command beyond its sandbox
     (ADR 0037).
  3. The Studio is the only MCP client; the loop has none of its own.
  4. It writes nothing outside the project's `.oms/` and the app's userData.
  5. It reads none of the person's configuration, skills or extensions; its instructions are the film skill and the
     project's own `AGENTS.md` (below).
  6. A model is picked only from the Studio's catalogue ([ADR 0031](0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md)).
  7. Each call's tokens, cache reads and writes and reasoning are counted ([ADR 0009](0009-each-turn-is-logged-with-its-tokens-and-time.md)).
  8. A key is opened at the moment of a call and passed to it alone; nothing reads a key from the environment; calls
     go from the person's machine to their provider.
- **Commands run in a sandbox, and anything beyond it asks** (ADR 0037). This settles ADR 0003's planned `shell`.
- **The project's `AGENTS.md` is read** each turn, from the project's root only, after the film skill, whose rules on
  what a film may claim hold over it ([ADR 0026](0026-a-motion-decides-the-look-not-what-a-film-may-claim.md)).
- **Not built now, and not ruled out**: sub-agents, memory shared between projects, a planner of the Studio's. An agent
  writes its own plan (`update_plan`); the Studio records and shows it.
- **Revisited** when a third wire protocol is needed, when provider quirks keep growing in `openai.ts`, or when a
  framework's feature costs more to write than to adopt. The adapter boundary of the agent harness plan keeps that
  change to one module and `.oms/session.json`.

## Reason

- The gaps are the same work on any foundation; the protocols are few and change slowly (ADR 0028).
- The loop already does what frameworks get wrong for this app: stills over Chat Completions as a user message,
  Anthropic's fallbacks, effort and caching, keys passed per call.
- A written contract makes any later replacement a checkable change rather than a matter of taste.

## Cost

- The Studio keeps writing provider quirks itself (`reasoning_content` is the first), and a new wire protocol is a
  release of the Studio.
- Compaction and steer are the Studio's to write and test.
- ADR 0003's tool list (`render`, a skill per engine) and its words-only path for models without images are out of
  date; ADR 0031 and this record describe the agent as it is.

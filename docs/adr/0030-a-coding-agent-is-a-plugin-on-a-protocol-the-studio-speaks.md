# 30. A coding agent is a plugin on a protocol the Studio speaks

> **Status:** Draft · **Date:** 2026-12-01

Whether, and how, the Studio can drive more of the person's own coding agents than Claude Code and Codex: each agent
a data plugin naming one of the protocols the Studio has built in, of which the Agent Client Protocol is the third.

## Context

[ADR 0008](0008-the-persons-own-coding-agent.md) lets a project's agent be the person's own Claude Code or Codex, each
driven through its vendor's headless protocol by a module of the Studio's (`agent/claude.ts`, `agent/codex.ts`), each
found by code of its own (`agent/harness.ts`), and `AgentKind` names exactly those two. Adding a third agent today is
a third module, a third finder and a change to the IPC types.

[ADR 0028](0028-the-studios-providers-and-skills-are-plugins-of-its-own.md) settled the same question for model
providers: the protocol is the Studio's code, a provider is a data plugin that names one. Coding agents split the same
way. What differs between them is mostly data (where the vendor installs it, which version speaks the protocol, how to
start it, how to ask whether it is signed in, which models it offers); what is code is the protocol.

Most coding agents now speak one protocol for being driven by a program: the **Agent Client Protocol** (ACP,
Apache-2.0, version 1): JSON-RPC 2.0 with the agent as the client's child. Gemini CLI, Qwen Code, Kimi Code CLI, Kiro
CLI, OpenCode, Cursor, GitHub Copilot, Goose, Mistral Vibe and others speak it natively. ADR 0008 turned it down for
Claude Code and Codex because each needs an adapter there; an agent that speaks it natively needs none. Its shape
fits the Studio's rules:

- `session/new` takes the project folder as `cwd` and the MCP servers the session gets (`mcpServers`, required), so
  the Studio's server can be the agent's only one; `systemPrompt` (when the agent offers it) appends the skill.
- The client declares what it serves: `fs/read_text_file` and `fs/write_text_file` let the Studio do the agent's file
  work itself, inside the project; a client that does not declare `terminal` is never asked to run a command.
- `session/update` streams text, thoughts, tool calls with diffs and locations, plans and usage; `session/request_permission`
  asks before a tool call, with allow once, allow always, reject once and reject always; `session/cancel` stops a
  turn; `session/load` or `session/resume` goes on with one.

The spec does not stop an agent that was given no terminal from running commands in its own process, nor from writing
files with its own tools instead of the client's. That is a property of each agent, not of the protocol.

[nexu-io/openmotion](https://github.com/nexu-io/openmotion) listed 29 coding agents in one array, but drove only Codex
in the app; the others it found, probed for models (ACP among nine ways of probing, with special cases by agent id and
`--help` parsed for flags) and opened in a terminal with a pasted MCP instruction. It removed the feature five weeks
later. Breadth without a driver is not what this decision wants.

## Decision

- **An agent is a plugin of kind `agent`, data only**, in the catalogue of [ADR 0029](0029-a-plugin-is-installed-from-a-catalogue-the-studio-trusts.md):
  its name and icon, its vendor's install page, where the vendor's installer puts the binary on each platform, the
  oldest version the Studio was tested with and how to ask its version, how to start it for the protocol, how to ask
  whether it is signed in, its models when the protocol does not list them, and `protocol`.
- **The protocols are the Studio's code**: `claude-stream` (`claude.ts`), `codex-app-server` (`codex.ts`) and `acp`, a
  new module. Claude Code and Codex become the first two agent plugins, on their own protocols; their plugin ids are
  `claude` and `codex`, the keys their settings already have on people's machines, so nothing is migrated.
  `AgentKind` becomes `'built-in'` or an installed agent plugin's id.
- **What an ACP agent gets is the Studio's choice**, as for the other two: the project as `cwd`, the Studio's MCP server
  as its only one, the film skill as an appended system prompt, the Studio's file service (`fs/*`, inside the project,
  the protected paths refused as ADR 0008 lists them), no terminal, and each permission it asks a card in the assistant.
  Answers that would outlive the session (allow always, reject always) are not offered until the Studio can show and
  revoke them.
- **An agent enters the catalogue only once it is shown to keep those rules**: in a real session it writes only through
  the Studio or inside the project, runs no command without asking, stops on cancel, reaches the Studio's tools and
  takes the skill. An agent that cannot be held to them is not offered, however popular.
- **Found where its vendor installs it, never along PATH or in a project**, and never signed in through the Studio's
  hands: the plugin names the command the person runs to sign in, or the protocol's own sign-in when it has one.
- **Only the Studio's own catalogue lists agents.** A plugin that names a program to run is trusted as the catalogue
  is; an agent from anyone else waits for the signed remote catalogue ADR 0029 leaves open.
- This amends ADR 0008 and the rule in `CLAUDE.md`: the Studio runs no program the person installed but a coding agent
  its catalogue lists and the person chose.

## To settle before this is accepted

A spike drives Kimi Code CLI (`kimi acp`, installed on the development machine) through ACP outside the Studio and
answers:

1. Do `initialize`, `session/new` with an MCP server, `session/prompt`, `session/cancel` and `session/load` or
   `session/resume` behave as the spec says?
2. Does it use the client's `fs/*` when offered, or write with its own tools; does it run a command without the
   terminal capability, and does it ask first?
3. Which MCP transports does it take (the Studio serves HTTP on 127.0.0.1), and does it offer `systemPrompt`?
4. How does it say it is not signed in, and how are its models listed and chosen?

The answers rewrite the decision above where they differ, and this record is accepted, or withdrawn.

## Reason

It is ADR 0028's split applied to agents: the expensive, risky part, the protocol and what it lets an agent do, stays
the Studio's code and is written once; each further agent is a manifest and a check. ACP is the one protocol many
agents speak natively, so one module of the Studio's opens all of them, where openmotion's breadth bought detection
without a driver.

## Cost

- A third protocol to translate into the panel's events, besides Claude Code's, Codex's and the built-in agent's, and
  one whose agents differ in how much of it they implement.
- Each agent in the catalogue is a promise to the people who connect it, and its vendor changes it without asking; the
  Studio checks versions as it does for the other two.
- The Studio's file service is new main-process code that writes into a project on an agent's behalf, and must keep the
  rules the agent's own tools keep under Claude Code and Codex.
- Settings and the IPC surface move from two named agents to a list.

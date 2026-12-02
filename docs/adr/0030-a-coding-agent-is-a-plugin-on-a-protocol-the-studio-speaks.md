# 30. A coding agent is a plugin on a protocol the Studio speaks

> **Status:** Accepted · **Date:** 2026-12-01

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
  its name and icon, its vendor's install page, where the vendor's installer puts it on each platform (a program, or
  for an npm install a Node script and the `node` beside it), the oldest version the Studio was tested with, the
  arguments that start its protocol, the command the person signs in with, its models when the protocol does not list
  them, and `protocol`.
- **The protocols are the Studio's code**: `claude-stream` (`claude.ts`), `codex-app-server` (`codex.ts`) and `acp`, a
  new module. Claude Code and Codex become the first two agent plugins, on their own protocols; their plugin ids are
  `claude` and `codex`, the keys their settings already have on people's machines, so nothing is migrated.
  `AgentKind` becomes `'built-in'` or an installed agent plugin's id.
- **What an ACP agent gets is the Studio's choice**, as for the other two:
  - the project as `cwd`, and the Studio's MCP server (HTTP on 127.0.0.1) as its only one;
  - the film skill as an appended `systemPrompt` where the agent offers one, and otherwise as the first message of
    each session, ahead of the person's;
  - the Studio's file service (`fs/read_text_file`, `fs/write_text_file`): reading inside the project, writing only
    its writable files, the protected paths ADR 0008 lists refused before anything is written; the turn's checkpoint
    is the files that changed, as for the other two;
  - no terminal.
- **What it asks is answered as the other two's are.** A call to the Studio's own tools is allowed without a card, as
  is a change whose every path is in the project's writable files and a read inside the project; a change into a
  protected path or outside the project is refused without one, since the Studio writes nothing there either. Anything
  else (a command the agent runs itself, the web, a tool that names no path) is a card in the assistant with allow
  once, deny, and allow for this session where the plugin says the agent keeps that answer only for the session; an
  answer that would outlive the session is never given. A cancelled turn answers what is still asked as cancelled.
- **An agent's own trust is said, not overridden.** Where an agent's own settings trust folders to be written without
  asking (Gemini's `trustedFolders.json`, which Antigravity CLI follows), the plugin names those files; when the project
  lies inside a trusted folder, the session's first turn says so, and the agent runs. The Studio cannot take that
  trust away through ACP or the agent's flags; changes inside the project are still the turn's checkpoint.
- **The person's words reach it as words.** A message the person sends that begins with one of the agent's own
  commands (`available_commands_update`, such as Kimi's `/yolo`, which approves everything) is not sent; the first
  version offers none of an agent's commands.
- **A turn that says nothing failed.** A turn that ends with no update at all is reported as a failure, with the
  plugin's sign-in command, since an agent may fail on a lapsed sign-in without saying so. Models come from
  `session/new` (`configOptions` of category `model`, or the `models` list some agents send) and are chosen
  through the protocol; usage is shown only when the agent sends `usage_update`. Going on with a session is
  `session/resume` or `session/load`; the Studio keeps the conversation it draws, since a load need not replay it.
- **An agent enters the catalogue only once it is shown to keep those rules**: in a real session it writes only through
  the Studio or inside the project, runs no command without asking, stops on cancel, reaches the Studio's tools and
  takes the skill. An agent that cannot be held to them is not offered, however popular.
- **Found where its vendor installs it, never along PATH or in a project**, and never signed in through the Studio's
  hands: the plugin names the command the person runs to sign in, or the protocol's own sign-in when it has one.
- **Only the Studio's own catalogue lists agents.** A plugin that names a program to run is trusted as the catalogue
  is; an agent from anyone else waits for the signed remote catalogue ADR 0029 leaves open.
- This amends ADR 0008 and the rule in `CLAUDE.md`: the Studio runs no program the person installed but a coding agent
  its catalogue lists and the person chose.
- Settled (2026-12-01): the catalogue offers Kimi Code, Antigravity CLI and Gemini CLI beside Claude Code and Codex.
  Antigravity CLI runs with its trust said, as above. Gemini CLI is offered though no turn of it ran on the development
  machine: it refuses a personal Google sign-in (Google moved those to Antigravity) and works with a Gemini API key or a
  Code Assist Standard or Enterprise account. DeepSeek Harness is not offered yet (below).

## What the spikes found

A script drove each agent on the development machine (Windows) as the Studio would: a project folder with one file, a
one-tool MCP server over HTTP on 127.0.0.1, the client's `fs/*` declared and no terminal, then four turns and a
second process going on with the session. Then `acp.ts` itself drove Kimi Code and Antigravity CLI the same way. The
decision above already holds what they found.

**Kimi Code CLI 1.15.0** (`kimi acp`):

- **The protocol is as specified**: JSON-RPC as one JSON object a line over stdio; `initialize` at version 1;
  `session/new` with the HTTP MCP server (`mcpCapabilities.http`); text, thoughts and tool calls streamed;
  `session/cancel` answered `cancelled` within 10 ms; `session/load` (`loadSession`) went on with the session and
  the agent remembered it, but replayed none of it, which the spec requires.
- **Files went through the Studio.** Reading and writing used `fs/read_text_file` and `fs/write_text_file`, each
  write after a permission request carrying the diff; a write outside the project was asked for, then refused by the
  client, and nothing was written.
- **It has a shell of its own** without the terminal capability, and asked before running it; rejected, nothing ran.
  It asked before calling the MCP tool too. Its options: approve once, approve for this session, reject.
- **No `systemPrompt`**, so the skill needs the first-message route; **models** came as a non-standard `models` list
  (not `configOptions`); **no `usage_update`**; tool calls carried a title but no `kind`, `locations` or
  `rawInput`.
- **A lapsed sign-in was silent**: a turn ended `end_turn` with no update while the agent's own log held a 401; the
  same session worked once its token was refreshed. `authMethods` names `kimi login` as a terminal sign-in.
- It advertises its own commands, among them `/yolo`, which approves every action from then on.

**Antigravity CLI 1.5.21** (`agy acp`, Google's successor to Gemini CLI for personal accounts):

- `session/resume`, `session/close` and `session/list`; models as `configOptions` with a `thought_level` (low to
  xhigh), chosen through `session/set_config_option`; `usage_update` with the context used; no `systemPrompt` but
  through its own `_meta`, so the skill takes the first-message route; no commands advertised.
- It does its file work with its own tools, never the client's `fs/*`. Outside the folders it trusts it asks before
  every write, naming the path; inside one (the developer's settings trusted the whole home folder) it writes without
  asking, outside the project too. Neither a separate `--app-data-dir` nor any flag of `agy acp` changes that.
- It asks before a command and before an MCP tool; its options are allow once and deny only.

**Gemini CLI 0.71.1** (`gemini --acp`, an npm package): `initialize` answered with `loadSession`, HTTP and SSE MCP and
four sign-in methods; `session/new` refused with -32000, saying personal Google accounts are no longer served.

**DeepSeek Harness 0.2.2-rc.1** (`dsh --profile acp`, an npm package): a full ACP v1 server (`session/resume`,
`session/close`, `session/list`, models and a `reasoning_effort` as config options), with no `session/load`, no
system prompt, no client `fs/*` and no terminal. Its turns failed on the account (an invalid key, then an empty
balance), and say so as JSON-RPC errors rather than in silence; whether it asks before a write could not be seen. It
waits for a turn that runs.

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
- Agents differ where the spec leaves room (the skill's route, models, replay, usage, a tool call's kind), so each
  plugin may need a line saying which way its agent goes, and each change of an agent's version can move it.
- An agent that writes with its own tools is held to the project only by its own asking: the Studio sees its changes
  after the turn, and where its trust lets it write without asking, it can write outside the project unseen.
- The Studio's file service is new main-process code that writes into a project on an agent's behalf, and must keep the
  rules the agent's own tools keep under Claude Code and Codex.
- Settings and the IPC surface move from two named agents to a list.

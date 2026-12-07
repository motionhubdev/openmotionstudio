# 38. Claude Code asks through the Studio, and has its shell

> **Status:** Accepted · **Date:** 2026-12-07

How the person's Claude Code, driven headless by the Studio, gets its shell: commands in its own sandbox, and every
request for leave put to the Studio, which answers it or asks the person on the assistant's card. Amends
[ADR 0008](0008-the-persons-own-coding-agent.md).

## Context

ADR 0008 gave Claude Code reading, searching, editing and writing, edits accepted (`--permission-mode acceptEdits`),
and no shell, because a headless `claude -p` cannot stop to ask. Codex and the ACP agents
([ADR 0030](0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md)) run commands in their own sandbox and
ask the Studio for the rest, which puts a card to the person (allow once, for this session, deny). Claude Code was the
only agent that could not install a package, run a script or look at a file with a command.

Claude Code's documentation (code.claude.com, read on 2026-12-07) offers what is needed:

- `--permission-prompt-tool mcp__<server>__<tool>`: a tool on an MCP server the run loads, called for each request
  that no rule, hook or mode settles. It answers with one text block, `{"behavior":"allow"}` (with `updatedInput` to
  change the input; needed as `{}` from 2.1.86 to 2.1.206) or `{"behavior":"deny","message":"…"}`, and no structured
  content. The documented order is: deny rules, ask rules, the permission mode, allow rules, then the prompt.
- `--settings` takes inline JSON as well as a file, and sits above project and user settings.
- `sandbox.enabled`, `sandbox.autoAllowBashIfSandboxed` (a command that stays in the sandbox runs without a prompt),
  `sandbox.allowUnsandboxedCommands` (a failed command may be retried outside it with `dangerouslyDisableSandbox`, which
  goes through the normal permission flow) and `sandbox.filesystem.denyWrite` (paths sandboxed commands may not write,
  inside an otherwise writable folder; on Linux only whole folders, no wildcards). The sandbox runs on macOS (Seatbelt),
  Linux and WSL2 (bubblewrap); on native Windows commands run unsandboxed.

The docs do not say what input the prompt tool receives (`tool_name`, `input` and `tool_use_id`, as the Agent SDK's
`canUseTool` takes, is assumed), whether `--settings` still applies with `--setting-sources ""`, or whether a sandboxed
command reaching a host outside its allowed domains goes to the prompt tool in a `-p` run.

## Decision

- **Claude Code has `Bash`**, beside `Read`, `Glob`, `Grep`, `Edit` and `Write`; still no web tool.
- **It asks the Studio.** It runs in the `default` permission mode with `--permission-prompt-tool
  mcp__open_motion_studio_permission__approve`, a tool the Studio serves at `<its loopback path>/_permission`, given
  only to Claude Code. Reading and searching, the Studio's tools and the relayed servers' are allowed without asking
  (a relayed call is asked about by the Studio as it runs, ADR 0032); an edit or a command goes to the tool.
- **The Studio answers as it does for Codex and ACP agents**: an edit into the project's writable files is allowed
  without a card; one into a protected path (`.oms/`, `.git/`, `node_modules/`, `motions/@*/`) is refused without one;
  anything else (an edit outside the project, a command, another tool) is a card. With no turn running, it is refused.
- **"For this session" allows a command prefix, not the shell**: the program and, when the next word is a subcommand,
  that word (`git status`, `npm run`). The Studio keeps the prefixes for the open project, until the agent changes. A
  command that is more than one simple command (`&&`, a pipe, a redirect, a substitution, a variable set before it) is
  offered once and deny only.
- **Its commands run in its own sandbox**, configured inline (`--settings`), since it reads no settings file:
  `enabled`, `autoAllowBashIfSandboxed`, `allowUnsandboxedCommands`, and `filesystem.denyWrite` with the project's
  `.oms/`, `.git/` and each `motions/@<scope>/` there when the session starts, by whole path. A command that stays in the
  sandbox runs without a card, as Codex's does in its workspace sandbox; one retried outside it is a card titled so.
- **What already guards a turn stays**: the turn's checkpoint, and the motions from motionhub put back after it.

## Consequences

- Easier: Claude Code does what Codex and the ACP agents already do in the Studio, asked the same way on the same card.
- Harder: the card is open while Claude Code's tool call waits; the answer is streamed with a keepalive, as a relayed
  call is, and Claude Code's MCP tool timeout is the Studio's 30 minutes.
- On Windows there is no sandbox: every command that Claude Code does not itself judge read-only is a card.
- A scope of motions taken during the session is not in `denyWrite` until Claude Code starts again; the turn's end puts
  back whatever changed there, as before.
- Unverified until driven against a real signed-in `claude`: the prompt tool's input field names, that `--settings`
  applies with no setting sources, that `denyWrite` takes whole paths from inline settings, and what a sandboxed
  command reaching the network does in a `-p` run (asked through the tool, refused, or waiting).

# 62. Every agent asks leave the same way

> **Status:** Accepted · **Date:** 2026-12-15

How a card that asks the person's leave for an agent to act answers "for this session", whichever agent asks and
whatever it asks for. Supersedes [ADR 0061](0061-claude-code-may-run-every-command-for-the-session.md), and amends
[ADR 0037](0037-the-built-in-agent-runs-commands-in-a-sandbox-and-asks-beyond-it.md),
[ADR 0038](0038-claude-code-asks-through-the-studio-and-has-a-shell.md),
[ADR 0030](0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md) and
[ADR 0032](0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md) where they say what such an answer keeps.

## Context

The same words meant different things on each card. The built-in agent's command card offered the session only for
the network and by program, and an unsandboxed command once at a time; Claude Code's offered every command (ADR 0061);
Codex was answered `acceptForSession`, which Codex keeps for that exact command, so the next command, worded
differently, asked again under a card already answered "Allowed for this session"; an ACP agent offered it only where
its plugin declared that its own "allow always" lasted the session alone; an MCP tool kept it for that tool; a download
or a clone was asked every time, with no way to keep it. A person who allowed something for the session could not tell
what they had allowed, nor why they were asked again.

## Decision

- **Every card that asks leave for the agent to act offers the same three answers**: Allow once, the primary; under its
  arrow, its scope for this session, worded on the item; and Deny.
- **A card names its scope** (`Approval.scope`), one for each kind of thing asked, the same for every agent:

  | What is asked | Scope | The arrow's item |
  | --- | --- | --- |
  | A command beyond a sandbox, or with none | `commands` | Allow all commands for this session |
  | A change to files outside the project | `outside-edits` | Allow changes outside the project for this session |
  | An agent's other tool, or a permission Codex asks | `tool:<name>` | Allow this tool for this session |
  | A tool of the person's MCP servers, a Blender render | `mcp:<server>/<tool>` | Allow this tool for this session |
  | A file fetched into `media/` | `download:<site>` | Allow downloads from this site for this session |
  | A site in the built-in browser | `browse:<site>` | Allow this site for this session |
  | A repository cloned for the agent to read | `clone` | Allow cloning repositories for this session |

- **The Studio keeps the answer, never the agent.** The turn's asker (`keeping` in `main/approvals.ts`) answers a card
  whose scope was allowed `once` without putting it, and keeps the scope when the person chose it. The agent is only
  ever told yes or no for the one request (Codex `accept`, an ACP agent its `allow_once` option, never `allow_always`),
  so nothing the person allowed outlives the session in the agent's own settings. The scopes are held in memory with
  the project until it closes, its agent changes or it is reset, never on disk.
- **Two cards are still asked each time**: a click in the built-in browser that may send, publish, buy or delete, and a
  site on this computer or its network. A card that chooses between two ways forward (a Blender scene, a playbook's
  rule) is a choice, not leave, and offers no session.
- An edit inside the project is still allowed without a card, and one into a protected path still refused without one.
- The plugin manifest's `sessionApprovals` field is gone: no agent's own "allow always" is used.

## Consequences

- Easier: one rule to learn, which the item's words state; a session's leave holds for every agent and every tool,
  and an answered card is not followed by the same question.
- Harder: `commands` reaches as far as ADR 0061's did, now for the built-in agent's unsandboxed commands and for
  Codex's and ACP agents' too. Once allowed, nothing stands between the agent and the person's computer for the rest of
  the session; what it ran is in the panel, and the turn's checkpoint undoes only the project's files. The built-in
  agent no longer keeps the network for one program, which was narrower but asked again for each program.
- The plan's tainted turn ([the built-in browser](../tech/built-in-browser.md)), in which a turn that read a page asks
  again whatever the session allows, would be one check in `keeping`.

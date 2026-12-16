# 61. Claude Code may run every command for the session

> **Status:** Superseded by [0062](0062-every-agent-asks-leave-the-same-way.md)

Whether the person can let Claude Code run its commands beyond the sandbox without a card for each, and how far that
reaches. Amends [ADR 0038](0038-claude-code-asks-through-the-studio-and-has-a-shell.md), which allowed a command once
or denied it, never for the session.

## Context

ADR 0038 refused "for this session" on a command's card because allowing a kind of command reaches further than the
person read: allowing `rm tmp.txt` by its prefix would allow `rm -rf ~`, and `python -c` runs anything. On Windows
Claude Code has no sandbox, so every command it does not itself judge read-only is a card. A task that reads a file a
few times with `python -c` or builds and checks a project stops for the person at every step, and they answer the same
card again and again.

## Decision

- **A command's card offers a third answer, "Allow all for this session"**, under the arrow beside Allow once. It
  allows no kind of command: it allows all of them, and says so, so it reaches exactly as far as the person read.
- **Once chosen, every later command of Claude Code's runs without a card** until the project closes, the agent changes
  or the agent is reset; the answer is kept in the project's in-memory session allowances
  (`shellAllowed`, as `claude:every-command`), never on disk.
- **Nothing else widens**: an edit outside the project and any other tool are still asked once or denied, an edit into
  a protected path is still refused, and the turn's checkpoint and the motions put back after it still guard the turn.
- The card's reason is unchanged: outside the sandbox a command can change any of the person's files and reach the web
  and programs such as Blender.

## Consequences

- Easier: a long task on Windows, or one that needs the network, asks once and then runs.
- Harder: after that answer nothing stands between Claude Code and the person's computer for the rest of the session;
  what it ran is in the panel, and the turn's checkpoint undoes only the project's files.
- The built-in agent keeps ADR 0037's rule (an unsandboxed command asked once or denied); the two agents' cards differ.

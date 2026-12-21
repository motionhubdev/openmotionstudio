# 70. The agent loop is a package other products share

> **Status:** Accepted · **Date:** 2026-12-21

Where the built-in agent's loop lives, now that a second product runs the same one.

## Context

[ADR 0039](0039-the-built-in-agent-runs-on-the-studios-own-loop.md) kept the loop and both wire protocols as the
Studio's own code. DSH Teamwork's assistant, a hosted service by the same maintainers, wrote the same loop again in Go:
the same two protocols, compaction, words sent mid-turn, and rules for when to stop. Each has fixed faults the other
still had. The two differ in what surrounds a turn: the Studio keeps files on one computer, for one person, with a
film's tools; Teamwork keeps rows many processes share, for a team, with permissions checked on its server.

## Decision

- **The loop is a package in this repository, `packages/harness` (`@motionhub/harness`), under Apache-2.0.** The Studio
  takes it through the workspace; another product takes an exact version from npm once it needs one.
- **It holds the rules that would hold in another product**: a turn, the model protocols, what of a conversation is sent
  and what takes its place when it grows long, when a turn has got nowhere, the plan it shows, and what a conversation
  does next (`nextAction`) from the records a host reads.
- **A tool may wait for the person without holding the turn** (`WAITING`): the turn ends, and a later one goes on from the
  answer the host put in the conversation. The Studio does not use it: its cards hold the turn, in one process on the
  person's computer. A service whose process may be replaced at any time has to. The calls the model asked for beside
  it still run. While a turn waits another may run: the host then answers the waiting calls as still waiting, and brings
  the decision back in a turn of its own, since a call takes one result.
- **A call whose result was never kept is not said to have been skipped.** It may have run before the process ended, so
  the model reads that it may or may not have, and is told to check.
- **It holds nothing a product owns**: no disk, database, window, tool, permission or word the person reads. It says how
  a turn ended (`TurnEnd`), and the host says it to the person. A host gives it `fetch`, the tools and what keeps the
  conversation.
- **The interface behind which every agent runs stays the Studio's** (`AgentSession`, now in `agent/external.ts`). The
  person's own coding agents bring their own loops, and the package knows nothing of them.
- The conversation keeps the Anthropic Messages shape, as ADR 0039 decided.

## Consequences

- A fix to the loop reaches both products, and a change to it has to suit both: what suits only one goes in its host.
- A published version is an interface somebody else pins, so once it is published, a break is a new minor version.
- The two hosts still write their own queue, storage and approvals. A layer over a folder and a database would be harder
  to keep than the two.
- Moving the package to a repository of its own was rejected: every change would then be two pull requests, before there
  is a second contributor to want it.

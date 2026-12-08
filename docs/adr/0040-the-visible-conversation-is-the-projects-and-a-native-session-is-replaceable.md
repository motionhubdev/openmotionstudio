# 40. The visible conversation is the project's, and a native session is replaceable

> **Status:** Accepted · **Date:** 2026-12-08

Where the conversation the person sees lives for every agent, what an agent's native session is, and what a switch of
agent does to each.

## Context

Until now each kind of agent kept the conversation differently. An outside agent's panel items were kept in
`.oms/agent.json` beside its thread, since the agent keeps its own record in its own form. The built-in agent's panel
was rebuilt from its protocol messages in `.oms/session.json` by `transcript()`, so whatever the panel showed that the
messages do not hold (a `marker`, an approval card, a plan as it was placed) was lost on a reload. Switching agent
replaced the binding with an empty one, so the person lost the conversation they could see. The agent harness plan
(`docs/tech/agent-harness.md`, "Continuity across agents") makes the panel's items the conversation for every agent,
and an agent's native session replaceable state, so a lost session or a new agent goes on from the project with a
handoff instead of starting the person's conversation over.

## Decision

- **The visible conversation is the panel's items in `.oms/agent.json`**, for every agent: `{ kind, thread?, items }`,
  the agent the project talks to, an outside agent's thread, and the items. They are folded from the turn's events by
  `applyEvent` as the panel folds them, the person's message added when it is sent and steered words when they are
  taken, and saved when the turn starts and by `finishTurn` when it ends. `CHANNELS.conversation` reads them, and
  nothing rebuilds them from a native session.
- **A native session is the agent's own state, which the Studio may replace**: an outside agent's thread (its record is
  the vendor's, in its own place), and the built-in agent's `.oms/native-session.json` (`NATIVE_SESSION` in
  `agent/builtin.ts`), the protocol messages it sends. No thread, or no messages in `native-session.json`, means there
  is no native session yet. An earlier release's `.oms/session.json` is never read or written again.
- **A switch of agent keeps the items and ends the native session.** A `switched` marker joins the items ("Now talking
  to Codex.", the agent's name as its plugin writes it; for the built-in agent "Now talking to the built-in agent."),
  the thread is dropped and `native-session.json` emptied. Switching back to an agent opens a new native session for it too:
  no per-agent native sessions are kept.
- **New conversation and a restored checkpoint** set the items aside (New conversation archives them among past
  conversations) and clear the native session, for every agent alike.
- **Undo** takes the built-in agent's last turn out of both its items and its native session; an outside agent's stays
  in its own record, and the items say so.

The items stay beside the binding rather than in a file of their own: they change with it (a switch writes both), and
one file is one write for a turn's end.

## Reason

- The person sees one conversation with the project, whichever agent answered each turn; the agent behind it is a
  choice they can change without losing it.
- Keeping what the panel showed, not what can be rebuilt, is what lets a marker, a plan as it was placed and an
  approval card survive a reload, and leaves one reading path instead of two.
- A native session the Studio does not depend on can be lost, compacted or replaced (a switch, a vendor's expiry)
  with a bounded handoff from the project, which `claude/handoff` builds.

## Cost

- A project from before opens with an empty panel and a fresh built-in session: its built-in conversation stays in
  `.oms/session.json`, untouched and no longer read. The file is not migrated, so neither the person nor the agent
  sees those words in the Studio again.
- After a switch, the new agent knows nothing of the conversation until the handoff lands: the items are the person's,
  not yet the agent's.
- The built-in agent's stills are kept twice, in its native session and in the items, as an outside agent's are in its
  own record and the items.

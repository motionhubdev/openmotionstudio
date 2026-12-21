# 69. The Studio queues messages by project

> **Status:** Accepted · **Date:** 2026-12-21

How a person sends another instruction while an agent works, without giving two agents the same film to edit or
silently sending a draft to a different session.

## Decision

- **Queue by default.** A message sent while a turn runs waits for its own turn. The Studio orders the messages,
  regardless of the agent. Moving a message to the front changes the order, not the running turn. Pausing the queue
  holds future turns; stopping the agent interrupts the current one. Stop and send explicitly puts the new request
  first and waits for the interrupted turn to finish before starting it. It does not release a paused backlog.
  None of these actions undoes an edit.
- **Steer only by choice.** A session that takes additional text can accept a correction inside the running turn.
  Never treat a request for a new command, a change of skills, references or marks as a plain-text correction.
  No second writer starts. A lost acknowledgement is not evidence that an agent refused a message: do not
  automatically send it again. See [the agent harness](../tech/agent-harness.md) for the individual protocols.
- **Keep unsent work local.** The main process owns one queue per resolved project folder in the Studio's userData,
  separate from both the conversation ([ADR 0040](0040-the-visible-conversation-is-the-projects-and-a-native-session-is-replaceable.md))
  and the agent's native session. Queuing is not sending. A message that has not started can be edited, reordered
  or removed without changing history. A project copied or exported does not take these instructions with it.
- **Check before advancing.** Only one turn runs per project. An ordinary failure or stop pauses the queue.
  A pending question or approval takes precedence: a waiting instruction is never its answer. Check the selected
  command and any marked preview again before sending; a mismatch requires the person's attention.
- **Closing is not quitting** ([ADR 0068](0068-home-and-project-editors-have-separate-windows.md)). Work can
  continue without an editor window. Save pending messages, not permission to run them: a restored queue starts
  paused, as does a queue kept across a change of agent. The person decides when to resume.

## Why and cost

A single draft in the composer cannot preserve a sequence of edits in the background. Having each agent manage
that sequence would also change what Enter does whenever the person switches agents. The Studio can give every
agent the same ordering and stop rules, at the cost of keeping unsent content on this computer and checking that
its context still applies. The queue is neither a portable part of the film nor a way to replay an interrupted turn.

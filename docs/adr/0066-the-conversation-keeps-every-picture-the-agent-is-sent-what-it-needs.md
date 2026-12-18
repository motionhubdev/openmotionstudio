# 66. The conversation keeps every picture; the agent is sent what it needs

> **Status:** Accepted · **Date:** 2026-12-18

Where a picture of a conversation is kept, and which pictures reach an agent's context and at what size. The
[assistant panel](../tech/assistant-panel.md) and the [agent harness](../tech/agent-harness.md) describe how.

## Context

A picture reached the conversation in two ways that were one: what a tool or the person gave was sent to the agent and
shown in the panel as the same data URL. The two needs differ.

- **The panel is the record.** A still, a reference's contact sheet, a page's screenshot, a marked frame, a picture
  one of the person's MCP servers answered with and a picture an agent generated are what the person looks back at,
  and they were kept unevenly: inline as base64 in `.oms/agent.json` where kept at all, at the size the model was sent.
- **The context is a cost paid on every request.** Pictures were sent at up to 1280 px, a server's at whatever size it
  answered with; a coding agent of the person's keeps every picture in its own thread for good. A Codex thread of 24 MB
  and a Grok session sending 2.8 MB a request, both mostly pictures, broke off again and again on a slow proxy while
  the same Codex, with a short thread, worked.

## Decision

**The conversation keeps every picture whole, as a file.** A picture the panel shows is written once to
`.oms/pictures/<sha256>.<ext>`, in the format it came in (a frame as PNG, a screenshot or a sheet as JPEG, a server's or
an agent's as it was), and the conversation names it by its address on the preview scheme
(`oms-preview://picture/<name>`), not by its bytes. A still, a marked frame and a browser screenshot are kept as the
Studio took them, before any shrinking. The scheme serves those names and nothing else of `.oms/`; a film's page cannot
reach them.

**An agent is sent a picture only when it needs it to decide.** The pictures that reach an agent are those it asked
to see (still, study_reference, browse_shot, read_file of a picture of the project, a picture an MCP tool it called
answered with) and those the person sent (a marked frame). read_file is on the Studio's MCP server for every agent,
and the film skill tells an agent to look at a project's picture with it, never by opening the file whole with a tool
of its own, which the Studio cannot shrink. What the Studio keeps for the agent (save_media, a generated picture saved to `media/`) is said in
words, with its path; the agent looks with still when it needs to.

**What is sent is shrunk, never grown.** Every picture sent is at most 1024 px wide and 1536 px tall, as JPEG at
quality 75; a smaller one keeps its size. A mark with a box is sent its frame and, beside it, the boxed region at up
to the same size, so a detail is no smaller than it was at 1280 px.

**The built-in agent's requests drop older pictures; another agent's keep theirs.** The Studio builds every request
of the built-in agent, and keeps the latest three pictures of tools in it (`pruneStills`). A coding agent of the
person's keeps its own thread: what was sent cannot be taken back, and only its Compress or a reset lightens it.

## Consequences

- `.oms/agent.json` holds addresses, not base64; an earlier release's inline pictures are still shown as they are and
  never rewritten. `.oms/pictures/` grows with the conversation and is never pruned by the Studio; a reset keeps it,
  as it keeps the items.
- A picture is kept by the main process as the event passes to the panel; the write is not waited for, and a failure
  is logged and the picture shows missing.
- A model sees less of a large frame than before (1024 px, not 1280 px); a boxed mark makes up for it where detail
  matters. A small screenshot is not enlarged.
- A coding agent's own generated pictures (Codex's image tool) enter its thread at full size; the Studio keeps them
  for the panel but cannot shrink what the agent holds.

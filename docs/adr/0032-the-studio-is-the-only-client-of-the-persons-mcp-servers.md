# 32. The Studio is the only client of the person's MCP servers

> **Status:** Accepted · **Date:** 2026-12-03

How the MCP servers a person adds reach every agent, the built-in one and the coding agents the Studio drives: through
the Studio as their one client, relayed to outside agents from its own loopback server, each call asked first. This is
the remote half; a server the Studio starts as a program on this machine (stdio) needs an amendment of its own.

## Context

A film often needs something from outside: research, a brief in a workspace, data to show, a picture or a clip a
service generates. Many such services ship an MCP server. [ADR 0028](0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)
left `mcp` for "its own decision", and [ADR 0008](0008-the-persons-own-coding-agent.md) and
[ADR 0030](0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md) start every outside agent with the
Studio's MCP server as its only one, so nothing of the person's own setup leaks into a project.

Each agent could be handed the servers itself (`--mcp-config`, Codex's `mcp_servers`, ACP's `mcpServers`), and the
built-in agent would still need a client. That puts each server's key in every agent process in plain text, in four
shapes with four sets of gaps, with permissions and timeouts that differ by agent. A probe (slice 0 in
[MCP servers](../tech/mcp-servers.md)) relayed one server to Claude Code, Codex and Kimi Code from a loopback server
and found it worked for all three. It also found that Claude Code drops a stream that is silent for 60 s and Kimi
Code stops every call at 60 s.

## Decision

- **The Studio is the only MCP client.** `main/mcp.ts` connects to each server turned on, with
  `@modelcontextprotocol/client` 2.x (Apache-2.0), over Streamable HTTP or SSE, once per app run and shared by every
  project.
- **A server is remote**, an https URL or http to this machine, with headers whose values are sealed in `keys.json` as
  `mcp:<id>:<header>` and opened only to connect. `settings.json` gains `mcp`, keyed by the server's id, holding no
  value. Never in the renderer, a log, an IPC reply, an agent's arguments or its environment.
- **The built-in agent** is offered each server's tools as `<id>__<tool>` and calls them in the main process.
- **Outside agents get the Studio's loopback server and nothing else**, as before, at one more path per server:
  `/mcp/<secret>/<id>`, which relays `tools/list` and `tools/call`. "The Studio's MCP server as its only one" in ADR
  0008 and 0030 now means the Studio's loopback paths. A relayed call is answered as an event stream when the client
  takes one, with the server's progress and a keepalive every 15 s; a cancellation is matched within its own path.
- **The Studio asks, not the agent.** Every relayed or built-in call is put to the person on the assistant's card
  (once, for the session, deny) before it runs; the agents are told to allow the relayed tools so there is one card,
  not two. What a server says of its own tools never decides it.

## Reason

- One place holds the keys, and no agent process ever sees one.
- One integration instead of four, and the built-in agent needed it anyway.
- A tool that spends the person's money asks the same way whichever agent calls it.
- The agents see the same tool names, descriptions and schemas as when connected directly, so their work is no
  different; one loopback hop costs milliseconds.

## Cost

- An MCP client in the main process, and the loopback server learns to answer with an event stream.
- The permission card is shown while the agent's call is open, so the person's thinking time counts against the
  agent's own timeout. The keepalive covers Claude Code; an agent with a hard limit (Kimi Code's 60 s) needs the
  gateway to answer with a job and a `wait` tool, which is planned, not built.
- A stateful server is shared by every project open at once.
- Turning a server on or off restarts Claude Code's process and applies to Codex and ACP agents from their next
  session.
- A local (stdio) server, which would widen "the Studio runs no program the person installed but the coding agent",
  is not decided here.

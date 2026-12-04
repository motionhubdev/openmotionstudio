# 33. A local MCP server runs through a runtime the person installed

> **Status:** Accepted · **Date:** 2026-12-04

Whether, and how, the Studio starts an MCP server as a program on this machine (stdio), the half
[ADR 0032](0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md) left undecided.

## Context

Many MCP servers are local programs a client starts and talks to over stdin and stdout. Some vendors ship no other
kind (Brave's search, MiniMax's media tools), and a client's configuration (`{"mcpServers": {...}}`, as Claude Code,
Claude Desktop and Cursor write it) is mostly such programs, started with `npx` or `uvx`. CLAUDE.md says the Studio
runs no program the person installed but the coding agent they connect, and starts no npm, Node or project CLI. A local
server through the Studio's gateway is a program it starts, so it widens that rule.

The alternative, handing each coding agent the server to start itself, was turned down in ADR 0032: it puts the
server's key in every agent's environment and leaves the built-in agent without it.

## Decision

- **The Studio starts a local MCP server the person added or installed, and nothing else beside the coding agent.**
  It is started on first use, once per app run, shared by every project, and ended when its settings change or the
  Studio quits.
- **Through `npx` or `uvx` only**, a runtime the person installed: Node's `npx` (npm's `npx-cli.js`, run by the `node`
  beside it) or uv's `uvx`. Each is found where its vendor's installers put it (`main/mcp-stdio.ts`), never along PATH
  or in a project, as a coding agent is (ADR 0030). The Studio bundles neither and installs neither: a runtime not found
  is said in Settings, with the page to get it.
- **A recommended local server pins its package's version** in its plugin (`stdio.package`, `name@1.2.3`); a custom one
  runs the arguments the person gave.
- **Its environment is declared, not inherited.** The child gets the platform's few variables a program needs to run
  (the client package's list: PATH, HOME or USERPROFILE, TEMP and the like), the person's proxy and package-index
  settings, the runtime's own folder first on PATH, and the variables its plugin or the person declared. Every declared
  value of a custom server, and a recommended server's key, is sealed in `keys.json` as `mcp:<id>:<NAME>` and opened
  only to start it. Its working folder is the home folder.
- **Its output is bounded.** What it writes to stderr is kept to its last 4 KB, with every value it was given masked,
  and written to `main.log` only when it fails or exits.

## Reason

- Most MCP servers are local, and some vendors ship nothing else.
- `npx` and `uvx` fetch a pinned package and run it with nothing installed by hand; together they cover nearly every
  server people configure. A runtime found where its vendor puts it is the same rule the coding agents follow.
- A declared environment keeps the Studio's own state and the person's other secrets out of a program the Studio did
  not write.

## Cost

- A program from npm or PyPI runs with the person's rights. The Studio says so on the form; a recommended one is a
  vendor's own package at a pinned version.
- A person whose Node or uv is installed somewhere the Studio does not look (fnm, Volta, a custom prefix) cannot add a
  local server until it learns that place.
- `node`, `python`, `docker` and programs by path, which some configurations use, are refused for now.
- The first start of a package downloads it, which can take tens of seconds; a turn does not wait for a server longer
  than 30 s, and the server is there from the next turn.

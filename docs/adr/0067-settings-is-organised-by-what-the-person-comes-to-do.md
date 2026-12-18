# 67. Settings is organised by what the person comes to do

> **Status:** Accepted · **Date:** 2026-12-18

How Settings is divided: which sections it has, where a plugin is added and removed, and what replaces the Plugins page
of [ADR 0029](0029-a-plugin-is-installed-from-a-catalogue-the-studio-trusts.md).

## Context

Settings had six sections (General, Local Agents, Model Providers, Voice Services, MCP Servers and Plugins), and
Home's sidebar listed them. Three problems came from that shape:

- **Two entries for one thing.** A coding agent or a voice service had a row in its own list and a tab in Plugins, each
  with a Settings or Set up that opened the other; a person setting one up went back and forth between them.
- **A plugin read as a program.** "Uninstall" on the Plugins page read as removing Claude Code or Codex from the
  computer; it only takes the Studio's plugin away.
- **The words were the builders'.** "Local Agents" and "Model Providers" are two ways of choosing the same thing, the
  assistant that makes a film; "MCP Servers" names a protocol, not what it gives the agent; skills, the person's own
  work, sat under Plugins.

## Decision

Settings is five sections, in this order: **Assistants**, **Voice**, **Tools**, **Skills** and **General**. Home's
sidebar keeps the five at its foot, expanded, so each is one click away.

- **Assistants** (创作助手) is one list in two groups: coding agents on this computer, on their own sign-in, and model
  services, an API key that runs the built-in agent. **Add an assistant** opens a dialog offering the agent plugins not
  yet added and the service tiles; adding an agent opens its page, choosing a tile opens the key form.
- **Voice** (配音) keeps My voice and the services; **Add a voice service** offers the voice plugins not yet added.
- **Tools** is the MCP servers' page, renamed for what they give the agent.
- **Skills** is its own page: the person's skills, then the skills built into the Studio, which every agent is given.
- **General** keeps theme, language, launch at login, updates, the workspace folder and diagnostics.
- **There is no Plugins page.** A plugin is added from its list's Add dialog and removed at the foot of its own page,
  as **Remove from the Studio**, saying that the program on the computer is not uninstalled. Removing a voice that was
  set up asks first, as uninstalling did. The plugin mechanism of ADR 0029 (`plugins()`, `installPlugin()`,
  `uninstallPlugin()`, `removed.json`) is unchanged; only where a person reaches it moves.

## Consequences

- Easier: one place for each thing a person sets up; adding and removing are where the thing is managed; the words say
  what a section does for a film.
- Harder: a person can no longer see every plugin the catalogue offers on one page; a required plugin or a built-in
  skill is seen only on its own section.
- Expensive to change: the five sections as the names the help, the error messages and the onboarding point to.
- Rules out: a second entry for an agent or a voice; the word "uninstall" for taking a plugin out of the Studio.

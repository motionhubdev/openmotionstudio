# 28. The Studio's providers and skills are plugins of its own

> **Status:** Accepted · **Date:** 2026-12-01

How the Studio is extended with model providers, voices, skills and later MCP servers: as plugins in one framework,
built in-house first, with no contract offered to anyone else until it has settled.

## Context

Motions are already packages: taken from motionhub, checked against a SHA-256, kept in the project with a lockfile.
Everything else the Studio can be extended with is written into its code:

- nine model presets in an array in `settings.tsx`, over two protocols called from `agent/model.ts` and `agent/openai.ts`;
- four voice providers as four branches of a `switch` in `voice.ts`, with `VoiceKind` a closed union in `shared/api.ts`;
- one skill, `film/film.md`, imported as text.

A new provider or voice is a release of the Studio. The developer wants the Studio to ship a few of each, with more
installed later, official or from others, as motions are. DSH (DeepSeek Harness) and Remotion Studio were studied for
this:

- **DSH** loads plugins as Cordis packages installed with pnpm into the host process. They register tools, skills, model
  adapters and UI panels, with full Node and access to credentials; its own boot code says its version checks are no
  sandbox. The cost seen in its code: an API that changed under its plugins, install-script approvals, restarts, and
  the only integrity check (a SHA-256) added by a separate team server.
- **Remotion Studio's Packages** is a fixed list of first-party npm packages, installed into the project at Remotion's
  exact version by the project's own package manager. It has no runtime plugin API at all.

## Decision

- **A plugin is a folder with an `oms.json`**: its id, kind, name, version, and for a kind that carries code, its entry
  file, the hosts it may reach and how each credential is sent. Kinds, in the order they are built:
  - `voice`: code. Speaks a line and lists voices, answering the one shape of `Speech` and `Word` that `voice.ts` has now.
  - `model`: data. A preset over one of the Studio's protocols: `{protocol, baseUrl, model, images}`.
  - `skill`: data. Markdown the agent is given, under [ADR 0026](0026-a-motion-decides-the-look-not-what-a-film-may-claim.md)'s
    split between what may change a film's look and what holds in every film.
  - `mcp` comes after these and needs its own decision: a local server is a program the person installed, which the
    Studio does not run today (CLAUDE.md).
- **A model protocol is not a plugin.** Anthropic's Messages and OpenAI's Chat Completions are the Studio's own code
  (`agent/model.ts`, `agent/openai.ts`), run in the main process as they were before plugins. The protocols a
  service can speak are few and change slowly, and a new one is a release of the Studio; what varies is which service
  is reached, which a model preset says by naming one of them.
- **Everything the Studio ships is a plugin in this framework**, loaded the way any plugin will be: from
  `resources/plugins/`, by its manifest, never imported by the main process. A new voice or provider is a new plugin
  folder, not a new branch. A kind is built only with the plugins it already has: four voices, nine presets, one skill.
- **A plugin's code never runs in the main process**, the Studio's own included. Each runs, when first needed and until
  idle, in its own sandboxed page (`sandbox`, no Node, its own session partition) on an `oms-plugin:` scheme that serves
  only its folder. Its network is limited to the hosts its manifest names; the main process refuses any other request
  in that partition. It talks to the main process through one message port given by a fixed bridge of the Studio's own,
  and every message is checked there.
- **A plugin never holds a key, and never makes a request itself.** Every request it makes is made by its host: an
  HTTP request is proxied by the main process (or `oms`), a socket is opened by the host and relayed. The key stays
  sealed in `keys.json` and is added there, as the manifest says (`Authorization: Bearer`, `xi-api-key`,
  `Ocp-Apim-Subscription-Key`), only to a request bound for that plugin's hosts.
- **Nothing on disk moves.** A plugin's id is unique within its kind and is the value people's files already hold: `azure`, `elevenlabs`, `minimax` and
  `openai` in `settings.json`'s `voices`. A model preset is copied
  into `settings.json` when the person adds it, as today, and is theirs from then on.
- **No contract is offered yet.** The manifest and the bridge's messages carry a version and may change in any release.
  The Studio loads plugins only from its own resources: no install, no catalogue, no third-party plugin. Opening it is
  a later decision, once every kind above runs inside the framework. It will need signatures checked on load (a folder
  in userData is writable by any program of the person's), a reviewed path from source to build, and revocation.

## Reason

Building the framework in-house first lets it be shaped by the eleven implementations the Studio already has, and
changed freely while it is wrong, without a public API that DSH's history shows is expensive to break. Running even the
Studio's own code in the sandbox is deliberate: an API shaped for the main process (Node buffers, direct calls, shared
objects) would not survive being moved behind a message port later, and the boundary is what makes a third-party plugin
safe to open at all, more than any review. Keys stay out of plugins so that "a key never leaves the main process"
stays true whoever writes the plugin.

The model protocols were built as plugins first (slice 3 of [plugins](../tech/plugins.md)) and moved back: run in a
page, a protocol needed the SDK in that page, a page for each provider so two keys on one address could not meet, and
a bridge that streams and cancels, all to isolate code that is the Studio's own and changes with each release of it. A
model's key is therefore used in the main process, as it was in v0.1; a voice's never is.

## Cost

- A sandboxed page per running plugin: memory and a start-up delay on its first call, kept down by starting it lazily
  and closing it when idle.
- Every voice moves out of the main process: Node's `Buffer` becomes `Uint8Array`, and calls become messages. Proxying every request costs a hop through the main process, and Azure's
  socket is relayed frame by frame.
- `oms` uses the same voices (`apps/cli/worker.ts` imports `voice.ts`) and has no Electron. It runs a plugin in the
  headless Chrome it already drives ([ADR 0021](0021-the-studio-draws-stills-and-exports-in-the-headless-chrome-oms-uses.md)),
  with its network still shut, answering each request through the DevTools protocol's request interception: two hosts
  for one plugin. The checks behind this choice are in [plugins](../tech/plugins.md), slice 0.
- A framework with no outside user can grow abstractions nobody needs. The guard: a kind exists only with the plugins it
  already has, and the manifest holds only what those plugins use.
- Positioning's "no plugin marketplace" now reads "not yet": opening the framework is its own decision.

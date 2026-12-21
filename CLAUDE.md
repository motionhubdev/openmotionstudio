# OpenMotionStudio

An open-source (Apache-2.0) desktop IDE for making motion video with an agent: a person opens a folder, picks a motion
from motionhub.dev, talks to an agent on the model and provider of their choice, watches it play, points at what to
change, and exports an MP4. A film is `film.tsx`, drawn by the Studio's one engine, `@motionhub/runtime`
([ADR 0005](docs/adr/0005-the-studio-has-one-engine-its-own.md)). Read [`docs/prd/positioning.md`](docs/prd/positioning.md) and
[`docs/tech/architecture.md`](docs/tech/architecture.md) first; the decisions are in [`docs/adr/`](docs/adr/).

## Stage: First public release

**OpenMotionStudio v0.1.0 is public.** The published installers are available on GitHub Releases.

- **Iterate fast; carry no history.** An on-disk format may change without migrating or reading what an earlier release
  wrote. Leave the old files where they are (never delete them) and say in the changelog entry's Breaking and Upgrade
  what a person loses and how to keep it.
- **Build vertical slices, not layers.** One path working end to end (open a folder → agent → preview → MP4) teaches more
  than three layers that have never met. A layer with no caller is a guess with a build step.
- **Replace a wrong design; never wrap it.** No flag beside the old path.
- **Test the decisions, not the scaffolding.** Pin what would be expensive to get wrong silently: what reaches the disk
  and where, keys, the IPC surface, the preview bridge, the provider protocol translations. Leave code about to be
  rewritten uncovered on purpose.
- **The gate runs before every push.**

The floor holds in every stage: never lose a person's files, never leak a key, never swallow an error.

## The smallest change that works

The goal is a repository that stays easy to read, to change and to trust; the means is keeping it small. Every file,
concept and indirection is something the next reader has to load.

- **Extend before you add.** A new file, module, package, dependency, setting or IPC channel has to earn itself against
  putting the change where the code already is.
- **Build what was asked.** No option, abstraction or generalisation with one caller today, and no interface with one
  implementation: the engine contract was deleted for that reason when the Studio kept one engine (ADR 0005).
- **Deleting is part of the change.** Code, docs and tests a change made unreachable go in the same commit.
- **Small is the means, not the goal**: never buy a smaller diff with cryptic names, skipped tests, dropped error handling
  or a known bug. When the smallest version is the wrong answer, say so and let the developer choose before writing it.

## Language

**Everything a developer reads is English**: code, identifiers, comments, docs, test names, commit messages, PR text.
Words a user reads in the app are English in the code and translated through `t()` (`src/renderer/src/preferences.tsx`),
with the Chinese for each in `src/shared/translations.ts`, keyed by the English. A new message gets its Chinese in the
same change; `i18n.test.ts` fails on a label left outside `t()` or a message without a translation. A film's words, a
project's or a motion's names, a model's reply and identifiers are never translated.

**Reply to the developer in Chinese** in a coding session: explanations, plans, questions and the report at the end of a
task. A commit message, a doc or a comment quoted inside the reply stays English. A message written in English, or an
explicit ask for English, switches the reply.

## Commands

Use the Node version in `.nvmrc` and the pnpm version in `package.json` (`corepack enable`). `pnpm install` from the root
installs the workspace; Electron's binary is fetched by `pnpm dev` and `pnpm package` (`install-electron`).

```bash
pnpm dev              # the desktop app with hot reload (electron-vite)
pnpm typecheck        # the gate, in CI's order: typecheck → test → build
pnpm test
pnpm test:ui          # a build, then Home, Settings, the select and both languages driven in hidden Electron windows
pnpm playbooks        # a build, then each built-in playbook's cover taken again (after changing one)
pnpm build            # the preview core into resources/preview/, then main, preload and renderer into out/
pnpm package          # an installer for this platform into apps/desktop/dist/ (unsigned without signing secrets)
```

**The gate is `pnpm typecheck && pnpm test && pnpm build`**, and CI (`.github/workflows/build.yml`) runs it on macOS,
Windows and Linux before packaging. Run it before every push. Tests are Vitest and live beside the code in
`__tests__/`; a suite that needs the DOM opts in with `// @vitest-environment jsdom`.

Signing is driven by CI secrets, and a build without them is unsigned: `CSC_LINK` and `CSC_KEY_PASSWORD` (the macOS
Developer ID certificate), `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` (notarisation), and the
`SIGNPATH_API_TOKEN` secret with the `SIGNPATH_ORGANIZATION_ID` variable (Windows, signed by SignPath Foundation on a
release only: [`docs/ops/code-signing.md`](docs/ops/code-signing.md)). Each is set whole or not at all: CI refuses a
certificate without its password, a password without its certificate, part of Apple's credentials, or half of
SignPath's before it packages (`apps/desktop/scripts/check-signing.mjs`). Never commit a certificate or a key.

## Architecture rules

The shape is [`docs/tech/architecture.md`](docs/tech/architecture.md). What every change keeps true:

- **The main process is the only one that touches the disk, the network and child processes.** The renderer runs with
  `contextIsolation`, `sandbox` and no Node; it reaches the main process only through the preload bridge
  (`apps/desktop/src/preload/`), whose API type is `StudioApi` in `src/shared/api.ts`. A new capability is a new method
  there, validated in the main process: the renderer is not trusted with paths it was not given by a dialog.
- **A film's code is an agent's**: it runs only in a sandboxed frame or an offscreen window on the `oms-preview:` scheme,
  which serves nothing but the Studio's preview scripts, the film's build and the project's own files and lets it reach
  nothing beyond the scheme, and never gets the preload bridge
  ([ADR 0004](docs/adr/0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md)). The renderer's network
  exceptions are posters from motionhub.dev, and playbook posters from openmotion.studio.
- **A web page the agent browses is a page of the web's, not the Studio's**: it opens only in the built-in browser, a
  view the main process owns in the `persist:oms-browser` partition with no preload, driven over its debugger; the
  agent changes a page only by declared edits, never by code of its own, and a new site, this computer's network and a
  click that sends, pays or deletes are asked of the person first
  ([ADR 0051](docs/adr/0051-the-agent-browses-in-a-view-of-the-studios-own.md)).
- **The folder is the truth.** The Studio's own state for a project is `.oms/` inside it, ignored by git; the
  app's own state (recent projects, settings) is in Electron's `userData`; bounded runtime diagnostics are in
  Electron's app log directory. Nothing else is written.
- **A key is sealed with `safeStorage`** (the OS keychain's secret) and kept only as ciphertext in `keys.json` in
  userData, opened at the moment of a call. Never in plain text in a file, a log, an IPC reply, an error message or a
  project.
- **The Studio runs no program the person installed but the coding agent they connect**: it bundles, plays and exports
  a film itself (`src/main/film/`, with the ffmpeg it ships), and starts no npm, Node or project CLI. The one exception
  is a coding agent of the person's that the Studio's plugin catalogue lists and they chose (`claude`, `codex`, or an
  agent speaking the Agent Client Protocol, as `kimi`, `agy` or `dsh`), found where its vendor installs it (never along PATH
  or in a project), driven through a protocol the Studio has built in, with nothing fetched or bundled for it and never
  with their credentials in the Studio's hands ([ADR 0008](docs/adr/0008-the-persons-own-coding-agent.md),
  [ADR 0030](docs/adr/0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md)); and a local MCP server the
  person added or installed, started through their own `npx` or `uvx`, found the same way, with a declared environment
  and never in a project ([ADR 0033](docs/adr/0033-a-local-mcp-server-runs-through-a-runtime-the-person-installed.md));
  and a command the built-in agent's `shell` runs, in the OS sandbox (Seatbelt, or the distribution's bubblewrap found
  at its fixed path) writing only the project and its own temp folder, with no network and a declared environment that
  holds no key; whatever goes beyond the sandbox, and every command where there is none, is asked of the person first
  on the approval card ([ADR 0037](docs/adr/0037-the-built-in-agent-runs-commands-in-a-sandbox-and-asks-beyond-it.md)).
- **The motion format is motionhub's**, specified in `github.com/motionhubdev/motionhub`; a change to it lands there
  first. A project keeps its motions as `@motionhub/cli` does (`motions/@<scope>/<slug>/` and `motions.lock.json`), and
  the Studio never changes a copy taken from the hub.

## Documentation

`docs/README.md` is the index and `docs/design.md` the visual system (colour, type, the workspace's layout; a colour is
a token in `styles.css` and nowhere else); every other document is in exactly one category, named by the question it answers: `docs/prd/`
(what is built, for whom, why), `docs/tech/` (how it is built), `docs/adr/` (`NNNN-kebab-title.md`: which decision was
taken and what it cost), `docs/ops/` (how it is released and operated). Nothing else sits at the top of `docs/`, and the
root holds `README.md`, `CLAUDE.md`, `CHANGELOG.md` and no other prose.

- Names are lowercase kebab-case English, with no date, version or status in them.
- Every document opens with its title, one status line and one sentence saying which question it answers:
  `> **Status:** Current · **Updated:** YYYY-MM-DD` (`Draft`, `Plan`, `Current`, `Superseded by [x](x.md)`, `Archived`).
  An ADR's is `> **Status:** Accepted · **Date:** YYYY-MM-DD`; once accepted only its status changes.
- Conclusion first. Git is the version history: no version line or revision table inside a document.
- **A change that makes a document wrong fixes it in the same commit** and moves its `Updated`; adding, moving or deleting
  a document updates `docs/README.md` (one line each) and every link to it.
- **A plan is a document with `Status: Plan`** in the category it changes; when its work lands it is rewritten to
  describe what was built, or deleted. Working notes, status reports and session summaries are not documents.
- **A decision gets an ADR when undoing it later would be expensive**: a file or wire format, the film's format, where
  keys live, the shape of the app or its distribution.

## The changelog

`CHANGELOG.md` records every key change, newest first: a format or setting people's machines hold, a dependency moving a
major version, a platform or distribution change, the stage, and anything a user sees. A refactor, a test or a typo does
not. Each entry is `## YYYY-MM-DD — what changed` with `- **What:**`, `- **Why:**`, `- **Breaking:**` (or `None`),
`- **Upgrade:**` (or `Nothing`) and `- **Refs:**`, written in the commit that makes the change.

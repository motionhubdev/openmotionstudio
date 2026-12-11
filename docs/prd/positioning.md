# Positioning

> **Status:** Plan · **Updated:** 2026-12-11

What OpenMotionStudio is, who it is for, what it is instead of, what it will not do, and the smallest version worth shipping.

## What it is, and for whom

**OpenMotionStudio is an open-source desktop IDE for making motion video with an agent.** A person opens a folder, picks a
motion from [motionhub.dev](https://motionhub.dev) (or starts from none), talks to an agent running on the model and provider
of their choice, watches the result play live, points at what is wrong on the picture, and exports an MP4.

It has one engine, its own ([ADR 0005](../adr/0005-the-studio-has-one-engine-its-own.md)): a film is `film.tsx`, a React
component drawn by time with `@motionhub/runtime`, which the Studio plays, photographs and exports itself. There is nothing
else to install or license, and nobody chooses an engine before they have made anything.

A motion is the unit of look: its rules for the agent (`MOTION.md`), its tokens and its React components, which a film
uses through `@motionhub/runtime`. The Studio is where that format is made useful.

It is for people who make short explainers, product clips, social video and motion graphics and who want an agent to do
the drawing: people who make video rather than write code, who do not want to wire a terminal agent, a preview server and
a render script together by hand, and who want to choose (and pay for) their own model.

## Two ways in: the Studio and `oms`

The same film is made in either, and opened in the other as it is:

- **The Studio**, the desktop app, for a person who wants to watch, point and ask.
- **`oms`** (`@motionhub/oms`, [ADR 0016](../adr/0016-terminal-agents-author-films-through-the-oms-command.md)), a
  command and a skill for Claude Code or Codex, for an agent in the person's terminal or on a server. It goes from a
  brief to a finished MP4 on its own, as Remotion's or HyperFrames' command line does: it writes the film, checks it,
  photographs it and renders it, with the Studio's own build, preview core and export, in a pinned headless Chrome and
  the person's own ffmpeg. Opening the folder in the Studio, to refine it by hand and eye, is a choice, not a step.

## What it is instead of

- **Remotion Studio**: a preview and render UI for developers, with no agent, under a licence that companies pay for.
- **HyperFrames Studio**: a preview and editor for HTML compositions; its agent lives outside it, in a terminal.
- **A terminal agent beside a browser tab**: Claude Code or Codex writing files while a dev server reloads. It works, and
  it is what the Studio replaces: the agent cannot see what the person points at, the person cannot see what the agent
  looked at, and the model is the agent vendor's. For a person who wants the terminal anyway, `oms` gives that agent the
  Studio's format, checks and render instead of a dev server.
- **A hosted AI video service**: the Studio has no account, no credits and no server. The files stay on the person's disk
  and the model calls go from their machine to their provider.

## Non-goals

- **No hosting**: no accounts, no billing, no cloud render, no sharing links, no collaboration.
- **No hand editing of a component**: no keyframe editor, no property sliders on a component's internals. What a component
  draws is code, changed by asking the agent.
- **No image, video or music generation** of the Studio's own. Media the person brings is used as it is. Speech is
  the one thing the Studio makes: a film's lines, spoken by a voice the person picks ([ADR 0011](../adr/0011-narration-is-synthesized-per-line-and-times-the-captions.md)).
  A picture or a clip generated through a service the person connected as an MCP server (fal, say) is their choice, on
  their account, and lands in the project as media they brought ([MCP servers](../tech/mcp-servers.md)). So does a
  picture made by their own coding agent's image generation (Codex's), on that agent's account.
- **No NLE work**: no colour grading, masks or multi-track audio editing. Export and finish elsewhere.
- **No other engine.** A Remotion or HyperFrames project is not opened or converted; the Studio's films are its own
  (ADR 0005).
- **No plugin marketplace yet.** Motions come from motionhub. The Studio's own voices, providers and skill are its own
  plugins ([ADR 0028](../adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)),
  loaded only from its resources; opening them to plugins from others is a later decision.
- **No new motion format.** The Studio reads and writes the motionhub format as it is specified in `motionhubdev/motionhub`;
  a change to the format is made there first.
- **No agent vendor lock-in**, and no proxy of ours between a person and their model.

## The smallest useful version

One path, end to end, on macOS, Windows and Linux:

1. Install the desktop app, and start a film or a template copy in the default workspace, or open an existing folder.
2. Search motionhub, watch a motion's reel, and use it in the project.
3. Add a provider and a key (any server that speaks the Anthropic Messages or the OpenAI Chat Completions protocol),
   or connect a coding agent the person already uses: Claude Code, Codex, or one speaking the Agent Client Protocol
   ([ADR 0008](../adr/0008-the-persons-own-coding-agent.md), [ADR 0030](../adr/0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md)).
4. Ask the agent for a video. It writes the composition with the motion's components, looks at stills of its own work,
   and fixes what it sees.
5. Watch it play; mark a region or an element on the picture and ask for a change.
6. Export an MP4.

Local source checkpoints, structure navigation, read-only script lines, material import and sampled checks support this
path; see [the creator’s workflow](../tech/creator-workflow.md).

Left out of it: a timeline that edits, more than one composition per project, and auto-update. Sound, narration and
captions come after it, in [their own plan](../tech/sound-and-captions.md).

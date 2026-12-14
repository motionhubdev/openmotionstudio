# Documentation

Read [positioning](prd/positioning.md) first, then [the architecture](tech/architecture.md). The visual system is [design](design.md).

## Product

- [Positioning](prd/positioning.md) — what the Studio is, for whom, instead of what, and its non-goals.
- [Your own voice](prd/your-own-voice.md) — plan: a narration recorded and cleaned in the Studio, a take imported, a voice cloned by the person at MiniMax or ElevenLabs filling what was not recorded, My voice, the Voice view made over, and AI speech labelled in the export.

## Technical

- [Architecture](tech/architecture.md) — the components, the film, the agent, and the order of work.

- [The creator’s workflow](tech/creator-workflow.md) — examples, structure, references, recovery, assets and checks.
- [Sound, narration and captions](tech/sound-and-captions.md) — plan: music and effects in and out, captions from lines, a narration per line that times them.
- [Your own voice (technical)](tech/your-own-voice.md) — plan: what reaches the disk, the IPC surface, the microphone, the cleaning pipeline, cloning through MiniMax and ElevenLabs plugins, filling, the agent and `oms`, the export label, tests and slices.
- [Remaking a reference](tech/reference-remake.md) — a reference video studied by the agent, its look as a project motion and its shots in `shots.md`, compared beside the film; three slices.
- [The assistant panel](tech/assistant-panel.md) — how it was rebuilt in five slices: turns' tokens and time, turns as blocks, the coding agents' settings, the composer, questions and errors.

- [Plugins](tech/plugins.md) — the voices, coding agents, recommended MCP servers and the film skill as the Studio's own plugins, installed from its catalogue into userData and checked: voices in sandboxed pages (and oms's Chrome) that reach only their own hosts, keys added outside the page; the model protocols stay its own code.
- [MCP servers](tech/mcp-servers.md) — the person's MCP servers for every agent through the Studio as the one client and a loopback gateway: custom remote servers with sealed headers, allow, ask or off for each tool, media kept in the project, `save_media`, jobs with `wait` for an agent with a short timeout, recommended servers installed in one click with a cost card, local servers through npx or uvx (added by hand or by pasting a client's configuration), and remote servers signed in to in the browser.
- [Model services](tech/model-services.md) — the built-in agent's services picked from a catalogue built on models.dev (its models from openmotion.studio), a maker's regions and plans as choices, only models that read images and call tools.
- [The agent harness](tech/agent-harness.md) — one turn pipeline and session interface for every agent, plans and context as events, the conversation kept across agents, and the built-in agent on its own loop with steer, pruning, compaction and a sandboxed shell.
- [The built-in browser](tech/built-in-browser.md) — plan, slices 1, 4 and 5 built: the agent browses in tabs, at a desktop's or a phone's size, in a view of the Studio's own driven over Electron's debugger, the person watching and able to take over; pages edited by declared edits that hold, never by the agent's code; a web product recorded as takes of up to five minutes whose cursor the film draws, clips streaming by range; every page untrusted, new sites and sending clicks asked.
- [Blender and live 3D](tech/blender-and-live-3d.md) — Blender to an MP4 or a GLB: one project's scene, render jobs, models a film waits for, the GLB viewer, the Blender example, final verification and the acceptance regression.

- [Templates](tech/templates.md) — how templates are built: built in and My templates, the handbook (`HANDBOOK.md`), `.omt` to share one, and the catalog on openmotion.studio.
- [Desktop updates](tech/desktop-updates.md) — proposed update delivery, restart behavior and packaged upgrade tests.

## Operations

- [Code signing](ops/code-signing.md) — the signing policy, who approves, the privacy statement, and how CI signs a Windows release through SignPath.
- [Publishing oms](ops/publishing-oms.md) — tagging a version of `@motionhub/oms`, which CI publishes on npm, and the first version published by hand.

## Decisions

- [0001 The Studio is engine-neutral](adr/0001-the-studio-is-engine-neutral.md) — Remotion, HyperFrames or native; superseded by 0005.
- [0002 The Studio is an Electron desktop app](adr/0002-the-studio-is-an-electron-desktop-app.md) — why desktop, and why Electron over Tauri.
- [0003 A built-in agent on the person's own model](adr/0003-a-built-in-agent-on-the-persons-own-model.md) — our own loop, two protocols, the person's key.
- [0004 A film's code runs in a sandboxed frame on its own scheme](adr/0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md) — how agent-written code is isolated from the app.
- [0005 The Studio has one engine, its own](adr/0005-the-studio-has-one-engine-its-own.md) — a film is film.tsx on `@motionhub/runtime`; no adapters.
- [0006 A film is scenes of layers and lines](adr/0006-a-film-is-scenes-of-layers-and-lines.md) — `<Film>` of scenes; no declared animation; read at run time.
- [0007 Local checkpoints track agent source writes](adr/0007-local-checkpoints-track-agent-source-writes.md) — safe, local recovery without Git; its storage superseded by 0036.
- [0008 The person's own coding agent, through its own headless protocol](adr/0008-the-persons-own-coding-agent.md) — Claude Code or Codex as a second way in, with the person's sign-in.
- [0009 Each turn is logged with its tokens and time](adr/0009-each-turn-is-logged-with-its-tokens-and-time.md) — one line a turn in `.motion-studio/usage.jsonl`, tokens on one footing.
- [0010 A film's sound is `<Sound>` elements, mixed on export](adr/0010-a-films-sound-is-sound-elements-mixed-on-export.md) — dB and seconds in the scene tree, AAC; amended by 0017.
- [0011 Narration is synthesized per line, and times the captions](adr/0011-narration-is-synthesized-per-line-and-times-the-captions.md) — voices in Models, speech in `voice/`, captions from word times; amends 0006; amended by 0012.
- [0012 A narration speaks through the person's own voice provider](adr/0012-a-narration-speaks-through-the-persons-own-voice-provider.md) — no default voice: Azure, ElevenLabs, MiniMax or OpenAI, set up at the first narration; not Edge's guarded service.
- [0013 Each window owns a project](adr/0013-each-window-owns-a-project.md) — independent tasks and preview sessions; superseded by 0014.
- [0014 Project sessions outlive editor windows](adr/0014-project-sessions-outlive-editor-windows.md) — one tray-backed main window, movable dedicated editors, and background tasks on Home.
- [0015 New projects live in a default workspace](adr/0015-new-projects-live-in-a-default-workspace.md) — a configurable Documents location and a fresh directory for every new film or template copy.
- [0016 Terminal agents author films through the OMS command](adr/0016-terminal-agents-author-films-through-the-oms-command.md) — `oms` and a skill for Claude Code and Codex, on the Studio's own build and player.
- [0017 An export is encoded in segments and mixed in blocks](adr/0017-an-export-is-encoded-in-segments-and-mixed-in-blocks.md) — segments joined as they are, which `oms` resumes; sounds summed in JavaScript.
- [0018 A film plays on the web from a static folder](adr/0018-a-film-plays-on-the-web-from-a-static-folder.md) — `oms player` and `oms preview`: the preview core written whole into a sandboxed frame that loads nothing, kept to one mixed soundtrack.
- [0019 A film travels as one .oms file](adr/0019-a-film-travels-as-one-oms-file.md) — `oms pack` and Home's Import project: the project's own files in a motion package's reproducible tar, checked before they reach the disk.
- [0020 oms is published on npm from a tag](adr/0020-oms-is-published-on-npm-from-a-tag.md) — a tag on main packs the tarball once, drives it on three platforms and stages it for a maintainer's approval; superseded by 0045.
- [0021 The Studio draws stills and exports in the headless Chrome oms uses](adr/0021-the-studio-draws-stills-and-exports-in-the-headless-chrome-oms-uses.md) — one renderer for the Studio and oms, carried by the installer, several at once for an export.
- [0022 A film is drawn on the GPU where it can be](adr/0022-a-film-is-drawn-on-the-gpu-where-it-can-be.md) — the GPU found once a process, SwiftShader otherwise, `OMS_RENDER_GPU` to choose; the same frames per path.
- [0023 A dev build of the Studio can be driven from outside](adr/0023-a-dev-build-of-the-studio-can-be-driven-from-outside.md) — a control server and a script for making and testing films, in dev builds only; the same paths as the UI.
- [0024 A web player's clips are files beside its frame](adr/0024-a-web-players-clips-are-files-beside-its-frame.md) — `oms player` writes each clip to clips/, and the player hands it to the frame as a Blob.
- [0025 The Studio counts anonymous usage unless turned off](adr/0025-the-studio-counts-anonymous-usage-unless-turned-off.md) — a fixed list of events to PostHog under a random id, one switch in Settings.
- [0026 A motion decides the look, not what a film may claim](adr/0026-a-motion-decides-the-look-not-what-a-film-may-claim.md) — a motion replaces the skill's durations, easings and layouts, never its rules on claims, legibility, flashing and the story's shape.
- [0027 A reference video is studied, never shown](adr/0027-a-reference-video-is-studied-never-shown.md) — a picked reference kept in `.motion-studio/references/`, studied by `study_reference`, broken down into a project motion and `shots.md`, compared beside the film, unreachable from it.
- [0028 The Studio's providers and skills are plugins of its own](adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md) — voices as code in sandboxed pages, presets and the skill as data, keys added by the host; the model protocols stay the Studio's own; no outside contract until it settles.
- [0029 A plugin is installed from a catalogue the Studio trusts](adr/0029-a-plugin-is-installed-from-a-catalogue-the-studio-trusts.md) — copied into userData/plugins/ and checked against the catalogue's digests at every start; the film skill required; Settings installs and uninstalls.
- [0030 A coding agent is a plugin on a protocol the Studio speaks](adr/0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md) — each agent a data plugin naming a built-in protocol, the Agent Client Protocol the third; Kimi Code, Antigravity CLI and Gemini CLI beside Claude Code and Codex.
- [0031 A model service is picked from a catalogue built on models.dev](adr/0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md) — no more model preset plugins; a maker, its region and billing, a key and a model that reads images.
- [0032 The Studio is the only client of the person's MCP servers](adr/0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md) — remote servers with sealed headers, relayed to outside agents from the Studio's loopback server, every call asked first; stdio decided later.
- [0033 A local MCP server runs through a runtime the person installed](adr/0033-a-local-mcp-server-runs-through-a-runtime-the-person-installed.md) — npx or uvx found where its vendor installs it, a pinned package for a recommended one, a declared environment with sealed values, stderr kept short and masked.
- [0034 A remote MCP server is signed in to in the person's browser](adr/0034-a-remote-mcp-server-is-signed-in-to-in-the-persons-browser.md) — OAuth with PKCE through the person's browser and a loopback address that listens only while a sign-in waits, the Studio registered dynamically, the sign-in sealed and bound to the server's address.
- [0035 A project's Studio state is in .oms/](adr/0035-a-projects-studio-state-is-in-oms.md) — renamed from `.motion-studio/`, which is left in place and no longer read.
- [0036 History keeps contents as blobs named by their digest](adr/0036-history-keeps-contents-as-blobs-named-by-digest.md) — `.oms/history/blobs/<sha256>` and a small `entries.json`, so a turn of any size keeps its checkpoint.
- [0037 The built-in agent runs commands in a sandbox, and asks beyond it](adr/0037-the-built-in-agent-runs-commands-in-a-sandbox-and-asks-beyond-it.md) — `shell` in Seatbelt or bubblewrap, writing only the project, no network; the web or the whole computer asked on the approval card, every command asked where there is no sandbox.
- [0038 Claude Code asks through the Studio, and has its shell](adr/0038-claude-code-asks-through-the-studio-and-has-a-shell.md) — its permission prompt is a tool on the Studio's loopback server that answers or puts a card to the person; its commands run in its own sandbox; a command run outside the sandbox is allowed once or denied, never for the session.
- [0039 The built-in agent runs on the Studio's own loop](adr/0039-the-built-in-agent-runs-on-the-studios-own-loop.md) — no agent framework embedded; the contract any implementation keeps; commands in a sandbox that ask beyond it; the project's `AGENTS.md` read.
- [0040 The visible conversation is the project's, and a native session is replaceable](adr/0040-the-visible-conversation-is-the-projects-and-a-native-session-is-replaceable.md) — the panel's items in `.oms/agent.json` for every agent; a switch keeps them, marks it and starts a new native session.
- [0042 A Blender render is a Studio job, driven frame by frame](adr/0042-a-blender-render-is-a-studio-job-driven-frame-by-frame.md) — render_start, render_status and render_cancel drive the person's Blender through MCP for Blender a frame at a time; the Studio's ffmpeg encodes; a job ends with its turn.
- [0043 A final verification is kept against the film's content revision](adr/0043-a-final-verification-is-kept-against-the-films-content-revision.md) — `.oms/verified.json` names the digest of what the film imported and plays; any change to it, or one during the run, leaves the film stale, and live 3D passes only with an MP4 exported.
- [0044 A model service's models come from openmotion.studio](adr/0044-a-model-services-models-come-from-openmotion-studio.md) — the app keeps the makers and ways in; each way in's models come from `openmotion.studio/api/models`, a Worker reading models.dev; a saved provider keeps its model offline.
- [0045 oms is published without a staged approval](adr/0045-oms-is-published-without-a-staged-approval.md) — the tag's workflow publishes the tested tarball with `npm publish` by trusted publishing; the `npm-release` environment is the last gate.
- [0046 a series template carries its episodes' lessons](adr/0046-a-series-template-carries-its-episodes-lessons.md) — each episode starts from the template's files and `SERIES.md`, which every agent is given; an episode is carried back only with the person's approval; superseded by 0047 for where templates live and who writes `SERIES.md`.
- [0047 A template keeps its maker's method and the person's lessons](adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md) — (its two files replaced by 0050) bundled films become templates; built-in ones are read-only, My templates in `~/.oms/templates/` the only ones written, a built-in one copied there only when taught; `SERIES.md` is the maker's method and `LESSONS.md` the person's lessons.
- [0048 Templates travel as .omt from openmotion.studio's catalog](adr/0048-templates-travel-as-omt-from-openmotion-studios-catalog.md) — a template travels as a `.omt` of up to 24 MiB from a static catalog on openmotion.studio, checked by SHA-256; the renderer shows its posters and previews (previews replaced by 0049); a `.omt` from elsewhere is imported only after a warning.
- [0049 A template's example is its own film](adr/0049-a-templates-example-is-its-own-film.md) — a template's page plays its own source on Home's preview scheme, built where the template is never written; no template carries a video; every template carries its cover, which the person can set.
- [0050 A template keeps one handbook, in chapters](adr/0050-a-template-keeps-one-handbook-in-chapters.md) — `HANDBOOK.md` replaces `SERIES.md` and `LESSONS.md`: named chapters anyone may change, shown against the last version, merged chapter by chapter on the maker's update, and lessons the agent adds and the person promotes or dismisses.
- [0051 The agent browses in a view of the Studio's own, driven over its debugger](adr/0051-the-agent-browses-in-a-view-of-the-studios-own.md) — one `WebContentsView` in `persist:oms-browser` with no preload, driven over `webContents.debugger`; cards for a new site, this computer's network and a click that sends or pays; pages changed by declared edits, never the agent's code; a take is `media/takes/<name>.mp4` and its `.json` of events.
- [0052 A Studio window may hear the microphone, and nothing else new](adr/0052-a-window-may-hear-the-microphone-and-nothing-else-new.md) — one permission rule for every window's session: the interface's main frame gets audio capture, the clipboard write and full screen; a film's frame and every other page get nothing; macOS's audio-input entitlement and usage description.

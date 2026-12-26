# Architecture

> **Status:** Plan — steps 1 to 3 and 6 built, 7 under way; signing waits for its accounts · **Updated:** 2026-12-26

The components of the Studio and what each owns, the film, the agent and its providers, what is expensive to change, and the order of work.

The decisions behind it are [ADR 0005](../adr/0005-the-studio-has-one-engine-its-own.md) (one engine, the Studio's own,
superseding [ADR 0001](../adr/0001-the-studio-is-engine-neutral.md)'s three),
[ADR 0002](../adr/0002-the-studio-is-an-electron-desktop-app.md) (an Electron desktop app),
[ADR 0003](../adr/0003-a-built-in-agent-on-the-persons-own-model.md) (a built-in agent on the person's own model),
[ADR 0004](../adr/0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md) (where a film's code runs) and
[ADR 0008](../adr/0008-the-persons-own-coding-agent.md) (the person's own coding agent, as a second way in). What the
product is and is not is [positioning](../prd/positioning.md).

## Goal and non-goals

Goal: the smallest useful version in [positioning](../prd/positioning.md#the-smallest-useful-version), packaged for
macOS, Windows and Linux. Non-goals are positioning's; this plan adds one: no abstraction with a single implementation.

The current [creator workflow](creator-workflow.md) adds source checkpoints, structured references, bundled examples,
local materials and sampled export checks without changing the film format.

## Components

One Electron app, and the `oms` command beside it ([ADR 0016](../adr/0016-terminal-agents-author-films-through-the-oms-command.md)).
Packages are split out only when something is published on its own.

```
packages/harness/      the agent loop other products share (ADR 0070): a turn (loop.ts), the two model protocols
                       (messages.ts, chat.ts), what of a conversation is sent and compacted (context.ts), token counts
apps/desktop/
  src/main/            Node: the only process that touches the disk, the network and child processes
    index.ts           Home, dedicated project windows, background work, the tray and IPC routing
    editor-bounds.ts   per-project editor placement and display changes
    editor-tasks.ts    unseen background results and task transitions that warrant a notification
    workspace.ts       a project's handlers, bundler, agent sessions, tasks and outgoing events (ADR 0068)
    project.ts         open / create a folder, whether it holds a film, the project library
    dev-control.ts     a dev build's control server, for a script to drive the Studio as its UI does (ADR 0023); not in a release
    oms-file.ts        a project as one film file (.oms) and back: `oms pack`, Home's Import and a .oms the system opens (ADR 0019, 0056)
    statistics.ts      anonymous usage statistics, a fixed list of events sent to PostHog unless turned off (ADR 0025)
    history.ts         local checkpoints of the agent's source writes in .oms/history/ (blobs named by digest and
                       entries.json), and restoring one only when no file it touches was changed since (ADR 0007, 0036)
    playbooks.ts       playbooks (ADR 0047, 0048): built in, in ~/.oms/playbooks/, a new film from one, carrying its
                       lessons back, and a .omp packed and installed
    playbook-md.ts     a playbook's PLAYBOOK.md (ADR 0050, 0053): its chapters and lessons read, merged, packed and shared
    playbook-catalog.ts openmotion.studio's playbook catalog: read, cached, and a playbook downloaded and checked
    skill-catalog.ts   official slash commands, verified against openmotion.studio/skills/index.json and stored
                       in ~/.oms/commands/ independently of personal skills
    skills.ts          the person's skills (ADR 0065): ~/.oms/skills/, SKILL.md read and written, installed from what
                       `npx skills add` is given (downloaded here), another agent's skills, a folder or a file, and the
                       blocks a message carries for the skills its conversation names
    browser.ts         the built-in browser (ADR 0051): a project's view in persist:oms-browser, driven over its debugger,
                       its site and click cards, the snapshot, input, shots and takes
    browser-edits.ts   a page's declared edits and the one script that applies them in an isolated world
    browser-take.ts    a take's encoder (screencast frames through ffmpeg) and its media/takes/<name>.json
    assets.ts          images, videos, fonts and sounds imported in Assets, copied into the project's media/ without
                       overwriting, and the list of what media/ holds
    blender-render.ts  a render in the person's Blender as a job (ADR 0042): frame by frame through their MCP for
                       Blender's execute_blender_code with blender-render.py, the frames in .oms/jobs/<id>/, the MP4
                       encoded with the Studio's ffmpeg into media/ under a free name, cancelled with its turn;
                       Blender held for the project, in the scene the binding settled (blender.ts)
    film/
      film.ts          film.tsx: start one, bundle it with esbuild on every change; the agent's skill, read from
                       the film skill plugin (skills/oms/references/studio.md + skills/oms/film-format.md)
      preview.ts       the oms-preview: scheme the film's page, the Studio's preview scripts, the film's bundle and
                       the project's own files are served on
      serve.ts         those files and their policy, without Electron, for the scheme and for the stills' Chrome
      chrome.ts        headless Chrome at the pinned build (shipped, or found as oms finds it) that draws a still or an export
      stage.ts         a stage as the Studio uses it: Chrome's PNG, also decoded
      capture.ts       stills, the timeline's scene frames, and export through ffmpeg, from a stage
      effects.ts       a film's sound effects: its motion's sound.json and recordings, or oms's own, rendered for cues into a WAV (oms sound)
      mix.ts           a film's sounds for the export: each <Sound>'s file found in the project, decoded by ffmpeg
                       and mixed in blocks (ADR 0010, 0017); and each file's waveform for the timeline
      remotion-export.ts  the film written as a Remotion project
    voice.ts           a line spoken, the voices offered and a recording transcribed through a voice plugin (ADR 0012,
                       0028): the settings checked, the key handed to the plugin host, the answer checked
    plugins/           the Studio's plugins ([plugins](plugins.md)): manifests read and checked, installs into
                       userData/plugins/ checked against the catalogue (ADR 0029), the gate on what a plugin may
                       reach, the bridge to its page, and the two hosts that run its code: host.ts (a sandboxed page
                       each) and chrome-host.ts (oms's headless Chrome)
    narration.ts       a film's lines voiced into the project's voice/, each clip once per voice, model and words
    recording.ts       the person's own voice: every take of a line (recorded, a whole take's or an imported
                       recording's stretch, or an imported clip) kept in .oms/takes/ and cleaned into its clip, and
                       the rules that find fillers and silence
    permissions.ts     what a window's page may ask of Chromium (ADR 0057): the interface's main frame the
                       microphone, audio only; a film's frame and any other page nothing
      review.ts        the sampled check before an export: build errors, a size MP4 refuses, layers past the frame,
                       and a draw of the start, each scene's middle, 85 % through each line and the end, in which
                       text past the frame's edge and faces never loaded are found
      verify.ts        the final verification (ADR 0043): the review, a loop's ends compared, a live 3D film's first
                       second exported, kept in .oms/verified.json against the film's content revision
    agent/
      loop.ts          one turn on the shared loop (packages/harness, ADR 0070), given the Studio's tools, the panel's
                       events and what the person reads when it ends early
      builtin.ts       the loop as an AgentSession (below), kept for the project, opened for each turn with its
                       native session, .oms/native-session.json; its step hook joins steered words, prunes old stills
                       and compacts a conversation that filled most of the model's window
      model.ts         the call a provider's protocol takes, through the Studio's network, and what a failed one says
      tools.ts         what the agent may do to the project
      marks.ts         the places a person marked on the picture, as the agent receives them
      references.ts    the scenes, layers, lines, assets, motions and issues a message refers to, checked and sent as a
                       <references> block with the build they were taken from, and where film.tsx writes each
      test-connection.ts  a provider's connection test: one call asking for a tool call, its time, never its key
    providers.ts       the providers, and their keys sealed with safeStorage
    mcp.ts             the person's MCP servers: a client each, opened on first use, their tools and calls (ADR 0032)
    repositories.ts    get_repository (ADR 0060): a github.com repository cloned one commit deep with isomorphic-git
                       into .oms/repos/github.com/<owner>/<name>/, its links written as files, a private one read
                       with GitHub's MCP token. The shared film skill directs agents here. The built-in shell and
                       outside command approval handlers decline direct git clone and gh repo clone requests;
                       commands an outside agent runs without consulting the Studio are outside this check.
    mcp-stdio.ts       a local MCP server started through npx or uvx found where its vendor installs it, with a
                       declared environment and its stderr masked (ADR 0033)
    mcp-oauth.ts       a remote MCP server signed in to in the person's browser, its sign-in sealed (ADR 0034)
    motions.ts         the catalogue and a project's motions, through @motionhub/cli's library
  src/preview/         the Studio's preview scripts: core.tsx (React, @motionhub/runtime and the film's player),
                       sound.ts (its sounds through Web Audio), footage.tsx (its recorded clips, <Video>) and
                       pick.ts (pointing at the picture)
  src/preload/         the typed bridge the renderer calls (contextIsolation on, no Node in the renderer), and a
                       plugin page's preload, which hands it its one port
  src/plugin-page/     the Studio's script in a plugin's page: imports the plugin's code and answers the host
  src/shared/          what both sides agree on: StudioApi, the preview bridge's messages, and the interface's
                       messages in Chinese (i18n.ts, translations.ts)
  src/renderer/        React UI
plugins/               the Studio's plugins, by kind (ADR 0028, [plugins](plugins.md)), apart from the Studio: voice/, an
                       oms.json and code each; agent/, a coding agent's oms.json each; and
                       sdk/, what they and their hosts share; built into apps/desktop/resources/plugins/ by
                       scripts/build-plugins.mjs
apps/cli/
  oms.mjs              the `oms` command (`@motionhub/oms`): install the skill, init, check, still, render, player,
                       preview, sound, motion, font, voice
  worker.ts            check, still and render: the film built, reviewed and exported with film/ (bundled by
                       apps/desktop/scripts/build-cli.mjs)
  chrome.ts            the pinned chrome-headless-shell it draws in: found or downloaded, checked, driven over a pipe
  ffmpeg.ts            the person's ffmpeg it renders with, checked for what an export uses
  font.ts              a face from Google Fonts cut to the project's characters, with its licence (oms font)
  web.ts, player.ts    a film as a folder a browser plays without a render: the player's page, the frame's document,
                       its clips, the soundtrack, the preview server; the player's clock and controls (ADR 0018, 0024)
skills/                public packages for the Film plugin, online command catalog and CLI dist/skills
```

| Component | Owns | Never does |
| --- | --- | --- |
| `workspace` | One project's tasks, conversation, approvals and capture stages; a preview session serving only that project ([ADR 0068](../adr/0068-home-and-project-editors-have-separate-windows.md)) | Read another project's files or stop its tasks |
| `project` | The folder is the truth: files on disk, git if the person uses it. The Studio's own state for a project is `.oms/` (the film's bundle in `build/`, the agent and the conversation the person sees in `agent.json` (ADR 0040), its pictures whole in `pictures/<sha256>.<ext>` (ADR 0066), the built-in agent's native session in `native-session.json` (an earlier release's `session.json` is left as it was), an earlier release's past conversations in `conversations/<ms>.json` (left as they were, no longer read), the checkpoints in `history/` (each file's bytes once in `blobs/<sha256>`, the entries naming them in `entries.json`, ADR 0036), the timeline's scene frames in `thumbs/`, each turn's tokens and time in `usage.jsonl` (ADR 0009), each Blender render job's `job.json` and bounded `log.txt` in `jobs/<id>/`, the twenty newest kept, with its frames there only while it runs (ADR 0042), the last final verification in `verified.json` against the film's content revision, its export smoke test in `verify/` only while it runs (ADR 0043), the GitHub repositories agents read in `repos/github.com/<owner>/<name>/` (ADR 0060)), which a new project's `.gitignore` leaves out | Keep a copy of the project elsewhere |
| `film/*` | Turning `film.tsx` into a playable preview, a still at a time, and an MP4 | Know about the agent or the UI |
| `agent` | The conversation, the tools, what the agent may do | Hold a key longer than a turn, or write the Studio's state, a motion from motionhub, dependencies or git |
| `message-queue` | Unsent instructions for one project in userData ([ADR 0069](../adr/0069-the-studio-queues-messages-by-project.md)) | Execute an instruction merely because a project was opened |
| `providers` | The providers and the app's preferences (theme, language, first-run state) in `settings.json` (userData); each key sealed with `safeStorage` in `keys.json`, opened for a call | Put a key in a reply to the renderer, a log, an error or a project |
| `motions` | Reading the public catalogue and taking a motion into a project, the way `@motionhub/cli get` does | Publish; a person's motion reaches the catalogue as a pull request to `motionhubdev/motionhub` |
| renderer | Panels, selection, marks, settings | Reach the disk or network except through preload (posters from motionhub.dev, and openmotion.studio's playbook posters, are the exceptions) |
| `browser` | A project's built-in browser: the web view over the pane's box (else one pixel), its navigation, the agent's browse tools and takes ([ADR 0051](../adr/0051-the-agent-browses-in-a-view-of-the-studios-own.md)) | Give a page a preload, run the agent's code in a page, or open a scheme but `http:` and `https:` |

### Home, editors and background work

The one Home `BrowserWindow` hosts the library, playbooks, help and app settings. It never hosts a project editor.
An editor can bring Home forward with `showHome`, optionally asking for a Settings target (`home:settings`). Closing
Home hides it; the tray and launching the app again bring it back. A film file sent by the system is imported into
its own project. Each resolved project folder has at most one editor window; opening it again restores or focuses
that window. A project has its own workspace, editor `WebContentsView` and preview session. A live session can outlast
its `BaseWindow`; a second window for the same project is never needed.

- **Close.** Home and a running editor have independent reminders (`backgroundNoticeSeen` and
  `editorBackgroundNoticeSeen`). A request for input remains pending and gets its own warning. A closed editor can
  keep agents, enabled message queues, voice generation, exports and pending replies alive. Protect unsaved drafts
  before releasing a workspace; saved queue entries are not unsaved composer text.
  A hidden or minimised view, a page replaced by another page, or switching to a different Studio window silences
  playback, not work. Switching to another app leaves playback alone.
- **Return.** Home and the tray expose project status. The project list includes unseen background completions and
  failures until opened again in this run; a result does not require retaining its renderer. `openTask` takes the path,
  not a choice of window. A notification can reopen the relevant project without starting another task.
- **Placement.** `editor-bounds.json` in userData keeps normal bounds and maximisation by project, outside the film.
  New editors try separate positions. Restored bounds fit the available display's work area.
- **Quit.** Ask before stopping work. On exit the app closes agents and MCP servers, settles pending writes and
  releases views. It is not a system service and cannot resume a turn across exit or machine restart.

### Message queues

The main process owns the queue for a resolved project folder. `userData/message-queues/<hash>.json` stores only
unsent messages; the hash is SHA-256 of the path (lowercased on Windows). The Studio moves the queue on a project
rename without replacing another nonempty queue. Importing a film cannot supply a queue. The path hash is not
encryption: message contents are local user data. Neither the native agent session nor the visible conversation
is the authority for unsent work.

`messageQueue` and `onMessageQueue` give the editor its state; `changeQueue` applies one change. Serialize edits,
reordering and taking the first entry, replacing the file before publishing the change. Restore a rejected start
at the front, paused, but never retry an already delivered request as if it had not started. A newly loaded queue
waits for explicit resumption. A mark or a reference to a scene, layer or line belongs to a successful preview
build, not just a project. Require its original build version and reject these selections from a reloaded queue
even if a new workspace happens to reuse that number. The person can remove the request and select the picture
again. See [the sending rules](creator-workflow.md#sending-while-the-agent-works).

### Shared services

Stills and exports use headless Chrome ([ADR 0021](../adr/0021-the-studio-draws-stills-and-exports-in-the-headless-chrome-oms-uses.md)).
IPC is routed by the caller's webContents id and main frame. Provider settings, preferences, keys and the project
library are shared, with queued atomic mutations. Changes reach every view (`EVENTS.preferences` and `EVENTS.settings`);
a change from another view must not overwrite a Settings form being edited.

Runtime diagnostics initialize before the film bundler: `main.log` holds timestamped startup metadata, task
boundaries, build failures, IPC errors, preload/load failures and renderer/child process exits. The folder is
`~/Library/Logs/OpenMotionStudio` on macOS and `logs/` under userData on Windows/Linux. Settings → Diagnostics opens
it through a fixed-path main-process action. Each log is limited to 5 MiB with one previous file; logging failures
fall back to stderr without blocking project work. IPC arguments, model messages and environment variables are not
recorded; credential fields and common secret patterns are redacted. Logs remain local.

New film and playbook actions create fresh child directories in the default workspace, without a directory picker.
The default is `app.getPath('documents')/OpenMotionStudio`; Settings → General → Workspace can persist a different absolute
path in `settings.json`'s optional `workspace` field. Only the main process opens the native chooser and saves its
canonical path. The shared ProviderStore serializes this write with model, agent and voice settings. Directory
reservation uses exclusive `mkdir`, appending numeric suffixes on collisions, so simultaneous creations never reuse
or overwrite a project. Existing projects and old `userData/Examples` copies are not moved
([ADR 0015](../adr/0015-new-projects-live-in-a-default-workspace.md)).

New project folders use `OMS-YYYYMMDD-NN` or the sanitized playbook name in place of `OMS`. The main process
checks Home's brief (a string of at most `MAX_BRIEF` characters) and holds it for the new editor's renderer to
take once (`takeBrief`) as its first message. The brief does not name the folder. The provisional label is a JSON
string in `.oms/provisional-title.json`, distinct from the confirmed first heading of `film.md`. The agent gets
provisional context with the message and can propose a title without changing the heading
([ADR 0071](../adr/0071-project-folders-and-provisional-titles.md)).
Home checks up to BRIEF_FILES local video, image, audio and font inputs (including pasted screenshots) before creating a project. The first turn receives the resulting reference IDs, not external paths or media imports.

The project library is `projects.json` in userData: `[{path, lastOpened}]`, most recently opened first, every
project ever opened until the person removes it. It is the only list of paths the renderer may name itself
(`openRecent`, `openTask`, `libraryAction`). Removing an entry, or locating a moved folder, never touches files.
`libraryAction` also renames a project's folder (`folderName`: one name every system can hold) and duplicates a project
beside itself without `.oms/`. Renaming an open project retires its editor first, since its watcher and its
agent hold the folder. It refuses while a task runs and reopens the renamed folder in its own editor; the library
forgets the old path and remembers the new one. A folder that is gone stays, marked missing. A project's cover is not in the library: it is the first scene's still,
written to the project's own `.oms/cover.jpg` (its long side 1280 px) when the timeline's stills are made, or
again when the one there is smaller, and read back as a data URL when Home lists the library.

A built-in playbook is a folder of `resources/playbooks/<id>/` ([ADR 0047](../adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md),
[playbook files](playbook-files.md)): its `playbook.json`, a `PLAYBOOK.md` of its method in chapters, and in `files/` its
`film.tsx` and every file it plays (`media/`, with a licence beside each face and track, and `voice/` for the narrated
one), copied into a fresh workspace project, so the copy looks and sounds the same on every computer as Home's video of
it. The six (`BUILTIN_IDS` in `src/main/playbooks.ts`) each show a different capability, and each has sound: kinetic
type and a data story with its source on screen, both with effects made by `oms sound`, a narrated explainer with
word-lit captions, a film timed to the beats of a `<Sound>`, and two to reuse as they are: a top-five countdown and an
event announcement, each drawn from one table of content at the top of its `film.tsx`. The explainer ships its
narration's clips in `voice/`, which the preview core reads from the project as it reads any narration, so it speaks
with no voice provider set up; its `<Film voice>` is `recording:template`, a take no provider speaks over. Home and the
editor play a playbook's example, a whole film made from it or its own source, on a dedicated `oms-preview:` host
per preview, isolated from the project and other examples. The build never writes the playbook ([ADR 0049](../adr/0049-a-templates-example-is-its-own-film.md),
[ADR 0055](../adr/0055-a-playbooks-example-is-a-whole-film-made-from-it.md), [playbook files](playbook-files.md)). Its cover is a frame the
Studio's own export drew: `pnpm playbooks` (`scripts/render-playbooks.mjs`) drives the built app in a hidden window with
an isolated profile, exports every playbook and keeps the frame as its `cover.jpg`; `scripts/playbook-covers.json`
holds the hash of each playbook's `files/`, and `builtin-playbooks.test.ts` fails when any of them changed without its
cover being taken again. CI does not take them.

The preview core loads every face the page declares before it reports the film ready: the project's motions' faces
(`build/fonts.css`) before the film's code, and the faces the film declares itself once its first frame is drawn, so
no frame, in the preview or an export, is drawn in a fallback face.

Launch at login is `app.setLoginItemSettings`, offered only in packaged Windows and macOS builds; the main process
reads the setting back and fails when the system did not apply it.

## The film

One engine, the Studio's own ([ADR 0005](../adr/0005-the-studio-has-one-engine-its-own.md)), in `src/main/film/`.

- **A film is `film.tsx`** at the project's root, a React component that draws by `useTime()` from `@motionhub/runtime`,
  exporting `film = {width?, height?, fps?}` (1920×1080 at 30 fps by default). A folder
  holds a film when it holds that file; one that does not is offered a starter.
- **It draws a `<Film>` of scenes** ([ADR 0006](../adr/0006-a-film-is-scenes-of-layers-and-lines.md)): `<Scene id
  duration>`s laid end to end, each holding `<Layer id x y w h z>`s (boxes of the frame, in its pixels, shown for the
  whole scene, whose content moves itself from `useTime()`, counted from the scene's start) and `<Line id>`s (what the
  scene says; nothing speaks them yet). A layer directly in `<Film>` is drawn across every scene. The scenes' durations
  are the film's length, so `film.seconds` is refused, and so is a film whose default export draws no `<Film>`. The preview core draws the film once, off the page, to learn its structure from what
  `<Film>` reports (`onFilm`), and sends it with the film (`FilmInfo.scenes`, `FilmInfo.layers`). esbuild bundles it into
  `.oms/build/film.js` on every change of a file it imports, leaving React and the runtime to the preview core,
  which provides them to the bundle as `require`. An import that resolves inside the project's `.oms/`
  (its history, conversations, build and reference videos) fails the build, in the Studio and in `oms` alike, and so
  does an arbitrary copy of a listed reference video. Direct use requires the exact media path recorded by use_reference; the original remains private
  ([ADR 0027](../adr/0027-a-reference-video-is-studied-never-shown.md)). three.js, which motionhub's spec lets a motion's parts import with
  its subpaths, is the Studio's own copy at the version motionhub's player pins (0.187.0), bundled into a film that
  imports it; a project's `node_modules/three` does not replace it, and a Remotion export pins the same version. A film
  imports a 3D model as a `.glb` (served as `model/gltf-binary`), which three.js's `GLTFLoader` fetches from the film's
  host, or in the web player from its `data:` URL, the one thing that frame may fetch (`connect-src data:` in its policy and in the player's, which a `srcdoc` frame
  inherits, beside [ADR 0018](../adr/0018-a-film-plays-on-the-web-from-a-static-folder.md)'s policy); a `.gltf` is not taken, since the
  buffers and textures it names as files of their own are not bundled with it. In a
  packaged app the main process loads esbuild's API from `app.asar.unpacked` as well as unpacking its binary: the API
  resolves the executable relative to its own entry, and child processes cannot execute paths inside the virtual
  archive; three.js is unpacked too, since esbuild's process cannot read the archive.
- **The preview speaks one message protocol** (`src/shared/preview.ts`): the Studio sends `play`, `pause`, `seek`,
  `play-range`, `pick(x, y, depth)` and `solo(layer)` (every other `<Layer>` hidden, for a layer played alone), the page answers `ready` (the film's length, size, frame rate and scenes), `time`, `error` and `picked`. The core
  answers the first three and sets `window.__omsFrame` (the film's size); `studio/pick.js` answers `pick` with the
  visible element drawn there, described by its path among its ancestors, its words, its `data-*` attributes, its
  computed look and the scene and layer it is drawn in, and its box. The page draws its frame whole and centred, so a point given as fractions of the frame is
  found the same way in the preview and in a render.
- **The page runs in a sandboxed frame on its own scheme**
  ([ADR 0004](../adr/0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md)), which serves the Studio's preview
  scripts at `/studio/`, the film's bundle and its assets at `/build/` and the project's own files at `/project/`, and
  the Code view's model viewer at `/model?file=<path>`: one page whose only script is `studio/model.js`
  (`src/preview/model.ts`), which loads that GLB from `/project/` with three.js's GLTFLoader through the runtime's
  `createAssets`, and says `loading`, `error` (`parts/x.glb did not load: …`) and `model` (its size and counts) over the
  same protocol, under the same policy. Its
  policy allows scripts from the scheme alone (none inline), inline styles and `data:` media, lets the page fetch from the
  scheme alone, and answers with `access-control-allow-origin: *`, since a sandboxed frame's origin is null and its fonts
  are CORS requests.
- **Playing, stills and export**: the Studio plays the film on the core's own clock; a still or an export opens the page
  with `?render=1` in headless Chrome, the pinned build the installer carries and oms uses
  ([ADR 0021](../adr/0021-the-studio-draws-stills-and-exports-in-the-headless-chrome-oms-uses.md)), several at once for an export, moves it to each frame's time (`window.__oms.seek`; oms's web player writes
  the same page whole into a sandboxed frame and moves it from its parent with `oms:seek`, [ADR 0018](../adr/0018-a-film-plays-on-the-web-from-a-static-folder.md)) and photographs it
  with the frame Chrome draws when asked (`HeadlessExperimental.beginFrame`), or DevTools' screenshot where it cannot be
  driven so, passing its PNG on as it is, and
  export pipes the frames to ffmpeg (shipped with the app) as H.264 by default or H.265 when selected in the desktop
  dialog. The output uses BT.709, a key frame every two seconds and faststart, in segments joined as they are,
  with sound, if enabled, mixed in blocks and added after
  ([ADR 0017](../adr/0017-an-export-is-encoded-in-segments-and-mixed-in-blocks.md)); a narration a voice service or a
  clone said is labelled in the file's metadata at the final mux
  ([ADR 0059](../adr/0059-an-export-with-synthesized-speech-is-labelled-in-its-metadata.md)).
- **What a frame loads**: a film loads a model, or anything a frame needs, with `@motionhub/runtime`'s
  `useAsset(label, load)`, labelled by its path. The still page gives the runtime an `assets` (`createAssets()`), and
  `seek(t)` resolves only once the frame is committed, its clips are on their frame and `assets.settle(45)` says
  nothing loads, painting two frames and settling again each time something has loaded (what loaded can load more). A
  frame that loads nothing is not waited on. 45 s is below the 60 s a frame may take (`chrome.ts` `FRAME_MS`), so the
  error given is the runtime's, naming the asset: `<label> did not load: …` or `still loading after 45 s: <labels>`.
  The seek is refused with it, which `seekScript` turns into the page's error, so a still, `check`, an export and
  `verify_film` fail with it and never photograph the fallback; a page that failed refuses every later seek at once.
  `oms:time` counts an asset still loading as `loading`. Playing does not wait: the core gives the player its own
  `assets` and says what still loads (`oms:loading`, with the labels), and the stage marks the frame drawn without it
  ("Loading …") until the list is empty.
- **three.js's logged errors**: three.js logs a shader that does not compile, and a WebGL context it cannot make, with
  `console.error` and draws on without them. The core turns those two (`filmConsoleError` in `shared/preview.ts`) into
  the page's error, as a film's throw is; its other errors, its warnings and the film's own logging stay in the console.
- **Sound** ([ADR 0010](../adr/0010-a-films-sound-is-sound-elements-mixed-on-export.md)): `<Film>` reports each
  `<Sound>` with the scenes, in the film's seconds (`FilmInfo.sounds`); `shared/sound.ts` says, once for the preview, the
  export and the timeline, where its file is (a path in the project, or a file the film imported, under `build/`), how
  long it plays and its gain through its fades. While the preview plays, the core fetches and decodes each file and
  schedules it on an AudioContext, and its clock becomes the audio's, so the picture follows what is heard; a seek
  while playing starts the sounds again there, and the stage bar mutes them (the editor plays sound without a
  gesture, since Play is pressed in the window, not in the film's frame). Export adds each file as an input to the
  same ffmpeg and one filter graph (`atrim`, `aloop` for a loop, `volume`, `afade`, `adelay`, then
  `amix=normalize=0`, `alimiter` at -1 dBFS, padded or cut to the film's length), encoded AAC 192 kbit/s. `check`
  lists every sound and fails on a file the project does not have. The timeline draws each sound on a Sound row
  (overlapping ones on rows of their own), its waveform read once by ffmpeg (50 peaks a second, kept in
  `.oms/peaks/`) and drawn on a decibel scale through its volume and fades. A Remotion project exported from
  the Studio plays the sounds through `@motionhub/remotion` 0.8's `<FilmAudio>` in its `Root.tsx`, on runtime 0.12, each
  file copied into its `public/` under its path in the film. A narrated film's speech (each voiced line's length, words
  and clip) is its `src/voice.json`, given to the provider and the film, so Remotion times the lines as the Studio does,
  plays the clips from `public/voice/` and ducks under them; rendered by Remotion, its sound matches the Studio's own
  export within a frame's worth of fade.
- **Video**: a recorded clip is the runtime's `<Video src>`, given a file the film imports (`build/…`; MP4, WebM, or
  MOV, served as MP4, since Chromium plays a MOV's H.264 when told it is MP4), which the preview core
  draws (`preview/footage.tsx`); a clip named by a path is refused, since the web player carries only what the bundle
  imports. The core fetches each file once and plays it from a blob: URL, so it seeks anywhere although neither the
  scheme nor oms's server answers a range; the price is each page holding each whole clip in memory. The web player
  carries each clip as a file of its own, `clips/<hash>.mp4` or `.webm` beside the page, which the bundle names in
  place of `build/…`, so no file in its folder is larger than its largest clip plus the core
  ([ADR 0024](../adr/0024-a-web-players-clips-are-files-beside-its-frame.md)). Its frame still loads nothing: it asks
  its player for a clip (`oms:clip`), and the player, which fetched every clip as the page opened and plays only once
  they are in, hands it over as a Blob, played from a blob: URL the frame makes. A clip that cannot play, does not load in 30 s or
  does not reach a frame in 10 s fails the film with that reason (`reportError`, the page's error), rather than leave a
  still waiting or photograph the frame before. While the web player plays, its clips play beside the film's time as
  in the Studio's preview (put back on it when they drift, a rate slower than Chrome's 1/16 held on its frame): a seek
  and a decode for each of the film's frames, two clips side by side, drew 3 to 9 frames a second. A still, a frame of
  an export and a frame of the web player paused or scrubbed wait until each clip shows its own frame of the time asked for: it is moved there 1 ms
  into the frame (a time on a frame's boundary reaches the browser a hair early), decoded (`seeked`) and painted into a
  canvas that stands in for the `<video>`. A `<video>` is drawn by the compositor from the frame it was last handed,
  which a screenshot can catch a frame late (Chrome drawing on demand without being driven showed the frame before a seek
  about one time in four); a canvas is painted with the page, so the frame photographed is the one decoded. After
  `seeked` the frame a video hands a canvas can still be the one from before (a clip just opened hands its first, which
  put that frame in about one render in six where a render's stages start mid-film), so the frame is taken as a WebCodecs
  `VideoFrame` and checked by its own time: a clip's first picture once its frame differs from the one it opened on,
  later ones once it lies just before the seek's time, and a frame that never looks right after 250 ms (the clip's own
  first frame, or a long frame of a recording holding a still screen). A clip's moves
  run one after another, on one decoder for the clip however many `<Video>`s show it: each copies the decoder's picture
  into its own canvas, and those at the same time share one seek and one decode. A wall of tiles repeating a few clips
  decoded some thirty at every frame of an export's seven Chromes, which crashed the GPU's video decoder on an Intel
  Arc; a stage whose GPU process crashed refuses its frames since, which could come back as the last one drawn, and an
  export draws that segment again from its start in a new stage (the review the frame it was on), up to three times
  before it gives up. A
  seek decodes from the key frame before it, which a clip as recorded has every few seconds, so an export's stages
  decode each video clip from a copy with a key frame every 12 frames, made once into `.oms/build/seek/` before the
  export draws ([ADR 0063](../adr/0063-an-export-seeks-in-copies-of-its-clips.md)). Copies keep variable frame
  intervals in presentation order without B-frames. The seek format identifies both cached copies and resumable
  segments so a new export cannot reuse earlier timing.
  Driven, oms draws frames, unphotographed, while the page says a clip is on its way to its frame
  (`__oms.moving()`); a film without a clip draws none extra. While the preview plays, a clip plays beside the film's clock and is
  put back on it past 0.15 s of drift. A clip plays muted, from `startAt` seconds of its sequence, its source from
  `trimBefore` at `playbackRate`, and holds its last frame once it has ended, or with `loop` starts again from `trimBefore`. `apps/cli/scripts/test-installed.mjs`
  holds a still and each frame of oms's render to the clip's own frame, on a frame's boundary too, and
  `scripts/test-studio.mjs` the Studio's own export the same way.
- **Lines and captions**: the runtime times each `<Line>` in its scene (its `at` and `dur`, else an equal share) and
  reports its `start` and `end`; `<Film captions>` makes the runtime draw the line being said as a `<Caption>`, so the
  preview and the export show it alike. By default the export writes a SubRip file beside the MP4 and embeds a soft
  `mov_text` track unless the picture already shows captions. Desktop exports can omit either or both subtitle outputs,
  not captions drawn by the runtime. The timeline draws the lines on a Lines row; `check` gives each line's times.
- **Narration** ([ADR 0011](../adr/0011-narration-is-synthesized-per-line-and-times-the-captions.md),
  [ADR 0012](../adr/0012-a-narration-speaks-through-the-persons-own-voice-provider.md)): `<Film voice="provider:name">`
  names the voice; the person sets the providers up in Models (`settings.json` `voices`, keys sealed in `keys.json` as
  `voice:<kind>`). Voicing is asked for, by the stage's Voice or the agent's `voice_lines`: each line with words is
  spoken once per voice, model and words into `voice/<key>.mp3` (levelled to −16 LUFS) with `voice/<key>.json` (its
  words' times), and `voice/lines.json` says which clip each line is; clips no line uses are removed, and only names the
  Studio gave. The preview core reads `voice/` and gives the runtime each line's speech whose words and voice still
  match (and, through a provider's voice, whose speech still says what the clip does: `<Say>`, `<Pause>`, `<Film say>`;
  a person's recording is matched by its caption), so a voiced line lasts as long as its speech, a scene with no
  `duration` lasts as long as its lines (runtime 0.14; estimated from their words until they are voiced, which `check`
  says), and `<Film captions="words">` lights each word; the preview plays
  the clips with the sounds, and the export mixes them, ducking every `<Sound duck>` under them (attack 0.12 s,
  release 0.5 s). `check` marks voiced lines, names those not yet spoken and speech cut short (`over`). A motion's reel plays as a film inside one scene. The timeline's scene frames are six small JPEGs
  a scene, evenly through it, photographed once a build has stood for a moment and kept in
  `.oms/thumbs/<hash of the build>.json`, one file, replaced when the film changes.
- **A motion is taken into a project the way `@motionhub/cli get` takes it** (built, through the CLI's own library): the
  whole package, checked against the index's SHA-256, into `motions/@<scope>/<slug>/`, recorded in `motions.lock.json`.
  The copy is the project's and is never changed; a project's own motions are `motions/<name>/`. A film imports a
  motion's `tokens.json` and `react/parts/` directly and wraps itself in `<MotionScope tokens>`.
- **A motion's faces** are the WOFF2 files its `react/fonts/fonts.json` names (`[{family, file, weight, style}]`). Each
  build writes them, for every motion the project holds, as `@font-face` rules in `.oms/build/fonts.css`, served
  from the project on the preview's scheme; an entry that is not a WOFF2 beside its list is left out and logged. The
  page loads them before the film draws, and a still or an export waits for them before each frame, so the film is set
  in the motion's own type, not the system's.

## Export

Two ways out, both from the top bar's Export: an MP4 (above), and, from the menu beside it, a **Remotion project**
(`film/remotion-export.ts`), for someone who wants to go on in Remotion or render there.

An MP4 with sound is made for a place (`shared/export-presets.ts`): **As mixed** keeps the mix under -1 dBFS, and
**Web and social video** (-14 LUFS), **Speech and podcasts** (-16) and **Broadcast** (EBU R128, -23) make its integrated
loudness that, its true peak under -1 dBTP. ffmpeg's `loudnorm` measures the mix first, then applies one gain to the
whole film where the peak allows (`mix.ts`, `loudnessFinish`); the picture is the same in each. The desktop dialog remembers
its [MP4 settings](creator-workflow.md#check-and-export) independently of agent and command-line exports. Muting
omits the soundtrack; `oms render --preset web` still selects web loudness independently.

The editor checks the film automatically (`review.ts`). Checks and MP4 export share the current technical result.
If a check is running, export waits for it instead of starting another. If no current result exists, export requires
a fresh check. Errors block export; warnings do not. Sampled frames cannot prove that every frame will render.
Playbook findings are not part of this decision.

Once the file is chosen, the export is told to the window step by step (`onExportProgress`, `ExportProgress` in
`shared/api.ts`): the clips' copies, opening the Chromes, drawing the frames (drawn of
all, a second, how many Chromes, the time left reckoned by the rate so far), joining the segments and the sound, each
with what it took, the segments drawn again after a GPU crash, the file it writes and the sound's preset, and at its
end the file's size or why it failed. The window shows it in a dialog over everything (`ExportProgressDialog`), which
only cancels while it runs (a film file saved from the export's menu, `.oms`, shows there too, with its own steps:
reading the project's files, gzipping them a piece at a time on zlib's thread, which `gzipSync` would hold the main
process for, and writing the file), with the output size and frame rate and the film's length; the
same is logged in `main.log` (`film.exported`, `film.export-failed`) for a person who asks why an export was slow.

The agent exports too, when the person asks it to: `export_film` (one of the Studio's tools, for the built-in agent and
every outside one) runs the same export as the dialog (`exportTo` in `workspace.ts`: the review first, its progress to
the editor's bar and its progress dialog), without the save dialog: into the project folder under the title's file name, never over a file there
(the next free name). One call waits about 50 s (`AGENT_EXPORT_WAIT_MS`, under an agent's tool limit) and says how far it
is; the agent calls again until it says where the MP4 is. The export lives within the agent's turn, which stops it at
its end, as a render job does, and is refused while the person's own export runs.

A film made one after another starts from a **playbook** ([playbook files](playbook-files.md), ADR 0047, 0048, 0050 and 0053): built in,
or one of **My playbooks** in `~/.oms/playbooks/` (a copy of a built-in one, one downloaded from openmotion.studio's
catalog, one imported from a `.omp`, or one the person saved). A playbook holds its files and its `PLAYBOOK.md`:
named chapters the person changes in the editor or on Home, and lessons, their notes, each adopted or dismissed there.
The Studio keeps a lesson's source label local even when sharing lessons; a project records where it came from in
`.oms/playbook.json` and keeps no copy of `PLAYBOOK.md`. Every agent is given the playbook from My playbooks when its
session starts, before its `AGENTS.md` (`film.ts`, `playbookSection`, `skillWithProject`), and each change since with
the person's next message; it reads the playbook and earlier films with `read_playbook`, starts from an earlier film
with `start_from_film`, makes a correction for every film a House rule with `add_rule` and changes another chapter
with `propose_change`, each written at once on the person's card, and keeps what it learned for the person with
`add_lesson`. Every change goes through one writer with a lock, and a playbook keeps a version a day (ADR 0054). A film's playbook is always one in My playbooks: a
built-in one is copied there for its first film, and a project imported or opened that names one from elsewhere has it
taken in, or dropped where it is nowhere. Home's playbooks page lists My playbooks, each with a page of its own (method, films, versions, files),
and under Discover the built-in ones and the catalog's; My projects says which playbook each film came from, and the
editor's Playbook workspace combines the example, method, lessons, related films and version history. It can quote
passages in chat, request a check or ask for an update subject to approval. `oms playbook` manages playbooks from a terminal.

Outside the editor’s automatic technical check, the agent and CLI **remind** the person of what only they can confirm (`film/reminders.ts`): files in `media/`
that the film's sources name and `media/credits.json` does not list (their licence and credit), and the figures its
lines say and its frames show (their sources). The Studio judges neither. A reminder is a warning of kind `reminder`,
which the person can confirm from the command line (`oms confirm <folder> <id>`); `.oms/acknowledged.json` keeps a file
confirmed by its size and modification time and the numbers by the hash of their list, so a reminder comes back when a file
is replaced or a number changes. The agent passes reminders on and has no tool to confirm them.

A check also looks at the **media** the film draws and plays (`film/media-check.ts`), where an ffmpeg is at hand (the
Studio's own; the person's for `oms check`):
- **Soft pictures and clips:** each drawn more than 1.5 times its own size in a frame checked (the inspection
  measures every `<img>` and clip canvas against the file's pixels).
- **Clips that go black or stand still:** a clip black for a second or more, or standing still for four, by ffmpeg's
  `blackdetect` and `freezedetect` read at 5 frames a second.
- **Sounds too quiet or clipped:** a sound quieter than -40 LUFS, or one whose true peak reaches -0.1 dBTP.

ffmpeg reads each file once: `.oms/media-report.json` keeps what it found, by a project file's size and modification
time, or by an imported file's content-hashed bundle name. Every finding is a warning, and a file that cannot be read is
left out.

- **What is written**: into an empty folder outside the film's own, the project's files as they are (`.oms/`,
  `node_modules/` and `.git/` left out), a `package.json` pinning Remotion 4, `@motionhub/remotion` and
  `@motionhub/runtime` (a project's own `package.json` keeps its dependencies), `src/index.ts`, `src/Root.tsx`, a
  `tsconfig.json` and a `README.md` unless the project has them, and `node_modules/` and `out/` in `.gitignore`.
  `film.tsx` is not changed.
- **Each scene is a `Series.Sequence`** in `src/Root.tsx`, one written on each line, holding `<FilmScene id>` around
  the film inside `@motionhub/remotion`'s `<MotionProvider>`: Remotion Studio tells sequences apart by where they are
  written, so made in a loop they would show as one row. Each scene's length comes from `film.tsx` (`sceneFrames`), and
  so does the composition's (`calculateMetadata` with `filmMetadata`); the scenes listed are the ones the film had when
  it was exported, from the build on screen, and `filmMetadata` names any the film has added, taken out or moved since.
- **What the film loads holds the render**: `@motionhub/remotion` 0.8's `<MotionProvider>` gives the film an `assets` of
  its own and holds Remotion's render (`delayRender`) while a `useAsset` load runs, and cancels it with a failed load's
  error, so Remotion photographs no frame without its model either. It needs runtime 0.12, the version the Studio draws
  with, which the export pins.
- **Nothing is run**: the person runs npm and Remotion themselves. Remotion's licence is theirs and Remotion's; the
  README says so.

## The agent

A loop of our own ([ADR 0003](../adr/0003-a-built-in-agent-on-the-persons-own-model.md)): the model is called with the
conversation and the tools, tool calls are executed in `main`, their results appended, until the model ends its turn.

- **Context** (built): the skill (the film skill plugin, `skills/oms/references/studio.md`: the film's format, how to draw in a motion, how to work) as the system
  prompt, followed by the project's own `AGENTS.md` when its root has one (`skillWithProject` in `film/film.ts`): read
  again at the start of each turn, its first 8 KB (the prompt says when it is cut), never through a symbolic link, and
  labelled as the person's instructions, which the skill's rules on what a film may claim, what must be readable and
  flashing come before (ADR 0026). Only the project's file: never one in the home directory. The agent finds the
  project's files and motions with its tools. A skill the person names with `/` ([ADR 0065](../adr/0065-a-skill-is-used-only-when-the-person-names-it.md))
  is not in the system prompt: its SKILL.md goes in the person's message, once and again only when the session may no
  longer hold it, for every agent alike ([skills](skills.md)). A [task command](slash-skills.md) uses a separate
  selection key for a built-in action or an installed official guide, without adding a conversation skill. Only built-in
  actions can also be loaded through `read_command` for a standalone request. An active built-in narrows Studio tool
  dispatch for this turn, including the relay to third-party tools, not a coding agent's independent permissions.
- **Marks** (built): the person picks an element on the picture, drags out a region, or drags along the timeline's
  Marks lane for a stretch of time, at most five for a message (`MAX_MARKS`). A pick or a region opens a box beside it
  that asks what should change there; a pick can step out to the element around it and back in (`oms:pick`'s `depth`,
  answered with how many `levels` there are). Each mark is the moment (and a stretch's end), the box in fractions of
  the frame, the element picked, if any, and the person's note; they go with the next message (`agent/marks.ts`) as a
  `<marks>` text describing each by number, with where film.tsx writes its layer or scene, and the frame at each
  moment photographed with its box outlined in red, since every model the agent runs on reads images (ADR 0031) (`window.__omsMark` draws it on the
  render page; a stretch is shown by its middle). The conversation keeps them in the person's message; the assistant
  panel shows the person's words and each mark with its moment, its note and the frame the model saw.
- **References** (built): a scene, layer, line, asset, motion or check issue sent with a message
  (`agent/references.ts`), at most eight, added from a panel or the composer's @ picker (`reference-picker.tsx`).
  Only a scene, layer or line holds for the build it was taken from (`ofPicture`). What was last selected in a panel goes with the next message unless put aside. A scene, layer or line
  carries where film.tsx writes it (`filmSpans`, by its literal id), so the agent reads those lines first.
- **Tools** (built): `list_files`, `read_file` (a picture of the project shown fitted, as every picture an agent is
  sent, and on the Studio's MCP server too, so an agent of the person's looks at one without opening its file whole:
  ADR 0066), `write_file`, `edit_file`; `check` (builds the film and draws its start,
  the middle of each scene and its end, reporting any error, or each scene with its span, its layers' boxes and its
  lines, and for a film with three.js or a `.glb` where this computer draws its WebGL, measured by `drawPath`);
  `verify_film(loop?)`, the final gate after the last edit (the export's review with frames drawn again out of
  order, with `loop` the frames at 0 s and at the film's end compared per 16-pixel square within a stated tolerance,
  for a film with three.js or a `.glb` its first second exported to an MP4; kept in `.oms/verified.json` against the
  film's content revision, which every successful build measures again, ADR 0043); `still(time)` (the frame as a picture); `search_motions`, `use_motion`;
  `show_workspace` (a display request from the built-in agent or Studio MCP, optionally targeting a scene, asset,
  motion, line or project file; Browser and Playbook take no target. Participation requires a message. Only the person
  switches workspaces; the request neither authorizes an action nor waits for an answer); `ask_person` (one question with up
  to four answers, which ends the turn: the person's answer is their next message; the card is drawn from the call,
  and from the Studio's server that took it, an `asked` event, for an agent whose call does not carry its input); `update_plan` (the turn's plan,
  whole, emitted as a `plan` event with a revision rising from 1, for work of several steps); `suggest_next(text)` (the
  message the person would likely send next, shown as no step). After a successful reply without a question, the host
  accepts only an explicit tool suggestion. Each user turn ends with a model-only completion checklist. Selected successful
  tool results remind the agent before its final reply. Missing or repeated suggestions leave the composer empty. The local
  `.oms/usage.jsonl` records `offered`, `missed`, `filtered`, `asked` or `skipped`, not suggestion text. The latest
  accepted `toolSuggestion` lives in `.oms/agent.json`
  outside chat history and is never sent automatically. The agent can also use each tool of the MCP servers
  the person turned on, as `<id>__<tool>`, allowed, asked on a card or off by the person's choice for each tool, with
  `save_media(url, name)` to fetch a link such a tool answered with into `media/`
  ([MCP servers](mcp-servers.md), [ADR 0032](../adr/0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md)). A tool's
  mistake goes back to the model as a failed result, never as a thrown error. `shell` (`agent/shell.ts`,
  [ADR 0037](../adr/0037-the-built-in-agent-runs-commands-in-a-sandbox-and-asks-beyond-it.md)) runs a command in the
  project in the OS sandbox (Seatbelt on macOS, bubblewrap on Linux): writing only the project and its own temp
  folder, no network, the person's secrets and userData hidden, a declared environment with no key; `beyond` network or
  everything asks first on the approval card, which can allow every command for the session, as every agent's does
  ([ADR 0062](../adr/0062-every-agent-asks-leave-the-same-way.md)), and with no sandbox (Windows, Linux without
  bubblewrap) every command asks. Its output streams as
  progress and reaches the model capped; what it changed joins the turn's History entry.
- **Permissions**: the agent reads anything in the project and writes anything but `.oms/`, `motions/@*/`,
  `node_modules/` and `.git/`, without asking; nothing else it has reaches outside the project but the person's MCP
  servers, each tool as the person chose, and a command the person allowed beyond the sandbox (once; or, for the
  network alone, its program for the session).
- **The native session** is kept in `.oms/native-session.json` (`NATIVE_SESSION`) as the protocol's own messages (thinking blocks
  included), so it reopens with its project and is sent back as it was. A tool call that was cut off or stopped
  is answered as not run, so the conversation stays valid. What the person sees is not read from it: the panel's
  items are kept in `.oms/agent.json`, as for every agent (ADR 0040).
- **The step hook** (`Turn.step`, built): before each model call `runTurn` hands the conversation to one function, and
  sends what it returns. The built-in adapter adds an explicit correction to this turn (steer: after the last
  tool results, or as a message of its own once the model has answered, which then answers it), keeping it in
  the native session and in the panel's items where it was sent; and replaces every picture in a tool's result but the latest
  three (`KEEP_PICTURES`: a before, an after and one more, about 3,600 tokens) by a line naming it, in what is sent only,
  so the native session and the panel's items keep every still. It also compacts (below).
- **Context used** (built): after each model call the loop emits `context`: that call's input, cache read and cache write
  tokens, against the model's context window where the catalogue's models from openmotion.studio know it (`contextWindow`).
- **Compaction** (built): at a turn's first step, when the conversation's last model call read at least three quarters
  of the model's context window (`COMPACT_AT`; never with no window from the catalogue), a model call on the same
  system prompt writes a summary of everything before the latest finished turn, and the summary (a user message opening
  `<oms-summary>`) takes its place; that turn and the new message are kept as they were. The cut is always at a message
  of the person's, so no tool call is parted from its result. A turn that fills the window by itself is compacted at a
  later step the same way: the summary takes in its steps but the last two, and what the person asked stays after it;
  such a turn's undo puts the files back and leaves the session, whose summary holds its steps. The compacted conversation is saved to the native
  session (`.oms/native-session.json`) before the one in hand changes; a summary that fails or cannot be saved leaves both as they were,
  the turn goes on, and its end says so: as its notice, or beside the turn's own (`TurnOutcome.compaction`, logged and
  added to the end's `unsaved`). The summary call counts in the turn's usage, and a `compacted` marker is
  emitted. The person's Compress (`compactConversation`) does the same between turns, keeping the latest turn, as a turn
  of its own ended by `finishTurn`. Only the native session is compacted: the divider joins the panel's items in
  `.oms/agent.json` through `applyEvent`, after every item before it.
- **A turn ends** with the History entry of what it wrote, if anything. While nothing else has changed, that turn can
  be taken back (`undoTurn`): its files restored and the conversation cut back to before the person's message, whose
  words come back to the composer. A background request for input, completion or failure can notify the person
  without bringing a window forward.
- **A turn has a limit** of 40 model calls, and ends sooner when five steps in a row do nothing or two replies in a row
  are cut at their length limit; a token budget the person sets is not built.

## Providers

Two protocols; every service is reached over one of them, picked from the catalogue of model services or added by its
address ([model services](model-services.md), [ADR 0031](../adr/0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md)). The makers and ways in ship
with the app; each way in's models are asked of `https://openmotion.studio/api/models`, which reads them from models.dev
([ADR 0044](../adr/0044-a-model-services-models-come-from-openmotion-studio.md)):

| Protocol | Ways in |
| --- | --- |
| Anthropic Messages | Anthropic, MiniMax (each region and plan), any compatible server |
| OpenAI Chat Completions | OpenAI, Google Gemini (its OpenAI-compatible endpoint), DeepSeek, Kimi, Qwen and GLM (each region and plan), Volcano Engine, SiliconFlow, OpenRouter, Ollama and LM Studio (local), any compatible server |

- **Both protocols are built**, the Studio's own code rather than plugins (ADR 0028). The conversation is kept in the
  Messages shape whatever the provider speaks. A Messages
  server is called through the official SDK pointed at the provider's address; Anthropic's own API also gets
  server-side refusal fallbacks, `effort: high`, automatic caching of the conversation and the clearing of old tool
  results (context editing: from half the model's context window, at most 200k tokens, the oldest results go in
  batches of at least a quarter of that, the last six and the person's answers kept), and every Messages server
  gets its system prompt marked for caching. A Chat Completions server is called with `fetch` at
  `<address>/chat/completions`, streamed (`packages/harness`, `chat.ts`): each tool use becomes a tool call, each tool result a
  `tool` message, and a still's picture follows those as a user message of its own (a `tool` message carries text only);
  the answer's text and tool-call fragments are assembled back into a message, `finish_reason` mapped to a stop reason
  (tool calls win over a server that says `stop`), and arguments that are not JSON reach the tool, which refuses them.
  A thinking model's `reasoning_content` (DeepSeek, Kimi) is kept as a thinking block marked with the address that
  wrote it and sent back to that address on its assistant message, empty included: DeepSeek answers 400 to a tool
  exchange whose reasoning is missing. Another server never gets it, and a Messages server never sees those blocks.
  Thinking a server puts in the text itself, in `<think>` tags opening the reply, is left out. A stream that stops with
  neither a `finish_reason` nor `[DONE]` is a failed call, never a finished answer.
  No `max_tokens` is sent, since servers' ceilings differ; a reply cut off at the server's is reported.
- A provider is `{id, name, protocol, baseUrl, model, offering?, pictureChecked?}` in `settings.json` in the app's
  userData, with the active one: `offering` the catalogue's way in it was made from, `pictureChecked` that a model added
  by its address (or on this machine) answered the picture test. The agent runs only on a model that reads images and
  calls tools: one its way in lists, or one that named a picture's colour; any other is shown as needing a model.
- A key is sealed with Electron's `safeStorage` (the OS keychain's secret) and kept as ciphertext in `keys.json` beside
  the settings, opened only for a call, and never sent to the renderer. On Linux without a keyring Electron seals with a
  fixed secret, and Models says so.
  A server on this machine (Ollama, LM Studio) is called without one.

## External agents

> Under way ([ADR 0008](../adr/0008-the-persons-own-coding-agent.md)): Codex answers in the panel, works with the
> Studio's tools, and asks the person for what lies beyond its sandbox (steps 7.1 to 7.3: `external.ts` for Codex,
> `codex.ts`, `studio-mcp.ts`, the turn's checkpoint, approval cards, the agent in the composer) and shows where it
> stands in Models, with Codex's sign-in started from there (7.5). Claude Code answers in the panel the same way,
> with the Studio's tools and a fixed set of its own (7.4). Every agent is an agent plugin, and Kimi Code, Antigravity
> CLI, Gemini CLI, Grok CLI and [DeepSeek Harness Desktop](agent-harness.md#deepseek-harness-desktop) use the Agent Client Protocol
> ([ADR 0030](../adr/0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md)).

A project's agent is the built-in one (above) or the person's own coding agent, an agent plugin
(`plugins/agent/<id>/oms.json`, [plugins](plugins.md)) naming one of the protocols the Studio has built in: Claude
Code's stream-json, Codex's app-server, or ACP. Everything the person sees of the agent stays the same panel: their message with its marks and
references, the agent's words, its tool calls folded into lines, the turn's changes and its undo, its questions; what
changes is who runs the loop.

Every agent, the built-in one too, runs behind one interface, `AgentSession` in `external.ts`, with one adapter each in
its own module: `BuiltInAdapter` (`builtin.ts`), `ClaudeAdapter` (`claude.ts`), `CodexAdapter` (`codex.ts`) and
`AcpAdapter` (`acp.ts`). A session runs a turn into the panel's events and returns `{ ok, notice?, spent }`, takes a
plain-text correction through `steer` where its `AgentCaps` allow it, and closes. The person's
own agent's adapter (`OutsideSession`) also opens or resumes the project's native session before each turn, with an
`Opening`: the thread `.oms/agent.json` keeps, the skill, the Studio's MCP address, the relayed servers and the
person's settings; what it does on a new session, a resume, a changed setting or MCP set and an exit is its own. A new
native session opened while the panel holds earlier turns (one lost, or after a switch of agent) is given the
`Opening`'s handoff (`handoff()` in `film/film.ts`, at most 8 KB from `film.md`, the panel's items and the project's
paths, never a vendor's transcript) before the person's words, and a lost one shows a `recovered` divider. The
workspace keeps one such session per open project, ended when the workspace is released or changes agent, and ends
every turn, whichever agent ran it, in `finishTurn`: the checkpoint, motionhub's files put back, the usage log, the
`end` event and the panel's items saved. The built-in agent's turn keeps a path of its own up to the
session: it writes through the Studio's tools in-process, recorded as it writes, keeps its conversation as the
protocol's messages, and offers the person's MCP tools to the model directly, with no Studio MCP server.

The panel's events (`AgentEvent`, `shared/api.ts`) are folded into its items by `applyEvent`, in the renderer as they
arrive and in the main process for `.oms/agent.json`, for every agent (ADR 0040). Besides words, tool calls, approvals and the
end, an agent reports its `plan` (a whole snapshot, kept as the turn's one `plan` item where the turn first reported
one, each later snapshot replacing it), a `marker` (a divider, kept as a `marker` item) and its `context` (tokens used
of the model's window, which the panel's head shows and no item keeps). The panel's activity line is worked out from
these, not reported: the words streaming, the call under way, the plan's step under way. The items are the
conversation; nothing rebuilds them from an agent's native session, which the Studio may replace.

```
src/main/agent/
  claude.ts          Claude Code: `claude -p` with stream-json in and out, one process per open project, its
                     events translated into AgentEvent; it runs without the CLAUDECODE and CLAUDE_CODE_* variables a
                     Claude Code session the Studio was started from would pass on, which `claude` refuses; what
                     it asks leave for answered by the Studio or put on a card (ADR 0038)
  codex.ts           Codex: `codex app-server`, JSON-RPC over stdio, its threads, turns, items and approvals
                     translated into AgentEvent and permission cards
  acp.ts             an ACP agent's session, the Studio's file service where the agent uses it,
                     its updates translated into AgentEvent and its permission requests into answers or cards
  rpc.ts             a JSON-RPC child over stdio, one message a line: Codex's app-server and every ACP agent
  external.ts        AgentSession, the interface every agent's adapter implements; finding each agent where its
                     plugin says its vendor installs it (a program, or an npm install's script and the node beside
                     it), its version against the plugin's, Claude Code's sign-in, and the folders an agent's own
                     settings trust
  studio-mcp.ts      the MCP server one session reaches: check, still, search_motions, use_motion, ask_person, show_workspace, suggest_next,
                     export_film,
                     over streamable HTTP on 127.0.0.1 at a random port behind a secret path, refusing any request
                     with an Origin, gone when the session ends; and at /<id> beside it each of the person's MCP
                     servers, relayed from main/mcp.ts as the person chose for each tool, answered as an event
                     stream with progress and a keepalive, with save_media, and for an agent whose plugin names an
                     mcpTimeout a call handed over as a job before it and the wait tool (ADR 0032); blender_example,
                     render_start, render_status and render_cancel while the turn has MCP for Blender's code tool
                     on (ADR 0042); and at
                     /_permission the tool Claude Code asks leave through (ADR 0038)
```

- **Starting**: the CLI is a child of the main process, its working folder the project, its environment the person's
  own minus anything of the Studio's (no key of a provider reaches it). Claude Code starts with `-p`, stream-json in
  and out, `--strict-mcp-config` and `--mcp-config` naming only the Studio's loopback paths (its own and one per MCP server
  the person turned on) and its permission path, `--setting-sources ""`, its sandbox as inline `--settings`, the skill
  and the project's `AGENTS.md` as the built-in agent gets them, written whole to `.oms/claude-skill.md` before each
  start and named by `--append-system-prompt-file`, so the command line stays within Windows' 32,767 characters
  whatever their size (Claude Code reads only `CLAUDE.md`, and with no setting sources not that; a change to
  `AGENTS.md` starts it again, resumed, as a change to its settings does), its tools and those allowed without
  asking, `--permission-mode default` with `--permission-prompt-tool`, and `--session-id` or `--resume`. Codex starts
  `app-server` with `-c` overrides (`ISOLATION` in `codex.ts`) that switch off the person's hooks, `notify` program,
  memories, the list of their skills in the model's context, apps and plugins, and hold web search at Codex's default
  (`cached`), leaving its image generation on (a picture it makes is a `generate_image` step showing it, and its saved
  path is remembered for `save_media`, [MCP servers](mcp-servers.md)); the Studio sends `initialize`, then `thread/start` or `thread/resume` with the skill as its
  instructions (Codex reads the project's `AGENTS.md` itself, so the Studio does not give it), its workspace sandbox and
  the Studio's loopback paths in session configuration overrides. Each child
  agent bypasses proxies for loopback (`NO_PROXY` and `no_proxy`), preserving the person's remote proxy settings.
  Before starting a Codex turn, `mcpServerStatus/list` on that thread must report all Studio tools; a failed
  connection is reported in the assistant before any model call.
- **What of the person's Codex still reaches a session**, since Codex has no switch for it and the Studio never moves
  `CODEX_HOME`, where their sign-in is: their global instructions (`~/.codex/AGENTS.md` or `AGENTS.override.md`;
  `project_doc_max_bytes` limits only a project's files), their execution rules (`~/.codex/rules/*.rules`, which can
  let a command run without the Studio's card), a `model_instructions_file` replacing Codex's base prompt, their
  `personality`, `shell_environment_policy` (kept: it can only narrow what a command sees), their model provider, and
  their chosen model and effort, read through `config/read` as the default the person picked. A skill of theirs is no
  longer listed to the model but still loads if a message names it (`$name`). A profile applies only when chosen with
  `--profile`, which the Studio never passes. Sources: Codex's configuration reference, advanced configuration,
  AGENTS.md, skills, hooks, memories and rules pages on developers.openai.com/codex.
- **A turn**: the Studio notes the project's writable files (as `ProjectHistory` would write them), sends the person's
  words, the `<marks>` and `<references>` text and each marked frame as an image (a user line on Claude Code's stdin,
  `turn/start` on Codex), and turns the events into the panel's: text deltas into `text`, tool calls and their results
  into `tool` and `tool-result` (a still from the Studio's MCP server keeps its picture). When the turn ends (Claude's
  `result`, Codex's `turn/completed`), every file that changed becomes the turn's checkpoint, and the turn ends with it
  as the built-in agent's does; a protected file that changed anyway is put back from the note and reported.
  `undoTurn` restores the files; the agent's memory of the turn stays, and the panel says so.
- **While it works**: a message waits in the [project queue](#message-queues) by default. The person can explicitly
  add text to the current turn [where supported](agent-harness.md#each-agent). Only an accepted addition becomes
  a `steered` message within that turn in the panel:
  the turn keeps its one plan card, its work and its Undo. Claude Code runs with `--replay-user-messages`,
  so each message is echoed (`isReplay`) when it is taken in: one taken in before the turn's `result` joins that turn,
  one taken in after runs as a turn of its own, and the Studio's turn ends at the first `result` by which every message
  written has been echoed. Stop interrupts (`turn/interrupt`;
  for Claude Code, stream-json's `control_request` `interrupt`, which ends the turn with its `result`, usage and cost
  included, and keeps the process; one with no `result` within 5 s, or with a steered message it had not taken in, is
  ended and resumed from its session for the next message). Claude Code writes a turn's totals and cost only in its `result`, so a turn ended before it is counted
  from the usage of each model call it streamed since (`message_start`, `assistant`, `message_delta`, the largest of each count per message id), its cost
  left unknown, and the meter shows the last call's context in the window the session's last `result` said.
- **Compress**: where the session says `caps.compact`, the panel offers Compress, run through `compactConversation`
  as a turn with no message and finished as any turn: Codex's `thread/compact/start`, which Codex runs as a turn of its
  own ending in a `contextCompaction` item and `turn/completed`; an ACP agent's own `/compact`, only where its session
  lists that command, the divider the Studio's since ACP reports none. Claude Code is not offered it: its `/compact`
  would pass `--disable-slash-commands` (`agent-harness.md`).
  `Agents.compact` tells the renderer, from the session once there is one, else by the agent's kind.
- **Permissions**: Claude Code's tools are fixed at start: reading, searching, editing, writing, its shell (`Bash`)
  and the Studio's MCP tools, no web tool ([ADR 0038](../adr/0038-claude-code-asks-through-the-studio-and-has-a-shell.md)).
  Reading, searching and the Studio's tools run unasked; anything else Claude Code asks through the Studio's permission
  tool (`--permission-prompt-tool`, at `<path>/_permission`), which allows an edit into the project's writable files,
  refuses one into `.oms/`, `motions/@*/`, `node_modules/` or `.git/` without a card, and puts the rest on a card; for
  a command, which reaches the Studio only when it would run outside a sandbox, the card offers allow once and deny
  only, never the session. Its commands run in its own sandbox (`sandbox` in inline `--settings`: commands that stay in it run
  unasked, none writes `.oms/`, `.git/` or a scope of `motions/`; one retried outside it asks); on Windows there is no
  sandbox. Codex's approval requests (`item/commandExecution/requestApproval`,
  `item/fileChange/requestApproval`, `item/permissions/requestApproval`) become cards in the assistant; a file change
  whose paths are all in the project's writable files is approved without one, one into a protected path is declined.
  A card's answer (allow once, for the session, deny) goes back through `answerApproval`; Stop denies what is waiting.
  A permission is granted only as asked, for the turn or the session. Codex's ask before each MCP tool call (an
  elicitation) is granted for the Studio's own paths, whose relayed calls the Studio asks about itself, and declined
  for any other. After the turn, the motions from
  motionhub (`motions/@*/`) are compared with a note taken before it, and whatever changed there is put back and said.
  A motion the Studio's own `use_motion` takes during the turn joins that note as it was taken, so it is kept, and only
  what the agent changed in it afterwards goes back.
- **ACP** (`acp.ts`): the Studio starts the agent as its plugin says, sends `initialize` declaring `fs/read_text_file`
  and `fs/write_text_file` and no terminal, then `session/resume` or `session/load` (where the agent offers them) or
  `session/new`, with the project as `cwd` and the Studio's loopback paths as its only MCP servers; the session is
  opened again the same way when the person's MCP servers turned on change between messages. The skill is an appended
  `systemPrompt` where the agent offers one, else the first message of a new session. Kimi Code and Antigravity CLI
  read the project's `AGENTS.md` themselves, as Codex does; an agent whose plugin says `"agentsMd": "studio"` (Gemini
  CLI, which reads `GEMINI.md`) gets it after the skill as the built-in agent does, read when its session opens. The
  file service (`agentFiles`) reads inside
  the project and writes only its writable files, through no symbolic link; what it answers, and the panel's tool
  lines, name a path in the project relative to it and one outside as the agent gave it, never where the project is
  on disk. A permission request is answered at once for a Studio tool or a relayed one (never a command or an edit by that
  name), a change
  inside the project's writable files and a read in the project, refused for a change elsewhere, and otherwise put to
  the person as a card (allow once, deny, and for the session where the plugin says the agent keeps it only for the
  session). The panel names a call by the Studio tool it is, Antigravity's `MCP Tool <tool>` commands too, which are
  still put to the person as commands. A turn is `session/prompt`; Stop sends `session/cancel` and ends the agent if it has not answered within
  ten seconds. A turn with no update at all is reported as failed, naming the plugin's sign-in command; a message
  starting with one of the agent's own commands (`/yolo`) is not sent. Models come from the session's config options
  or `models` list, kept per agent for Settings. Where the project lies in a folder the agent's own settings trust
  (the plugin's `trust` files), the first turn says so.
- **State** in `.oms/agent.json` (ADR 0040): which agent the project uses, its session or thread id, and the
  conversation as the panel showed it, each turn's last plan and its dividers included (the agent keeps its own record
  in its own form). Switching the agent keeps the conversation, adds a `switched` marker and starts the new agent with
  no thread; switching back starts a new thread too. A reset (which keeps the conversation and marks it) and restoring History start a new thread. Nothing of the person's sign-in is kept
  by the Studio anywhere: Codex says whether there is one through `account/read`.

## The UI

The editor keeps the assistant beside the selected [workspace](../design.md#the-workspace). Video editor combines
preview and timeline with Outline and Assets. The project menu opens Version history. The main process checks the same file plan as restore,
then builds a read-only overlay for a dedicated sandboxed preview host. The current film and playbook example
stay separate. Closing the dialog releases the temporary bundle. Checks and Export are adjacent
buttons in the top bar, each opening its own dialog. Tools opens the asset library, Motions, Voice,
Browser, Code or Playbook as available. Browser state, motion tool calls and narration progress feed activity tabs
independently of the selected workspace. The panels, built and planned, each show a part of the project:

| Panel | What it does | Writes |
| --- | --- | --- |
| **Assistant** | The conversation, the agent's words as Markdown, each run of tool calls one line of plain words with its stills beside it (one clicked seeks to its moment and opens large), what each turn changed in the film, the agent's questions as cards, the project's message queue and explicit corrections where supported; the turn's spend is planned | Through the agent |
| **Preview** | The film's preview with transport and full screen; the mark tools (pick an element, drag a region) ask what should change there and attach it to the next message, flagged on the timeline. A picked element's words, type, colours and opacity can be tried on the picture (`oms:tweak`, a rule on that element inside the frame, gone at the next pick or when the mark closes) and go with the mark as exact changes (`Mark.changes`, validated against `TWEAKABLE`) for the agent to make in film.tsx. The film's size and rate open the usual sizes and rates, one chosen asked of the agent as an exact request (`specRequest`) (built) | Through the agent |
| **Assets** | A quick sidebar and full Asset library for the same `media/` files. The library filters, sorts and previews assets, attaches selections to chat and links to [known uses](creator-workflow.md#project-assets). | The main process imports, renames or moves unused files to trash. Placement and replacement wait for the person to send the request. |
| **Voice** | A view across the workspace: the script by scene, each line played in place and added to the message, and the voice and voicing beside it (built) | Through `voiceFilm` and the agent |
| **Motion** | A view across the workspace: the project's motions as poster cards, each marked used when the film's code names it (`projectSource`); one opened shows its colours, its components with their previews and its MOTION.md (`motionDetail`); the whole catalogue from the start, narrowed by words and tags, a reel played on a poster pointed at; Apply to the video takes a motion and asks the agent to restyle the film with it; a hub motion the film does not use is removed with its line in the lock (`removeMotion`) (built) | Through `useMotion`, `removeMotion` and the agent |
| **Browser** | A view across the workspace: back, forward, reload, the address the person may type, and while the agent drives it, The agent is browsing, or Recording with Stop the take; the page itself is the main process's view over the pane's box, put away under a dialog or menu, and the take's own frames shown while it records ([built-in browser](built-in-browser.md)) (built) | Through `browse` and the agent |
| **Code** | The project's files as a tree (`projectFiles`, without dot folders or node_modules, then the managed `.oms/jobs/` walked last and folded away unless every file is asked for), each recognised as Blender source, Blender script, 3D model or clip (`fileKind` in `shared/api.ts`), a code file read-only beside the tree with its syntax coloured by sugar-high (`readProjectFile`: text up to 1 MB, inside the project, through no symbolic link), opened in the person's own program (`openProjectFile`, refusing with why when no program opens it, and on Windows refusing a file the opener would run rather than open, `runsWhenOpened`) or shown in its folder (`showProjectFile`, `shell.showItemInFolder`); a model or a clip goes with the message as an `asset` reference naming its project path, which `readReferences` refuses outside the project; the outline's rows show the lines of film.tsx that write them (`filmSpans`, now in `shared/spans.ts`), and lines selected go with the message as a `code` reference (built) | Nothing: lines picked go to the agent |
| **Timeline** | Read-only: a ruler to seek on (the moment under the pointer named with its scene), the film's scenes, each with a strip of its frames (a scene clicked seeks to its start), the marks (a drag along their lane marks a stretch), the check's issues at their moments (clicked, to the assistant) and the playhead; zoom about the pointer, a view that follows the playhead while it plays, and a chip that brings back a playhead out of view (built) | Nothing |
| **Export** | Queue, progress, open the file | Nothing |
| **Settings** | Pages in Home, reached from its sidebar or by a request from an editor: General (theme, language, launch at login), providers and keys in two panes, with a connection test (`testProvider`: one call as the form stands, asking for a tool call, with the typed key or the stored one; the reply carries no key), and the person's own coding agents with where each stands and the one action that fixes it (built); permissions are planned | App settings |

## What is expensive to change

- **What the Studio runs**: the person's own coding agent, with the tools and permissions the Studio gives it
  (ADR 0008), is a promise to the people who connect one, and to the security of their machine.
- **The film's format** (`film.tsx` and its `film` export) and **the project layout and `.oms/`**: people's
  folders hold them. A project from a release up to 0.3 holds `.motion-studio/` instead, which the Studio leaves where it
  is and no longer reads ([ADR 0035](../adr/0035-a-projects-studio-state-is-in-oms.md)).
- **Where a motion's files go**, since people's projects will hold motions installed that way.
- **The provider settings and the keychain entries**, which people's machines hold.
- **What usage statistics send** (ADR 0025): people trust the list of events not to grow into their work.
- **What a motion may replace in the skill** (ADR 0026): its look and timing, never what a film may claim, what must
  be readable or the flash limit; motion authors write their rules on that line.
- **Where plugin code runs** (ADR 0028): a sandboxed page with only its manifest's hosts and no key, never the main
  process, for the Studio's own plugins as for any later one. The manifest and the bridge's messages are not a
  contract yet and may change in any release; [plugins](plugins.md) is how it is built.
- **A take's files** (ADR 0051): `media/takes/<name>.mp4` and its `<name>.json` at `take: 1`, which films import; and
  the browser's one partition, `persist:oms-browser`, which holds people's sign-ins.
- **Where installed plugins are** (ADR 0029): `userData/plugins/<kind>/<id>/` and `removed.json`, which people's
  machines hold; and that a plugin runs only if its files match the catalogue the Studio carries.

Cheap to change at any time: every panel, the layout, the skills' wording (within ADR 0026), the catalogue of model services.

## Order of work

Each step is a vertical slice that runs end to end before the next begins.

1. **Shell**: the Electron app opens and creates a folder, signed builds on all three platforms from CI. Packaging is
   settled first because signing and notarisation are what most often block a desktop app late. *Built*: the app opens a
   folder, makes an empty one a project (its `.oms/`, ignored by git) and remembers the projects opened;
   `.github/workflows/build.yml` runs the gate and packages a DMG and zip, an NSIS installer, and an AppImage and tarball,
   signed and notarised once the secrets in `CLAUDE.md` are set, unsigned until then; a Windows release is signed
   through SignPath Foundation ([code signing](../ops/code-signing.md)). Its `oms` job packs `@motionhub/oms`, installs it
   and drives it on Linux, macOS and Windows; a tag `oms-v*` publishes it on npm ([publishing oms](../ops/publishing-oms.md)).
2. **A film, one provider**: a film, a motion from motionhub, the agent on one Anthropic-protocol model, the preview,
   `still`, export to MP4. This is the whole product. *Built*, and driven end to end in the app:
   a motion taken from a local copy of the catalogue and its reel played as a film, a turn of the agent against a
   scripted Messages server (write, check, still, reply), a 6 s film exported in about 13 s; a motion's own faces drawn
   in the preview. Not yet: a turn on a real model.
3. **Every provider**: the Chat Completions protocol, the catalogue of model services, the keychain, the model picker; the same brief made on
   a Claude model, a DeepSeek model and a local model. *Built*, and a turn driven end to end in the app against a
   scripted Chat Completions server (write, check and a still sent back as a picture). Not yet: the same brief on real
   models, which needs their keys and a local model.
4. **Remotion** and 5. **HyperFrames**: built as adapters behind an engine contract, driven end to end, then removed
   with the contract ([ADR 0005](../adr/0005-the-studio-has-one-engine-its-own.md)). The git history keeps them.
6. **Pointing**: marks, the pick bridge, the read-only timeline. *Marks built*, and driven in the app: an element picked
   and a region dragged out, sent with a message, the agent given both described and each frame outlined. *Timeline
   built*: a ruler, the film's scenes, the marks and the playhead.

7. **External agents** ([ADR 0008](../adr/0008-the-persons-own-coding-agent.md)), each slice driven end to
   end against a real signed-in agent before the next. Codex first, then Claude Code.
   1. *Codex answers*: find `codex` and check its version, start `app-server`, a thread for the project, a message's
      reply and tool calls in the panel; Stop interrupts. The agent choice in the composer, kept per project. *Built*,
      and driven in the app on a signed-in Codex 0.167.0: a title changed in `film.tsx`, its checkpoint restored from
      History, a turn stopped; the turn's checkpoint, change summary and Undo this turn came with it.
   2. *It sees the film*: the Studio's MCP server (`check`, `verify_film`, `still`, the motions, `ask_person`), the skill as its
      instructions, marks and references in the message with their frames. *Built*, and driven on Codex 0.167.0: a
      turn that checked the film and looked at a still through the Studio's tools, the still shown in the panel.
      Codex adds a session's MCP servers to the person's own, so the session switches each of theirs off by name
      (`config/read`), with apps, plugins, hooks, memories and the list of their skills at the process's start
      (`-c`); it asks before each MCP tool call, which the Studio grants for its own.
   3. *Its work is recoverable*: the turn's checkpoint from the files that changed, the change summary, Undo this turn,
      protected paths declined, approval cards. *Built*, the checkpoint with 7.1; driven on Codex 0.167.0: a command
      that needed the network asked for, shown as a card, denied, and Codex told so.
   4. *Claude Code*: the same three on `claude -p` stream-json, its fixed tool set, and steering mid-turn. *Built*:
      steering probed on a signed-in Claude Code 2.1.325, a message written after a tool call answered in the same
      turn and one written during the final answer run as a second turn, both told apart by their echoes; found in
      `~/.local/bin`, its sign-in read from `claude auth status` (signed in only with `claude auth login` in a
      terminal), one process per project with Read, Glob, Grep, Edit and Write (since joined by Bash, and by TodoWrite,
      shown as the panel's plan), edits accepted, the Studio's MCP server allowed, and no setting sources; Stop ends
      the process and the next message resumes the session. Its events are pinned by a test against a stand-in
      process, and the developer drove it on a signed-in Claude Code; signed out, Models and the agent chip say so. Its shell, asked through the Studio's permission tool and run in
      its sandbox (ADR 0038), is pinned by tests against the flags and a stand-in for the tool's calls; *not yet* driven
      on a signed-in Claude Code.
      *How each runs* is the person's, in `settings.json` (`agents`, beside the providers) and shown in Models and the
      assistant's agent menu. A model is chosen by name: neither lists an agent's own default as a choice, and an agent
      with none chosen asks for one on its menu line; until it is chosen (and for effort, which keeps a Default) an
      empty value leaves the choice to the agent. Claude Code's model (an alias or a full
      name), effort, fallback model and cap per turn, start flags (`--model`, `--effort`, `--fallback-model`,
      `--max-budget-usd`), so saving them ends its process and the next message resumes the session on them; a turn
      stopped at its cap says so. Codex's model (from its `model/list`, asked once a run) and effort go on every
      `turn/start`, since Codex keeps a turn's choice for the thread: its default is said outright, the person's own
      Codex configuration's model and effort (`config/read`), else Codex's default model at its own effort. An ACP
      agent lists its models only in a session: the list of its last session is kept in `settings.json`
      (`agentModels`, by its id), and before its first a session is opened in the home folder for the list alone
      (`session/new` with no MCP server, then closed: no prompt and no model chosen, since Kimi CLI keeps a chosen model
      as its own default). A model
      or effort is a name with no space and no leading dash, so it never reads as another flag. Driven on Claude Code
      2.1.325 (haiku at low effort; a cap reached) and Codex 0.167.0 (gpt-6.1-terra at low).
   5. *Models shows each agent's state*: not installed (the vendor's install command), not signed in (Codex's sign-in
      from the Studio, Claude Code's command), too old or too new, ready; and a failed turn says which. *Built* for
      Codex: not installed and too old link to OpenAI's own page, not signed in starts Codex's sign-in
      (`account/login/start`, its page opened in the person's browser, settled by `account/login/completed`), and Check
      again asks anew; a sign-in is remembered for a minute, a sign-out never. Driven in the app with Codex ready; the
      other states are covered by tests only, since signing the person out to see them was not wanted.

What gates what: 2 gates everything; 3 gates nothing else; 7 needs nothing after 3.

## Open questions

- **External agents** (ADR 0008), to settle in step 7's first slices:
  - which versions of `codex app-server`, still marked experimental, the Studio speaks, and how it hears that a newer
    one changed a message it relies on (its `generate-json-schema` output, checked against the Studio's in a test);
  - whether Codex's workspace sandbox keeps its commands inside the project on Windows, and what the Studio says when
    it does not;
  - whether a sandboxed Claude Code command that reaches a host outside the sandbox's allowed domains is asked through
    the Studio's permission tool in a `-p` run, refused, or left waiting (ADR 0038); the web tools stay off until then;
  - how much of a reopened session the CLI gives back, and so whether the panel redraws a reopened conversation from
    it or keeps its own copy.

- **Signing**: an Apple Developer ID, whose account it is under, and its cost. Windows is decided: SignPath Foundation
  signs releases for free, in its own name ([code signing](../ops/code-signing.md)).
- **ffmpeg**: the app ships `ffmpeg-static`'s build for now, which is GPL. Shipping it beside an Apache-2.0
  app is aggregation, but owes its licence and an offer of its source; an LGPL build without x264 or x265 would need
  alternative H.264 and H.265 encoders.
- **Keys on Linux without a keyring**: kept today with Electron's fixed secret, which Models warns of. Whether to ask the
  person first, or refuse, is still open.

## How done is verified

One fixed brief, with a motion from motionhub, made by the agent on a Claude model, a DeepSeek model and a
local model, exported to an MP4 that plays, from a packaged and signed build on macOS, Windows and Linux.

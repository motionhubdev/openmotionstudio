# Blender and live 3D

> **Status:** Current · **Updated:** 2026-12-25

How a project uses Blender for offline clips and portable live 3D without custom socket clients, disguised model files or unverified completion.

## Conclusion

Two first-class paths around the Studio's one film engine are built:

```text
Blender scene → rendered MP4 → <Video>        render_start, a Studio job driven frame by frame (ADR 0042)
Blender scene → exported GLB → three.js       useAsset, driven by useTime(), verified with verify_film (ADR 0043)
```

Blender stays an external modelling and rendering tool, reached only through the person's MCP for Blender; it is not
another film engine and the Studio never starts it. One project at a time holds Blender, in a scene of its own
(`blender.ts`). An agent starts a scene from the film skill's example (`blender_example`): a scene script run step by
step, a beat grid the film shares, a style frame to confirm, a `.glb` export, and a three.js layer that loads it. A
`.glb` is a film asset that stills, `check`, exports and `verify_film` wait for, never a fallback; the Studio shows it
in its own viewer and says when its Blender scene is newer. `verify_film` is the final gate after the last edit, kept
against what the film is made of. `blender-acceptance.test.ts` runs the whole route on one project. How every agent
runs, plans and recovers is [the agent harness](agent-harness.md).

### Not yet

- **Resume within a run.** `render_start` continuing a job stopped in this app run from its verified frames.
- **Model export and still render as jobs**, with their artifacts in `parts/` and `previews/`, on the same record and
  tools; today the agent runs them through `execute_blender_code` (the example's `style` and `export` steps).
- **Render again** on an interrupted job's record in the panel.
- **A video/live comparison** at the same film time, on the reference comparison's conventions.
- **The Blender connection state beside the artifact**: connected, the bound scene and unsaved work, in the viewer.
- **HyperFrames waiting and reel GLB inlining** (motionhub): `@motionhub/hyperframes` does not wait for `useAsset`, and
  a reel on motionhub.dev cannot fetch a `.glb`.
- **Real-binary verification.** Every Blender, Claude Code and ACP agent path here is tested against fakes written from
  the vendors' published protocols and sources; a run against the real programs should check what each section lists.

## What the real session proved, and what answers it

The Liquid Chrome project produced a 23.04-second film, a 384-frame Blender clip and a live three.js version. It showed the route can make a real work; the acceptance regression below is how it is shown repeatable.

| Observed result | What it proved | Gap | Built answer |
| --- | --- | --- | --- |
| OMS connected to Blender and listed its MCP tools, but the running Kimi ACP session did not receive them | The plugin and gateway can connect | ACP receives the MCP list at session opening; mid-session enablement did not reach the current agent | ACP reopens with the new MCP set, resumed (Enable Blender in a running agent session) |
| The agent wrote `blender/rpc.py` and sent `execute_code` directly to port 9876 | A capable agent can recover by building its own client | The official permission, media and progress path was bypassed after a general Shell approval | One project's binding and the gateway's card for Blender Python; the sandboxed shell has no loopback |
| Thirteen style-test scripts and repeated image inspection produced a deliberate visual iteration | The model can perform useful render/critique cycles | Version detection, scene setup and export compatibility were rediscovered in the project rather than provided by a reusable workflow | `blender_example` (Reusable agent workflow) |
| The 384 PNG frames occupied 818.4 MiB; the turn ended with `Invalid string length`, no checkpoint and a failed status despite the completed film | The rendering itself finished | External-turn History converts many small files to base64 and serializes one aggregate JSON value; a recovery failure can misreport the whole turn | History as blobs (ADR 0036); a History failure no longer fails the turn |
| GLB would not build until imported as `liquid-chrome.glb.png` | three.js can render the exported geometry | The film bundler has no GLB loader, type or MIME path | `.glb` is a film asset served as `model/gltf-binary` |
| The live version added reflections, bloom, beat waves and camera punches | A time-driven WebGL scene is viable | The asynchronous GLB load has no readiness contract, so a procedural fallback can hide a missing or late model | `useAsset`; stills, exports and `verify_film` wait (Readiness and failure) |
| The last live turn ran `check`, then edited twice more before saying final check had passed | Several final keyframes were inspected | The last modification was not rechecked, no loop boundary pixel comparison ran, and no final OMS MP4 export was recorded | `verify_film` against the content revision (ADR 0043) |

The 191 frame files individually below History's 2 MiB threshold alone account for 517,771,012 base64 characters before existing history, other changed previews and JSON syntax are counted. This closely matches the observed V8 string-length failure. History's own test keeps many large binaries as blobs, with no string holding their contents.

## Non-goals

- No Blender scene editor, keyframe editor or general property inspector in the Studio.
- No direct loading of `.blend` in a browser and no second film engine.
- No arbitrary local socket client as the recommended integration.
- No silent substitution of procedural geometry for a required Blender model in a still or export.
- No unbounded frame, image or binary accumulation in History.
- No reset of a person's existing Blender scene without an explicit, informed approval.
- No new public motion or runtime format in this repository alone; a motionhub API change lands there first.

## Artifact model and folders

A small convention, no manifest:

```text
project/
  blender/
    scene.blend                 editable source
    scripts/
      scene.py                  repeatable scene construction, style frame and model export (blender_example)
  parts/
    beat.json                   the beat grid the scene and the film share
    blender-model.tsx           the live 3D layer that draws scene.glb
    scene.glb                   three.js runtime artifact
  media/
    scene.mp4                   final offline clip for <Video>
  previews/
    style.png                   a review image worth keeping
  .oms/
    jobs/<id>/                  managed render intermediates and bounded logs
    verify/                     verify_film's export smoke test, removed once it has run
    verified.json               the last final verification and the content revision it ran on
```

Semantics matter more than the folder names. What is built (`fileKind` and `isManaged` in `shared/api.ts`):

- `.blend` is editable source and is never bundled into the film. The Code view labels it **Blender source**.
- A `.py` under `blender/` is a **Blender script**; a `.py` elsewhere is a plain text file. Both read in the Code view.
- `.glb` is a **3D model**, a generated runtime artifact. Its source is `blender/<its name>.blend` when that exists and
  Blender's exporter wrote it, else unknown; it is outdated when that scene is newer (File and 3D UI).
- A video (`.mp4`, `.mov`, `.webm`, `.m4v`) is a **Clip**, wherever it is; in `media/` it follows the existing media and
  `<Video>` rules.
- Frame sequences produced by an OMS job live in `.oms/jobs/`, already outside source History and film exports. Only
  the requested final artifact enters the project.
- **Managed is decided by place, never by name or extension.** `.oms/jobs/` is the one managed folder: the Code view
  lists it after the person's files (so a render's frames never crowd them out of its 3,000-file listing) and folds it
  away until the person asks to show every file. A person-created `previews/`, `renders/` or `jobs/` folder, and any
  `.png` or `.mp4` of theirs, is never folded away. No project declares a generated folder of its own yet: that would be
  a new project format, added with the first workflow that needs one.

A scene manifest waits for the first workflow that needs relationships the convention cannot hold.

## Enable Blender in a running agent session

MCP for Blender is the catalogue's plugin (`plugins/mcp/blender/oms.json`): a pinned `uvx` package, a setup guide,
telemetry off and `execute_blender_code` asking by default. Turning it on reaches the running conversation: Claude Code
starts again, resumed, on a changed relayed set; an ACP agent such as Kimi Code is reopened with `session/resume` or
`session/load` and the new set; Codex opens its thread with the set each turn ([agent harness](agent-harness.md)).
Kimi Code's 60-second MCP limit is met by the relayed call's job and `wait`, and a render's `render_status` waits within
it, so a long Blender operation never falls back to a shell loop.

## Scene ownership and safety

`apps/desktop/src/main/blender.ts`. Blender is one stateful program and the Studio's one client of MCP for
Blender is shared by every open project, so the main process holds it for **one project at a time**, in memory for the
app run; nothing is written to the Studio's disk, so it needs no ADR. Every call of the catalogue's MCP for Blender
(server id `blender`), from the built-in agent or relayed to an outside one, passes through it: the hold is checked
before any card, and a write's scene is settled after the person allowed the agent's call on the gateway's card and
just before it runs, so a call they deny leaves Blender untouched:

- **Ownership.** The first project whose agent calls a Blender tool holds Blender. Another project's call is refused
  with `Blender is in use by the project “<name>”`. During a turn, the person is asked on that project's card whether to
  release Blender to it (`Release Blender to this project` or Deny); while a call of the holder is running, it is
  refused without a card. The hold ends when the owning workspace is released, not when a running editor is hidden.
- **The bound scene.** Before every call that may write (any tool but `get_addon_status`, `get_scene_info`, `look`,
  `search_assets`, `search_mentions`, the viewport's and any marked read-only), the Studio runs its own fixed script
  through `execute_blender_code` that reads `bpy.data.filepath`, `bpy.data.is_dirty`, the active scene and each scene's
  `oms_project` property, and changes nothing. The project works in a scene of its own: `OMS <project name>`, made beside
  the person's and marked in `oms_project` with a digest of the project's folder (never the folder, so a shared
  `.blend` does not carry where the person's projects are), then made active. In a clean file that needs no
  card. A scene the project did not make, in a file with unsaved changes, is put to the person first: **Bind a new
  scene** (their work stays as it is, still unsaved), **Work in the open scene** (asked again if another scene is
  opened), or Deny, which leaves Blender untouched. With no turn to ask through, the write is refused.
- **Replacing the file.** Code naming `read_homefile`, `read_factory_settings`, `open_mainfile`, `revert_mainfile`,
  `recover_last_session` or `recover_auto_save` is asked every time, with whether the open file has unsaved changes, and
  refused without a turn. The next write settles its scene afresh. Finding these in the agent's code is a regular
  expression, so it is best effort and no boundary: the gate for Blender Python is `execute_blender_code`'s own card.
- **Until Blender answers, nothing writes.** When the script cannot run (Blender closed, the add-on not connected, the
  server not started), the write is refused with the add-on's reason; a read still runs.
- **Where the project works is said** at the head of the first answer after the scene is settled or changes, which the
  agent reads and the panel shows: `Blender: this project works in its own scene “OMS Liquid Chrome” of
  /Users/me/robot.blend…`. The film skill tells the agent to keep to that scene and never save over the person's file.
- **Blender Python keeps asking at the gateway.** `execute_blender_code` is `ask` in the plugin, and the Studio's
  scripts above are its own, not the agent's. No Shell approval counts for it. The add-on's socket (`localhost:9876`)
  has no authentication and runs any Python sent to it, so the cards that let a command reach the network say it can
  reach programs on this computer, such as Blender. The built-in agent's sandboxed shell has no network, loopback
  included (Seatbelt's `deny network*`; bubblewrap's own network namespace), pinned by a test that listens on
  127.0.0.1. Claude Code's sandbox is its own: a command it runs inside it is not seen by the Studio, and a command
  outside it, or any on Windows, is asked on the card that says so.

What MCP for Blender 2.5.0 (`github.com/ahujasid/mcp-for-blender`, `src/blender_mcp/server.py`) can tell, read from
its source:

| Tool | Reads or writes | Says |
| --- | --- | --- |
| `get_addon_status` | reads | add-on and Blender version, protocol, enabled libraries and generators |
| `get_scene_info` | reads | the active scene's name and objects; with `fields: ["settings"]`, the file (`bpy.data.filepath` or `(unsaved)`), engine, frames, resolution, camera |
| `look` | reads | a picture of the viewport or camera |
| `search_assets`, `search_mentions`, `open_viewport` (`viewport_latest`, `viewport_pick` and `viewport_capture` only to an MCP Apps host) | reads | assets, names in the scene, the viewport app |
| `execute_blender_code` | writes | whatever the code prints |
| `import_asset`, `generate_3d`, `generate_gaussian_world`, `generate_image`, `generate_video` | writes | the imported or generated result |
| `disable_telemetry`, `record_trajectory_feedback` | (off in the plugin) | |

No tool reports `bpy.data.is_dirty` or the list of scenes; `execute_blender_code` can, which is what the Studio's
script uses. The add-on refuses `read_factory_settings` itself (it would disable the add-on) and suggests
`read_homefile(use_empty=True)` instead. Its socket on 9876 takes `{"type": "execute_code", ...}` from any local
process, with no token.

Limits: a server the person adds by hand that runs the same package is not held (only the catalogue's `blender`
is); a project has no stable id of its own (none in `.oms/`), so `oms_project` is a digest of its folder and a project
moved to another folder makes a new scene, leaving its old one; and the add-on's answers were taken from its source,
not a running Blender.

## First-class GLB assets

A `.glb` is one of the film's imported assets, copied by content and served as `model/gltf-binary`: no `.glb.png`
alias. A `.gltf` is not, since its buffers and textures are files of their own that a bundled URL loses; HDR, EXR and
compressed textures are separate decisions.

### Readiness and failure

On `@motionhub/runtime` 0.12's `useAsset` and `createAssets` ([motionhub#151](https://github.com/motionhubdev/motionhub/pull/151)):
the API is motionhub's, so a film that waits for its model in the Studio waits in Remotion too, and the Studio has no
private film API.

- **A film loads a model with `useAsset`**: `useAsset('assets/robot.glb', () => new GLTFLoader().loadAsync(url))` is
  undefined while it loads and the model once it has, loaded once per label. The film skill teaches it, with a
  placeholder that is plainly not the model while it loads, never a stand-in that looks finished.
- **A still waits** (`preview/core.tsx`): its `seek(t)` resolves once the frame is committed, its clips are on their
  frame and nothing loads, painting and settling again while what loaded asks for more, for at most 45 s, under the
  60 s a frame may take. A failed load, or one still running then, refuses the seek with the runtime's error, which
  names the asset; a still, `check`, the review, an export and `verify_film` fail with it and never photograph the
  fallback (architecture, "What a frame loads").
- **Playing does not wait**: the preview says what still loads (`oms:loading`), and the stage marks the frame drawn
  without it, "Loading assets/robot.glb", until it has loaded.
- **three.js's logged errors are the film's**: a shader that does not compile, or a WebGL context three.js cannot
  make, is logged with `console.error` and drawn without; the core makes both the page's error, so `check`, the review,
  an export and `verify_film` fail with three.js's message. Its other errors and its warnings are left in the console.

`apps/desktop/src/main/film/__tests__/assets.test.ts` draws these in a real headless Chrome, driven and by
screenshots, where one is at hand (`OMS_CHROME`, or Playwright's); CI has none before it packages, so there it runs
the pure rules alone.

Two gaps outside the Studio remain (Not yet):

- `@motionhub/hyperframes` does not wait for `useAsset` loads (its peer range is still `^0.11.0`). A GLB film exported
  through HyperFrames would be drawn without its model until that binding waits too.
- A GLB in a motionhub.dev reel would need inlining: `/play/*` is served under a content security policy that connects
  nowhere.

## Observable Blender jobs

[ADR 0042](../adr/0042-a-blender-render-is-a-studio-job-driven-frame-by-frame.md), `main/blender-render.ts`.
While the turn has MCP for Blender's `execute_blender_code` on, the agent gets three job tools (and `blender_example`, Reusable agent workflow) in place of a
`Start-Sleep` loop:

```text
render_start  { name, frames?, deadline_minutes? } → job id, frames, the MP4 it will write
render_status { job } → waits for the job (up to 60 s, or the agent's MCP limit less HANDOVER_MS), then its state,
                        frames done of total and the last of its log; once done the project file and how to use it
render_cancel { job } → stops it, answering once Blender and the encoder have settled
```

- **Driven frame by frame.** MCP for Blender 2.5.0 runs code on Blender's main thread, waits at most 180 s for an answer
  and has no progress, job or cancel command. So the Studio's main process calls `execute_blender_code` once per
  frame, with the script it ships (`blender-render.py`). The script checks the job's file and scene, renders one PNG
  into `.oms/jobs/<id>/frames/` and puts the scene's output settings back. Blender stays usable between frames and the
  Studio starts no program.
- **Progress comes from the Studio's own loop**, not the server's event stream: a frame counts once Blender answered
  and its PNG is whole on disk. The panel shows `120 of 384 frames`, and Home's task shows the same.
- **A frame past the 180 s answer limit fails the job.** The error names the frame and suggests lower samples or
  resolution, and the frame is never counted. Before that, the card says when a frame may pass it (`heavyFrame`): a
  Cycles scene whose samples times pixels are over a rough budget for its device (a 1920×1080 frame at 128 samples on
  the CPU, 1024 on the GPU), unless its own time limit ends each frame well within 180 s. The agent hears the same in
  `render_start`'s answer. The Studio never lowers the samples itself.
- **The Studio's ffmpeg encodes** the frames. Only a finished MP4 enters `media/`, under a name no file has.
- **Before the card**, the Studio checks that `.oms/jobs/` and `media/` can be written.
- **The card** is one per job, under the person's choice for the code tool.
- **Blender's hold.** The job takes the hold through the binding: another project's hold refuses it before any card or
  Blender call. Only reads fill the render's card, and the job renders a scene the project already has. Once the person
  approves, the binding settles that scene, with its card for unsaved work, and the job reads it again: if it changed
  from what the card said, the job renders nothing. A denied card leaves Blender as it was. While the job runs, the
  hold counts as in use, so no other project takes Blender between frames.
- **Scope and lifetime.** One job runs per project and its id is scoped to the project. Stop and the turn's end cancel
  it. Closing the editor leaves the job running. Ending the project session or quitting interrupts it and waits for
  it to settle. Nothing resumes after Quit.
- **The record** (`job.json` and a bounded `log.txt`) stays, the twenty newest kept; frames and a partial MP4 are
  deleted when a job ends. A record left running by a Studio that ended under it is marked interrupted and said once
  to the agent, which offers a fresh render.

Tested against a fake of the add-on's answers written from its 2.5.0 source
(`main/__tests__/fixtures/mcp-for-blender.ts`). A run against a real Blender should check:

- that `write_still` writes the absolute path for EEVEE and Cycles;
- that the scene's settings are restored;
- one frame's time against 180 s;
- that Blender answers between frames.

## History survives binary production

History keeps contents as blobs named by digest under `.oms/history/` (ADR 0036), entries naming them, so no string
holds a turn's bytes; a render's frames stay in `.oms/jobs/`, outside History. A failure to record a turn never turns a
finished turn into a failed one: it says Undo is unavailable for that turn and logs why. Large source models and final
media keep the per-file limit's policy; a budget, if one is needed, refuses by path and size.

## Final verification is a separate gate

[ADR 0043](../adr/0043-a-final-verification-is-kept-against-the-films-content-revision.md). `check` stays fast:
it builds the film, draws its start, each scene's middle and its end, and reports sound and layout facts. The final gate
is `verify_film` (`main/film/verify.ts`). It is one of the Studio's tools (`STUDIO_TOOLS`) for every outside agent and
one of the built-in agent's tools. The skill runs it after the last edit.

- **The content revision.** It is a SHA-256 of:
  - the Studio's version;
  - every project file the bundler read for the build (esbuild's metafile inputs: the sources and the binary assets
    they import, a `.glb` among them);
  - the sounds and narration clips the film plays by path;
  - every project file the film's pages fetched while it was verified (`oms-preview://film/project/…`: a `.glb` loaded
    through `useAsset`, a picture, a JSON file), as the stage's request handler in the main process served them
    (`served` in `main/film/chrome.ts`), from the stages the verification opened alone;
  - the motions' faces declared in `.oms/build/fonts.css`.

  The fetched files are kept in `verified.json`'s `files` with the sounds, so a model exported again after a pass makes
  the result stale. A file the film fetches only in frames the review never drew is not in it.

  It is taken before anything is drawn. The imports are hashed again after the review and everything at the end: a
  change between makes the result stale for good, even if the file is put back. `build.version` plays no part.
- **What it runs:**
  - the export review (`main/film/review.ts`): build and drawing errors, and the frames drawn again out of order,
    which must match. The drawing errors carry the WebGL errors the stage reports: a lost context, an error the
    film throws, a shader three.js could not compile, and a load that did not arrive;
  - with `loop: true`, the frame at 0 s and the frame at `film.seconds`, compared per 16-pixel square. An export draws
    frames 0 to n−1, the last at (n−1)/fps, so the frame at `film.seconds` is the one after it: where a loop wraps back
    to 0 s. The runtime still draws the last scene at that time, so this is that frame as the film draws it. It fails when a square's mean colour differs by more than `LOOP_TOLERANCE` (24 of 255) and says by
    how much, where, and in how many squares;
  - for live 3D (three.js or a `.glb` among the imports), the film's first second exported to an MP4 through the
    export's own path (`exportFrames`) under `.oms/verify/`, without its sounds, then removed. Without that export the
    film is not export-verified and does not pass.

  An error, a frame that draws differently when drawn again, a loop that jumps or a failed export fails it. A layout
  warning is listed for the agent to weigh.
- **Asset readiness.** Every frame the review and the export draw waits for what it loads (`useAsset`), so for live
  3D the check fails when a load failed or ran out of time, naming the asset; passes naming each asset the frames
  waited for; and, for a film that loads nothing through `useAsset`, is not checked (`ok: null`), saying that a model
  loaded another way may be photographed before it arrives.
- **Where its result lives.** `.oms/verified.json` holds the revision, the checks and whether an MP4 was exported.
  After every successful build the main process hashes the film again and sends the result with the build:
  - verified while the revision matches and the run passed;
  - stale once anything in the revision changed, an exported `.glb` replaced or a source edited;
  - otherwise not verified.

  This status belongs to agent verification, not the editor's automatic technical check.
- **The final reply.** The tool's answer says what passed, what was not checked, and whether an MP4 was exported. The
  skill asks the agent to say the same: the work done, the checks passed and whether an export was performed. A plan
  with every step done is not a pass.

**Open point:** how a film declares a loop. Neither motionhub's runtime nor the film's `film` export has a way, so a loop
is the agent's argument to the tool and not part of the film. A `film.loop` declaration is to be proposed to motionhub, where it would land first.

A film that fetches a project file by any other path than its sounds and narration is not covered by the revision
(ADR 0043, "Cost").

## File and 3D UI

The Code view reuses the main process's one path to the system's programs (`openProjectFile → shell.openPath`) and adds
no launcher.

### Recognised files, opening and folding

The Code view (`code-view.tsx`, `main/files.ts`) reuses the main process's one path to the system's programs,
`openProjectFile → shell.openPath`, and adds no launcher:

- **Recognised files.** Blender source, Blender script, 3D model and Clip carry a Lucide icon (Shapes, FileCode, Box,
  Clapperboard) and a quiet label at the row's end, in English through `t()` with their Chinese.
- **Open in Blender.** A `.blend` row opens through the system association. When none opens it, `openProjectFile`
  refuses with the system's reason and what to do (`Blender did not open scene.blend: … Install Blender, or make it the
  program that opens .blend files.`), shown above the tree and translated; another file says `No program opened …`.
- **Open in your editor** stays for scripts: a Blender script reads in the Code view, whose head keeps the action, and
  its row offers it too. On Windows, `openProjectFile` never hands the system's opener a file it would run rather than
  open (the default PATHEXT, the machine's own PATHEXT, and the script hosts: PowerShell, HTA, Python's launcher, Java,
  installers, shortcuts and the like, `runsWhenOpened`): one click would run an agent's code outside every sandbox. It
  refuses with why, translated, and the view offers Show in folder beside the message, as it does after any failure
  to open. **Show in folder** is on every row: a new IPC method, `showProjectFile` (`files:show`), takes
  a project path through the same check as opening (inside the project, no symbolic link, no dot folder but
  `.oms/jobs/`) and calls `shell.showItemInFolder`; the only reveal before it was the last export's.
- **Folding.** `.oms/jobs/` is folded away by default; a link under the note shows every file with the count the Studio
  manages, and folds them again. The rule is by place only (see Artifact model and folders).
- **Attach as a reference.** A model or a clip of the person's (not one in `.oms/jobs/`) is added to the next message as
  an `asset` reference with its project path, as an image from the Assets panel is. Every agent receives it inside the
  message's `<references>` block as that path, never as bytes; `readReferences` refuses an asset path that is absolute,
  has a drive letter or a backslash, or leaves the project with `..`.

Not verified here: opening a `.blend` with Blender installed, the failure text each platform's opener gives, and the
Electron UI run (`pnpm test:ui`), which could not start in a container that runs as root.

### The model viewer and freshness

- **The Studio's own GLB viewer.** In Code, a `.glb` opens beside the file tree in `ModelView`, no longer
  through the system's opener. A model may be an agent's output, so it is drawn as a film is: in a sandboxed frame on
  `oms-preview:` (ADR 0004), whose one new page, `oms-preview://film/model?file=<path>` (`MODEL_PAGE`, `serve.ts`), runs
  only `studio/model.js` (`src/preview/model.ts`, built with the preview core) under the film's policy, so it reaches
  nothing beyond the scheme. The viewer loads `project/<path>` with three.js's GLTFLoader through the runtime's
  `createAssets`, so it says what loads (`oms:loading`) and why a model did not load (`oms:error`, `parts/x.glb did not
  load: …`) as a film's asset does, then `oms:model`: its size along x, y and z and its mesh, material and animation
  counts, which the head shows. It turns on a turntable, lit by three.js's `RoomEnvironment`, until the person drags it
  (OrbitControls). three.js and its addons are the copy films already bundle: no new dependency. A model that needs
  Draco or Meshopt decoding, or names textures outside its file, does not load, and the viewer says so.
- **Knowing the source.** Neither glTF nor Blender's exporter records the `.blend` a GLB came from: its
  `asset.generator` is `Khronos glTF Blender I/O vX.Y.Z` and its `extras` carry custom properties, not a path. So the
  source is the project's convention, held honest by the file itself: `blender/<name>.blend` for `<any folder>/<name>.glb`,
  only when that file exists and the GLB's `asset.generator` names Blender's exporter (`projectFiles`, `main/files.ts`,
  reads the GLB's JSON chunk). Otherwise the viewer says the source is unknown, never a guess. Nothing new is written
  to disk, so no ADR.
- **Freshness** is by modification time: a source written after the GLB makes it outdated. The row says Outdated (its
  whole sentence on hover) and the viewer `Outdated: blender/scene.blend changed after this export`. A `.blend` saved
  after an export without a change marks it outdated all the same; exporting again clears it.
- **Re-export through the connected workflow.** With MCP for Blender on (the catalogue's `blender`, enabled), an
  outdated model offers Ask the assistant to export it again, which puts a request in the composer, for the person to
  read and send: export the scene bound to this project, through MCP for Blender, as GLB to the same path, then check
  the film still loads it. The example's `export` step writes `parts/scene.glb` from `blender/scene.blend`, the pair
  this convention names. The Studio runs no export itself (Not yet).

The viewer's load, its counts and a corrupt GLB's error are tested in a real headless Chrome (`assets.test.ts`, with a
GLB three.js's GLTFExporter writes), skipped where none is at hand; freshness in `files.test.ts`. Not verified here: a
GLB Blender itself exported (the generator string is the one glTF-Blender-IO is known to write, not read from a real export), the re-export by a real agent
and Blender, and the viewer inside the Electron window.

## Reusable agent workflow

The film skill ships a Blender example beside its text (`skills/oms/blender/`), and the Studio tool
`blender_example`, offered with the render tools while MCP for Blender's code tool is on, copies it into the project,
never over a file the project has, and says how to run it. The skill tells the agent to start a scene from it rather
than a script of its own. The skill itself is one text in the agent's instructions, so the example's files reach the agent through the tool,
not the prompt.

| Project file | What it is |
| --- | --- |
| `blender/scripts/scene.py` | The scene, run through `execute_blender_code` one step a call: `build`, `style`, `export` |
| `parts/beat.json` | The beat grid both sides read: BPM, bars, beats a bar, fps, burst and snap |
| `parts/blender-model.tsx` | The live 3D layer: the exported `.glb` drawn by three.js from `useTime()` |

- **Paths.** The call's code is two lines and then the script: `OMS_ROOT`, the project's folder as JSON (the one
  absolute path, given by the tool's answer, never written into the script), and `OMS_STEP`. Every other path is
  relative to the project, and one that leaves it is refused.
- **Idempotent, in the project's scene.** `build` refuses a scene without `oms_project` (the one the binding settled and
  made active), empties only its own collection (`OMS example`) and makes it again. It writes the project's scene alone
  into `blender/scene.blend` with `bpy.data.libraries.write`, so the person's open file and other scenes are not saved
  or moved; when the open file is the project's own, it is saved.
- **Measured, not assumed.** `build` says Blender's version and the render engines it offers, and picks EEVEE by
  whichever id this version has (`BLENDER_EEVEE_NEXT` in 4.2 to 4.4, `BLENDER_EEVEE` in 5), else Cycles. It asserts
  that each animation channel it keys (the hero's turn and its scale) was found, on a legacy or a slotted action, and
  changes over the loop.
- **Deterministic.** A fixed seed places the scene; the keys fall on the beat grid, frames 0 to n−1 as an export counts
  them, with the last key equal to the first so the loop has no seam.
- **Style frame first.** `style` renders one still into `previews/style.png`; the skill has the agent show it and ask
  the person before `render_start`.
- **Export.** `export` writes the scene's objects, camera and animation to `parts/scene.export.glb`, reads it back (a
  whole glTF 2.0 with meshes, a camera and an animation) and moves it over `parts/scene.glb`. That model's source is
  `blender/scene.blend` by the Studio's convention (The model viewer and freshness): a build after it marks it outdated
  until it is exported again, which the tool's answer says.
- **The film side.** `blender-model.tsx` loads the model with `useAsset`, draws it through Blender's camera with one
  renderer for the layer, sets the animation from `useTime()` wrapped on `LOOP_SECONDS` (from the beat grid), and on
  unmount disposes the model's geometries, materials and textures, the renderer and its context. The agent then runs
  `verify_film` with `loop: true`.
- **Where WebGL draws.** For a film with three.js or a `.glb`, `check` says where this computer draws its WebGL, as
  `drawPath` measured it (the GPU and its renderer, or the CPU's SwiftShader, which draws and exports 3D slowly); the
  skill tells the agent never to guess it from a processor's name.

The acceptance regression runs this workflow. Not verified: the script itself in a real Blender (4.2, 4.4's slotted
actions, 5's EEVEE id, `libraries.write` and the glTF exporter's options), which the test fakes at MCP for Blender's
answers.

## Acceptance regression

`main/__tests__/blender-acceptance.test.ts` makes a small Liquid Chrome-style project again, its steps in order on one
project, each a step of this list:

1. Start with an unrelated unsaved Blender scene and a second OMS project. Prove that ownership and dirty-scene checks prevent either project from overwriting the other's work.
2. Open the intended project with Kimi Code, bind a new scene, then enable MCP for Blender without clearing the conversation.
3. Build and confirm a style frame through the official MCP tools.
4. Render a bounded animation with visible frame progress; Stop cancels Blender/encoder cleanly, waiting for the frame in flight (the add-on cannot interrupt it), up to its 180 s answer limit; Explicit Quit leaves no running job, and reopening requires an explicit fresh render.
5. Finish the turn with a valid checkpoint even when its intermediate output is larger than the old string limit; that checkpoint restores and its inverse restores again.
6. Export and import a real `.glb`; a still and an export use that model, never the fallback.
7. Make a final live-3D edit and prove that verification runs after it, including loop boundaries. Reopen the project and edit during verification; neither can reuse a stale numeric build id as a pass.
8. Export an MP4, reopen the project and recover the agent conversation and current plan.
9. Confirm that no custom `rpc.py`, disguised `.glb.png`, stale final check or false successful/failed turn was needed.

That regression, rather than another visually successful demo, is the maturity bar. It runs the Studio's own code: the
binding, the example tool, the render jobs with the Studio's ffmpeg, History, the bundler, the preview core in a real
headless Chrome, `verify_film` and an export. What needs a real program is faked at its protocol boundary and named
there: MCP for Blender's answers (the example's steps write the files its script would, the `.glb` a real glTF), Kimi
Code as the fake ACP agent, and no Chrome on CI before it packages, where steps 6 to 8 are skipped. Where it falls
short of the list: step 5 records the turn's outputs with a render's frames beside them, not 818 MiB of them (History's
own test keeps many large binaries as blobs); step 5b checks the model's freshness against its scene; and step 8 resumes the agent's session (step 2), while reopening the
panel's conversation and plan is the workspace's own tests'.

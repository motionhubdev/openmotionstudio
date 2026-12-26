# The creator's workflow

> **Status:** Current · **Updated:** 2026-12-26

How a creator explores a film, points at a change, checks the result and returns to earlier source.

## Start and explore

Home keeps the library, playbooks and app settings in one window. Starting a film, importing one, duplicating a
project or choosing a card opens a dedicated editor. Choose the same project again to restore or focus its window.
The editor's Home button brings the library window forward without closing the film. From an editor, open app
settings in Home and keep editing in the original window.

Closing an editor does not cancel work. Save or clear a draft first. A running task can continue; a question or
approval still needs an answer. The reminder for running work is optional, but the one for pending input is not.
Use the list under **My projects**, the tray menu or a task notification to return to the editor. A completion or
failure after closing stays listed until the project is reopened or the Studio quits. If Home is hidden, choose Home
in the tray or launch the Studio again. Quit stops background work; restarting does not resume it.

The outline marks the scene under the playhead and, while the film plays, keeps it in view unless the person moved
the list in the last few seconds. A scene's layer can play alone over its scene, every other layer hidden, until the
person plays, seeks or steps. The timeline
zooms about the pointer with Ctrl and the wheel, turns a page as the playhead nears its edge while the film plays (the
person scrolling it takes it over), and shows the last check's issues on its ruler, each one click from the assistant.

Starting from a playbook creates a fresh project in the default workspace, preserving earlier projects. A blank film
also gets its own workspace directory without a folder picker. The workspace defaults to Documents/OpenMotionStudio
and can be changed in Settings → General → Workspace; existing projects stay where they are. Continue creating and
My projects reopen existing projects.
Import project (at the right of the prompt's foot, or Ctrl/⌘ O) takes what the person picks: a project folder, opened
where it is (on Windows and Linux, whose dialogs pick files or folders but not either, by its `film.tsx`), or a `.oms`
an agent packed with `oms pack`, taken into a new folder in the workspace and opened
([ADR 0019](../adr/0019-a-film-travels-as-one-oms-file.md)).
A `.oms` opened from the system (a double-click, Open with, a drop on the Dock) is imported the same way, by the
running Studio or one it starts; a file that is not a film is said in a message box. The installers register the
type: Windows's NSIS installer (and its uninstaller removes it), and macOS's app, which declares
`dev.motionhub.studio.film`. On Linux the AppImage and the tarball name the type in their desktop file but install
nothing; once that desktop file is installed, `xdg-mime install --novendor resources/openmotionstudio-film.xml` from
beside the program (the AppImage's mount, or the tarball's folder) teaches the desktop what `*.oms` is.
No provider is needed to play, inspect, check or export a starting point. The assistant's brief prepares a message with the subject, audience,
length and aspect ratio; it never sends a message or edits the film by itself.

Before it writes a new film, or takes one in a new direction, the agent writes `film.md` at the project's root: the
film's intent in a few lines (who it is for, a benchmark and what to take from it, three ways to tell it and the one
taken, the takeaway, the hook, the signature moment, the look, the tempo when the person gives music, what to avoid).
The film skill gives the file its meaning, as it gives `shots.md` a remake's. The Studio reads its first heading as the
film's title ([Film titles](../prd/film-titles.md)), shown on Home, in the window and in the project's menu and given
to the export's and film file's names; renaming the film writes that line alone, recorded in History, and a title an
agent wrote is said on a divider at the end of its turn with Change back. It is the person's to read and change, the agent reads it again on every turn, and it travels in a `.oms` with the film. A
person's own `film.md` would be read as one.

The Outline lists global layers, scenes, their layers and script lines. Picking one pauses and locates the preview;
its message action attaches an explicit reference and focuses the composer. A layer's dashed box is its declared
layout, not a measured claim about its rendered contents. Script lines are read-only. The timeline shows scenes,
marks and declared layer spans, with fit and zoom controls; no keyframes or timings are edited there. A scene's Play
control plays only its span, with the endpoint enforced inside the player. Manual seeking and normal playback leave
that scoped playback. F focuses the film and restores the previous panel visibility; panel widths are retained.

The Motions panel can preview a catalogue reel before adding it. The main process caches same-host MP4 reels and HTML-player resources under
`.oms/reels/`, capped at 50 MB, and the renderer plays the local preview URL. HTML players use an opaque sandbox and a separate catalogue host/CSP
that cannot fetch project files; all remote asset requests remain in the main process. A film reaches only the film
host, by fetch or by navigation, so it can never have the main process fetch a URL it wrote. A missing reel is explained.

## Project assets

The Assets sidebar and **Tools → Asset library** use the same `media/` files. The sidebar keeps preview, playback
and attachment next to the film. The library adds grid and list views, usage filters, sorting and a detail view.
A file's creation time supplies the recent order, not an inferred time of first use in the film.

- **Import** with the file picker or drop files on either asset view. The preload gets paths from actual dropped
  files; the main process checks the files, keeps the originals and returns the project paths it took. A regular
  file directly in `media/` with identical contents and the same extension is reused even under a different name.
  A name collision with different contents gets a numbered suffix, never an overwrite.
  Video (MP4, MOV, WebM, M4V) must pass the video probe and be at most 2 GB. Images, sound and fonts
  have a 50 MB limit per file. Previewing a font never installs it. A video's own player can seek by byte range.
  Audio previews use the timeline's `soundPeaks`, which covers at most the first 30 minutes.
- **Use in a request.** Choose one or more files, use @ or drag an asset into chat to attach project-relative paths
  within the message's eight-reference limit. This does not make reference-library copies. Dropping on the picture
  pauses playback and adds a position mark. External files dropped there are imported first. If one image or video
  hits a recognized image or video, choose whether to replace that element or add a new one **before** the import;
  cancel takes no file. A pick on recognized media can also preview the original or start a replacement. None of
  these actions sends the draft, changes the film or overwrites a source file.
- **Locate a use.** An image or video can report its actual source when picked (`oms:picked`) or sampled during
  editor preview (`oms:time`). Resolve only a known project path or an unambiguous build mapping (`mediaInputs`),
  never a matching basename. Locations are navigation hints for this build, not file access or a scan of every
  frame. A rebuild clears observations. Sound locations come from `FilmInfo.sounds`. With no verified location,
  there is no time to seek to.
- **Organize.** In-use status comes from a project path named in source, independent of preview sampling. Rename
  one unused file in place, keeping its extension, or confirm moving unused files to the system trash. A mixed
  selection leaves in-use files alone. The main process rechecks the requested paths against the project's listed
  files before moving any. It never deletes them outright.

## Reference files

Home, project chat and the asset library ask once per selection about audio and video longer than 10 minutes. Keep each file intact, trim a separate copy to the first 10 minutes locally, or skip it. A readable stream without a known duration can only be kept or skipped. Picking and dropping use the same choices.

Home and project chat keep external files as **references**. Picking, pasting and dropping share the same intake rules for video, images, fonts and sound. The assistant studies a reference by default and uses [use_reference](reference-remake.md) only for source material the person wants in the film. The selected version stays in the reference library. For video, the Studio probes it with the shipped ffmpeg, refuses one over 2 GB, one ffmpeg cannot read and an eleventh,
copies it while hashing into `.oms/references/<first 16 hex of its SHA-256>.<ext>` (the same file is taken
once), finds its cuts once (ffmpeg's scene score over a 320-wide copy) and lists it in
`.oms/references.json`, written whole and moved in place. The new ones join the next message as references
(`kind: 'reference'`, by id), and the @ picker lists them under References. The agent looks with `study_reference`
(also on the Studio's MCP server): no name lists them; a name, a range and up to 12 frames answer one JPEG at most 1024
wide (tiled at 1280, sent fitted: ADR 0066), frames tiled left to right, with their times and the cuts in the range. A film never reaches a reference: its
build refuses an import inside `.oms/` and unapproved byte copies of reference videos,
and a `.oms` file leaves the `.oms/` folder out. The project's title menu moves every reference's file to the trash.
The stage's Reference view (R) previews images, plays audio, identifies fonts and synchronizes the selected video (`references.json`'s `shown`, else the last added) beside the
film, held to its time at the reference's `offset` (moved there when paused or scrubbed, put back past 0.15 s of drift
while both play), from the preview scheme's `reference` host: a listed id only, answered in byte ranges so a long
reference seeks without being read whole, and never reachable from a film's page, whose policy names its own host alone.
Each reference keeps its own offset; one is removed from the view's head, all from the title menu. The timeline then
draws a Reference lane: its span under the film's time, its waveform (the same peaks as a sound's, kept in
`.oms/peaks/`) and a tick at each cut.

## Make a precise request

A message carries up to five marks and eight structural references. A mark is an element picked or a region dragged
on the picture, or a stretch dragged along the timeline's Marks lane. A pick or region asks what should change there
in a box beside it (Enter adds the mark, Esc lets it go); a pick steps out to the element around it and back in. The
marks wait in the composer, each with its number, what and when it is, and its note, which can still be changed;
hovering one lights it on the picture and the timeline. Once sent, the conversation shows each with the frame the
model saw. References name a scene, layer, script line, local asset or check finding; they remain separate from the
creator's words in the composer and transcript. What was last selected in the outline or the timeline goes with the
next message as a reference, marked Selected, unless it is put aside. A scene, layer or line, marked or referenced,
tells the agent where film.tsx writes it.
Structural references and marks belong to the current build. A changed preview clears pending references with a
notice when the agent is not working, and the main process refuses stale picture references. A picked element's
properties in the mark's sheet start from its actual computed styles, and what the creator tries there goes to the agent
as exact changes. The composer keeps its words and marks when a request is rejected.

The assistant says what the agent is doing from its actual events (writing, the call under way, its plan's step under
way, else thinking), with its plan where it reported one, elapsed time and a stop action. These are activities, not a
claim of percentage completion or that the model checked every frame.
Stopping keeps completed source edits and their checkpoints. Each run of tool calls reads as one line (`Edited
film.tsx · Checked ×2 · Looked`, or `Now: Checking the film…` while it runs), its steps folded under it and the stills
it took beside it; when the same tool fails three times in a row, the progress card says so. The stage says the agent
is working, and Export waits for the turn.

When the agent needs a choice only the person can make, it asks with a card of up to four answers; clicking one sends it, or the person
writes their own. When the film does not build or stops drawing, the stage's error offers to hand it to the agent as
an issue reference.

Where a turn ends, a card says what it changed in the film's structure (`+1 scene · ~2 layers`), each item clickable to
select and find it, and the outline and the timeline light those items for a moment. The last turn's card can undo it:
its files go back, the turn leaves the conversation, and the message returns to the composer to change and send again.
The structure compared is scenes, their spans, layers' boxes and lines; what a layer draws inside its box is not.

Choose the built-in agent or a [coding agent](agent-harness.md#each-agent) in the composer (ADR 0008). Claude Code works with the project's files, the Studio's tools and its shell, with no
web; its commands run in its own sandbox, and what needs leave beyond it is a card as Codex's is (ADR 0038). It signs in on its own with `claude auth login` in a terminal. Models shows whether Codex is installed, new enough and signed in, links to OpenAI's page to install or
update it, and signs in through Codex itself, in the person's browser. Codex runs on its own sign-in and plan, in its workspace sandbox, and its work shows in the same panel:
its words, its commands and file changes folded into lines, the turn's changes and its undo. Its turns are
checkpointed from the files that changed, since it writes them itself. What it asks to do beyond its sandbox, a
command, files outside the project, the network, is a card in the panel with Allow once, all commands (or changes
outside the project, or that permission) for this session, kept by the Studio, and Deny; an edit inside the project needs no card, one into a motion from motionhub is refused, and anything it changes
in one anyway is put back after the turn and said. It gets the Studio's own tools, checking the film, a still of it (shown in
the panel as the built-in agent's are), the motion catalogue and a question card, and none of the person's other
Codex servers, apps or plugins. Switching agents keeps the project's visible conversation and pauses pending messages.

## Sending while the agent works

While the agent works, type or attach something to reveal Send beside Stop. Press Enter or click Send to
**Queue message** by default. Use the arrow on Send to change the action for this message only.

- **Another edit for later:** queue it for this project. Each request runs in its own
  turn, in order, even if you close the editor. Edit the text, remove a request, drag to reorder or move it to the
  front. Moving it to the front does not interrupt the current task.
  To send a queued item now, use its arrow. While busy, the arrow adds compatible plain text to the current turn.
  When that is not possible, **Stop and send** explicitly interrupts the current turn before running the item.
  Sending one item from a paused queue leaves the others paused. Pausing the queue also lets the current task finish.
- **A correction to this task:** choose **Add to this turn** for plain text. For example, “Use a dark
  background instead” can change the next step, not a step already completed. This is available with the built-in
  agent, Claude Code and supported Codex sessions. Queue a new command, skill change, attachment, mark or reference
  for its own turn instead. If the agent cannot take a correction, the Studio tells you it was queued instead.
  If Codex cannot confirm delivery, check the conversation before sending again.
- **A different task now:** choose **Stop and send** (Ctrl+Enter, or Cmd+Enter on Mac). The new request goes first
  after the current turn stops. Earlier edits and the other queued requests are kept. If you had paused the
  queue, this sends only the new request.

A question or approval needs your answer, not the next request in the queue. After a failure or a manual stop,
review pending requests before resuming. After a restart or change of agent, the queue waits for you to resume.
If the preview changed or you reloaded the project, remove any affected request and select the current picture
again. A queued command that changed or disappeared also needs a fresh selection. Your queue stays on this
computer, not in the exported film.

## Return to earlier source

History records the original and resulting bytes of files written by `write_file` and `edit_file`, grouped by agent
turn. Choose Version history in the project menu to browse the request labels and files added, edited or removed.
Before shows the state a rollback of this turn would produce; After rolls back only newer changes. For the latest
turn the second view is the current film. The preview uses the available media and libraries, not archived copies.
Select Restore this version to inspect the net file changes. Confirming restores the displayed state and starts a
fresh conversation. Restoration itself creates an inverse checkpoint.

History does not snapshot the entire folder, installed Motion libraries or imported media. A file over 2 MiB is media,
not source: an outside agent's change to one is not recorded, and no restoration touches it. Unrelated files are never
removed. New files created by the agent are removed only when restoring their creation, and can be brought back by
restoring the inverse checkpoint. Every affected file is checked against its last recorded contents before
restoration; an external edit since then, or a symlink, stops restoration rather than get overwritten. A hand edit made
between two restored turns leaves the file, but the later turn's checkpoint keeps it: undoing the restoration and
restoring that turn brings it back. Source writes
use sibling temporary files and rename. A failed multi-file restoration rolls back completed writes when their
contents still match; recovery information is retained if another writer prevents rollback. This is not a filesystem
transaction across a crash or concurrent external writers.

History lives in `.oms/history/`: each file's bytes once, in `blobs/` named by their SHA-256, and the list of
checkpoints naming them in `entries.json`. Blobs are written and read back before the entry that names them, and the
list is replaced in one rename only once it reads back whole, so a turn of any size keeps its checkpoint and a crash
leaves History as it was before or after the save. A restoration first checks History's copy of every byte it will
write, and changes nothing if one is missing or damaged. History is never pruned; blobs a crash left unnamed stay.

Checkpoint storage and rationale are in [ADR 0007](../adr/0007-local-checkpoints-track-agent-source-writes.md) and
[ADR 0036](../adr/0036-history-keeps-contents-as-blobs-named-by-digest.md).

## Check and export

The desktop **Export** dialog shows the MP4's dimensions, frame rate, duration and estimated size. The actual size
also depends on the picture and how much it moves. The Studio remembers these choices for the next export, without
editing the film or changing what the agent or `oms render` does by default.

- **Resolution:** keep the original dimensions, set the shorter edge to 720, 1080, 1440 or 2160 pixels, or enter a
  custom width. The other edge follows the aspect ratio, rounded to the nearest even pixel count. For example, 1080
  gives a vertical 9:16 film 1080 × 1920 pixels and a square film 1080 × 1080. Both edges must be even and between
  16 and 8192 pixels, with an area no larger than 8192 × 4320 pixels.
- **Frame rate:** keep the original rate or choose 24, 25, 30, 50 or 60 fps. This does not speed up or slow down the film.
- **Quality and encoding:** choose standard, high or ultra quality. Start with high quality and H.264 for broad
  playback support. H.265 can save space but requires a compatible player.
- **Sound:** keep the mix, choose a loudness preset for the destination or save a silent MP4. This is independent of
  muting the preview.
- **Subtitles:** for timed lines, save a selectable track in the MP4 and a separate `.srt` file, either one alone or
  neither. If the film already draws captions, only the separate file is optional. No export setting removes text
  drawn in the picture.

Checks use an immutable numbered JavaScript bundle: the first frame, each scene's midpoint and the last frame are
sampled. Runtime errors and missing image decoding are reported; out-of-frame declared scene layers are warnings
because overflow can be intentional. Even whole-pixel dimensions are required for MP4 output. Once the rest
are drawn, up to three scenes' midpoints (the first, middle and last scene) are drawn again, latest first, and a scene
whose picture then differs is a warning: its frame does not come from its time alone (a random number, a clock, a CSS
animation, a canvas never cleared), so an export, which draws frames out of order on several stages, would flicker.
The two draws are compared as the mean colour of 16-pixel squares, a square allowed to move 48 of 255, since Chrome
rasterises text's edges a little differently by what it drew before (up to 21 on the bundled examples). These checks do
not prove text legibility, pixel visibility, every-frame correctness, or complete media support. Findings can be
located and attached to a repair request, including build failures with no playable preview.

A compile failure leaves the last compiled preview mounted and visibly labels it as such. It cannot be exported or
marked as the current film. Runtime errors are shown on the preview. Export reviews the fixed bundle, blocks errors,
then asks for a destination. If the build changes before the save dialog returns, the export is refused so the creator
can review the new version. Cancellation and failed exports leave an existing destination untouched.

All disk and network operations stay in the main process. The preview scheme refuses project state, Git metadata,
dependencies and symlinks escaping the permitted root. New modal dialogs use native focus containment and Escape;
film shortcuts do not run while a dialog is open. Colour meanings stay paper/ink, vermilion for the final save action, cobalt for
picture annotations, in both system themes.

## Drawing frames

OpenMotionStudio draws a film's stills and its export in headless Chrome, the chrome-headless-shell build `oms` pins, which the installer carries ([ADR 0021](../adr/0021-the-studio-draws-stills-and-exports-in-the-headless-chrome-oms-uses.md)); an export draws with several at once, as `oms render` does, and the two give the same frames on the same path. A film's WebGL is drawn on the machine's GPU where that Chrome can draw it there, else in SwiftShader on the CPU; `OMS_RENDER_GPU=0` asks for the CPU and `=1` for the GPU, and the export's notice and `oms render` say which drew it ([ADR 0022](../adr/0022-a-film-is-drawn-on-the-gpu-where-it-can-be.md)). The Studio's own preview is Electron's: to ask it for GPU rasterization, launch a new Studio process with `OMS_RENDER_GPU=1`, which selects ANGLE with D3D11 on Windows, Metal on macOS, or EGL on Linux.

The local `graphics.status` log records the preview's compositing, rasterization, and WebGL status. Where no GPU can draw WebGL (a three.js film), the preview and the stills' Chrome turn on SwiftShader, Chromium's software renderer, which Chromium no longer falls back to by itself (`allowSoftwareWebGL` in `film/stage.ts`, and `film/chrome.ts`). MP4 export uses FFmpeg's `libx264` by default or `libx265` for H.265.

# 42. A Blender render is a Studio job, driven frame by frame

> **Status:** Accepted · **Date:** 2026-12-08

How an agent renders an animation in the person's Blender as a job it can watch, cancel and trust, without polling a
shell and without the Studio starting Blender.

## Context

In the Liquid Chrome session the agent rendered 384 frames by sending one long script and then polling with
`Start-Sleep` in a shell. Nobody could see its progress, and closing Blender was the only way to stop it. Its
intermediates landed in the project and in History, and the turn could not tell a finished render from a dead one.

What MCP for Blender 2.5.0 (`mcp-for-blender`, the pinned plugin) offers, read from its source:

- `execute_blender_code` sends `{"type": "execute_code", "params": {"code": …}}` to the add-on's socket (localhost:9876
  by default). The add-on queues the code and runs it with `exec` on Blender's main thread, from a `bpy.app.timers`
  drain timer. It answers with what the code printed, or with a JSON error carrying the traceback. The server
  answers `Code executed successfully: <stdout>` or `Error executing code: <type>: <message>\n\n<traceback>`.
- The server waits at most 180 s for one answer (`RESPONSE_TIMEOUT`); past that it answers its `TIMEOUT_MESSAGE` and
  drops the connection, while Blender carries on. While code runs, Blender's interface is frozen and every other
  command queues behind it. A whole-animation `bpy.ops.render.render(animation=True)` in one call blocks Blender for
  the full render, outlives the server's wait, and cannot be cancelled.
- Safe mode is opt-in (`BLENDER_MCP_SAFE_MODE`, off by default, not set by the Studio). It rejects `open`, `os`,
  timers and handlers, but allows render operators and assigning `filepath`.
- The add-on has no progress, job or cancel command, and the server sends no progress for `execute_code`.

## Decision

**Three Studio tools, offered beside the relayed Blender tools while the turn has MCP for Blender's
`execute_blender_code` on** (not turned off by the person):

```text
render_start  { name, frames?: [first, last], deadline_minutes? } → job id, frames, where the MP4 will go
render_status { job } → state, frames done of total, the last of its log; once done the project file it wrote and
                        how to use it, or why it failed
render_cancel { job } → stops it; answers once Blender has answered the frame in flight and the encoder has ended
```

There is no separate `render_result`: the finished state of `render_status` carries the artifact, so the agent learns
one shape. `render_status` waits for the job to end, for up to 60 s. For an agent with an MCP time limit (its plugin's
`mcpTimeout`, as Kimi Code's) it waits for that limit less `HANDOVER_MS`. It then answers with the frames so far. That
replaces shell polling, and for renders the relayed-call `wait` job. The tools live in `tools.ts`; an outside agent
gets them on the Studio's own MCP path beside `save_media`.

**The Studio drives the render frame by frame through the person's MCP server** (`main/blender-render.ts`). The job
loop runs in the main process, and calls `execute_blender_code` through `McpServers.call` with
`main/blender-render.py`, a script the Studio ships. Its arguments are embedded as a JSON string literal, so the
agent's values reach Python as data.

- A **probe** reads the open file, the scene, its frame range, fps, resolution and engine. It changes nothing.
- Each **frame** step checks that the job's `.blend` path and scene are still the ones open. It sets the frame and
  `render.filepath` to `<project>/.oms/jobs/<id>/frames/<n>.png` (PNG, RGB, no extension added), then calls
  `bpy.ops.render.render(write_still=True)`. A `finally` puts back the scene's path, format, colour mode and frame.
  The step prints one line, `OMS_RENDER` with a JSON value.

How the job behaves:

- **Progress is real frames.** A frame counts once Blender has answered for it and the Studio has read the PNG on
  disk, from its signature to a final `IEND`. The panel's row shows `Waiting for MCP for Blender: render · 120 of 384
  frames`, and Home's task shows `Rendering 120 of 384 frames in Blender`. Both come from the `progress` event with
  `unit: 'frames'`. The log keeps the last 200 lines, and `log.txt` is capped at 64 KB.
- **Blender stays usable between frames.** Each call returns, so the add-on's other commands and the person's interface
  run between frames, and no single wait approaches 180 s unless one frame takes that long.
- **A frame past the limit fails the job.** That is a frame for which the server answers its timeout, or which goes
  15 s past the limit with no answer. The job fails with an error that names the frame and the 180 s limit and says to
  lower the samples or resolution. The frame is never counted.
- **Cancel** stops issuing frames. The frame in flight cannot be interrupted through the socket, so cancel waits for
  its answer (bounded by the server's limit), then kills the encoder if it runs and waits for it to exit. No partial
  artifact is published.
- **Before any frame**, the Studio checks that it can write `.oms/jobs/` and `media/` by making and removing a file in
  each. An approval card never leads to an immediate failure for a folder the Studio cannot write.
- **Approval.** The code is the Studio's, so the person is asked once per job, on a card naming the scene, the frames,
  the resolution, the engine and the output file. That follows their choice for `execute_blender_code`: `allow` runs
  the job, `ask` puts the card (whose "for this session" covers later renders), and `off` hides the tools. The
  per-frame calls do not ask again.
- **The Studio's bundled ffmpeg encodes** the verified frames into `.oms/jobs/<id>/out.mp4` (H.264, yuv420p, even
  dimensions, the scene's fps). Only once it has succeeded is the file linked into the project as `media/<name>.mp4`,
  or `<name>-2.mp4` and on, **never over an existing file**. Blender's own FFmpeg output is not used, so a partial MP4
  is never Blender's.
- **A deadline** (60 minutes by default, at most 360) fails the job with what was done.

**A job belongs to one project.** The registry is per project folder, and an id is eight random hex digits. A call
from another project does not find it, and an id is never read as a path. One job runs per project at a time; a second
`render_start` is refused with the running job's id.

**A job holds Blender through the Studio's binding** (`main/blender.ts`, [Scene ownership and
safety](../tech/blender-and-live-3d.md#scene-ownership-and-safety)), as any of the project's calls does:

- **Taking the hold.** `render_start` takes Blender's hold for its project (`BlenderBinding.hold`). When another
  project holds Blender, the job is refused, naming that project, before any card of the job's or any call to Blender;
  during a turn the binding's own card offers to release Blender to this project.
- **Nothing is written to Blender before the person approves**, as for the agent's own calls. The steps run in this
  order:
  1. The hold is taken.
  2. Read-only looks fill the card: the binding's probe of what is open, and the job's probe of the scene it would
     render. That scene already belongs to the project: its own scene, or the person's open one they let it change
     in this run. A project with no scene in Blender yet is refused, since a new scene would be empty.
  3. The render's card.
  4. The binding's settle, with its card for unsaved work the project did not make. It makes the project's scene the
     active one.
  5. The probe again, on the settled scene. If the file, the scene, its frames, size, fps or engine differ from what
     the card said, the job renders nothing.

  A denial at 3 or 4 leaves Blender as it was. Every frame step carries the settled file and scene, and
  `blender-render.py` checks that they are still the ones open. A binding that cannot ask Blender what is open starts
  no job.
- **While the job runs**, its hold counts as a call under way, so no other project takes Blender between frames. When
  the job ends, that count goes; the hold stays with the project and is let go when the project closes, as after any
  call.

**A job lives no longer than the turn that started it.** Stop and the end of the turn cancel it; closing the project
and Quit interrupt it, all before the turn's files are recorded and before the MCP servers close (ADR 0014). Each of
these waits for the job to settle. A job that outlives its turn was rejected for this slice: no agent would be there
to take its result, no panel row would show its progress, and both would need new UI and a new owner for its card. A
resumable job, one started again within the same app run from its complete, verified frames, would keep the frames of
a stopped job until Quit. This rule leaves room for that as a later slice. Nothing resumes after Quit.

**`.oms/jobs/<id>/` holds `job.json`** (kind, frames, scene, state, frames done, timings, the artifact or the error)
and `log.txt`, and while the job runs `frames/` and `out.mp4`. When a job ends in any state, its frames and partial MP4
are deleted and the record stays. The twenty newest records are kept. A record found still rendering or encoding when
a project is next used (the Studio ended under it) is marked `interrupted` and its output removed. Interrupted records
the agent has not been told of are said once at the start of the next message, and the agent offers a fresh render.
Old output is never treated as current.

Model export (GLB) and a still render will follow the same conventions: their artifacts go to `parts/` and
`previews/`. They are not built in this slice.

## Consequences

- One socket round trip per frame (tens of milliseconds) beside frames of seconds: negligible.
- The Studio depends on the `execute_code` semantics and the timeout wording of the pinned add-on. A later version
  that changes them fails the probe or reads a timeout as an error. The pinned version moves deliberately, with the
  fixture in `main/__tests__/fixtures/mcp-for-blender.ts`.
- An agent can still render through raw `execute_blender_code`. The film skill says to use the job tools, and the
  card for raw code remains.
- No resume after Quit, by ADR 0014. Continuing a native job would need a new ADR.

## Considered

- **`INVOKE_DEFAULT` render with handlers writing a status file.** It needs a window context from a timer, and it
  leaves `render_post` and `render_cancel` handlers registered in the person's Blender. Safe mode refuses it, and
  Blender's render cancel is a key press in the render window, so there is no reliable cancel. Rejected.
- **One long call with Blender's own animation render.** It freezes Blender for the whole render, outlives the 180 s
  wait, and cannot be cancelled. Rejected.
- **Starting Blender headless (`blender -b`).** The Studio starts no program but those CLAUDE.md lists. Rejected.
- **Reusing `wait` jobs for renders.** A relayed-call job has a result but no frames, log or cancel. Kept for other
  long calls.

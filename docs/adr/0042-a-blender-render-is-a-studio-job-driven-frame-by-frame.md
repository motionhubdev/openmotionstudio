# 42. A Blender render is a Studio job, driven frame by frame

> **Status:** Draft · **Date:** 2026-12-08

How an agent renders an animation in the person's Blender as a job it can watch, cancel and trust, without polling a
shell and without the Studio starting Blender.

## Context

In the Liquid Chrome session the agent rendered 384 frames by sending one long script and then polling with
`Start-Sleep` in a shell: no progress the person could see, no way to stop Blender but closing it, intermediates in the
project and in History, and a turn that could not tell a finished render from a dead one.

What MCP for Blender 2.5.0 (`mcp-for-blender`, the pinned plugin) offers, read from its source:

- `execute_blender_code` sends `{"type": "execute_code", "params": {"code": …}}` to the add-on's socket (localhost:9876
  by default). The add-on queues it and runs it with `exec` on Blender's main thread from a `bpy.app.timers` drain
  timer; it answers with what the code printed, or a JSON error with its traceback. The server answers
  `Code executed successfully: <stdout>` or `Error executing code: <type>: <message>\n\n<traceback>`.
- The server waits at most 180 s for one answer (`RESPONSE_TIMEOUT`). While code runs, Blender's interface is frozen and
  every other command queues behind it. A whole-animation `bpy.ops.render.render(animation=True)` in one call blocks
  Blender for the full render and outlives the server's wait.
- Opt-in safe mode (`BLENDER_MCP_SAFE_MODE`, off by default, not set by the Studio) rejects `open`, `os`, timers and
  handlers but allows render operators and assigning `filepath`.
- There is no progress, job or cancel command in the add-on.

## Decision

**Three Studio tools, offered beside the relayed Blender tools when MCP for Blender is on and its
`execute_blender_code` is not turned off:**

```text
render_start  { frames?: [first, last], name, deadline_minutes? } → job id, total frames, where the MP4 will go
render_status { job }  → state, frames done of total, last lines of the log; waits for a change, up to its limit,
                         and when the job is done gives the project file it wrote, or why it failed
render_cancel { job }  → stops it; answers once Blender and the encoder have both settled
```

`render_result` folds into `render_status`: the finished state carries the artifact, so the agent learns one shape.
`render_status` blocks for up to 60 s, or `limit − HANDOVER_MS` for an agent with an MCP time limit (Kimi), and
returns early on completion, failure or cancel; that replaces both shell polling and, for renders, the `wait` job.

**The Studio drives the render frame by frame through the person's MCP server.** The job loop runs in the main
process. For each frame it calls `execute_blender_code` through `McpServers.call` with a short Python the Studio ships
(`render_frame.py`, filled with JSON-encoded arguments): it checks that the bound `.blend` path and scene name are still
the job's, sets the frame, sets `render.filepath` to `<project>/.oms/jobs/<id>/frames/<n>.png`, PNG output, and calls
`bpy.ops.render.render(write_still=True)`, then prints one JSON line (frame, seconds). A first call (`render_probe.py`)
reads the scene, frame range, fps, resolution and engine; nothing in the person's scene is left changed but what the
render operator itself changes (the original `filepath`, format and current frame are restored in a `finally`).

- **Progress is real frames.** A frame counts only after Blender answered and the Studio read the PNG on disk (its
  signature and `IEND`). The panel shows `Blender render · 120 / 384` through the existing `progress` event, and the
  log keeps the last 200 lines of per-frame answers.
- **Blender stays usable between frames**: each call returns, so the add-on's other commands and the person's interface
  run between them, and no single wait approaches 180 s unless one frame takes that long. A frame that does is reported
  as the server's timeout, the job fails with that, and the skill says to lower samples or resolution.
- **Cancel** stops issuing frames; the frame in flight cannot be interrupted through the socket, so cancel waits for
  its answer (bounded by the 180 s wait), then kills the encoder if it is running and waits for its exit. No partial
  artifact is published.
- **Approval.** The code is the Studio's, so the person is asked once per job, on a card naming the scene, the frames,
  the engine and the output file, under the person's choice for `execute_blender_code`: `allow` runs it, `ask` puts the
  card (with "for this session"), `off` hides the tools. The per-frame calls do not ask again.
- **The Studio's bundled ffmpeg encodes** the verified frames into `.oms/jobs/<id>/out.mp4` (H.264, yuv420p, the
  scene's fps), and only on success is it moved into the project as `media/<name>.mp4`, never over an existing file
  (as MCP media is kept today). Blender's own FFmpeg output is not used, so a partial MP4 is never Blender's.
- **A deadline** (default 60 minutes, at most 6 hours) fails the job with what was done; the frames stay until it ends.

**A job belongs to one project and its session.** Its id is random; the registry is keyed by project directory, and a
tool call from another project's session does not find it. One job runs per project at a time; a second
`render_start` is refused with the running one's id. Two projects rendering in one Blender queue behind each other in
the add-on; scene ownership (ADR 0041) decides whether the second may start.

**Stop, the end of the turn and Quit cancel it.** A job lives no longer than the turn that started it: Stop, a turn
that ends with the job running, and the workspace's disposal on Quit (before MCP servers close, ADR 0014) cancel it and
wait for it to settle. Nothing resumes after Quit.

**`.oms/jobs/<id>/` holds `job.json`** (kind, frames, scene, state, frames done, timings, the artifact or the error),
`log.txt` (bounded to 64 KB) and, while it runs, `frames/` and `out.mp4`. When a job ends in any state its frames and
partial MP4 are deleted, and the record stays. Only the twenty newest records are kept. On opening a project, a record
still marked `running` is rewritten to `interrupted` with its frames done; the next turn's context says so, and the
agent offers a fresh render. Old output is never treated as current.

Model export (GLB) and a still render are the same job with one call instead of a loop, added when the loop is built if
they fall out of it; their artifacts go to `parts/` and `previews/`.

## Consequences

- One socket round trip per frame (tens of milliseconds) beside frames of seconds: negligible.
- The Studio depends on `execute_code` semantics of the pinned add-on; a future version that changes them is caught by
  the probe failing, and the pinned version moves deliberately.
- An agent may still render through raw `execute_blender_code`; the skill says to use the job tools, and the card for
  raw code remains.
- No resume after Quit, by ADR 0014; continuing a native job would need a new ADR.

## Considered

- **`INVOKE_DEFAULT` render with handlers writing a status file.** Needs a window context from a timer, leaves
  `render_post`/`render_cancel` handlers registered in the person's Blender, is refused in safe mode, and Blender's
  render cancel is a key press in the render window: no reliable cancel. Rejected.
- **One long call with Blender's own animation render.** Freezes Blender for the whole render, outlives the 180 s wait,
  and cannot be cancelled. Rejected.
- **Starting Blender headless (`blender -b`).** The Studio starts no program but those CLAUDE.md lists. Rejected.
- **Reusing `wait` jobs for renders.** A relayed-call job has a result but no frames, log or cancel. Kept for other
  long calls.

# Blender and live 3D

> **Status:** Plan · **Updated:** 2026-12-08

How a project uses Blender for offline clips and portable live 3D without custom socket clients, disguised model files or unverified completion.

## Conclusion

Support two first-class paths around the Studio's one film engine:

```text
Blender scene → rendered MP4 → <Video>
Blender scene → exported GLB → three.js driven by useTime()
```

Blender remains an external modeling and rendering tool; it is not another film engine. The existing MCP for Blender plugin, loopback gateway, three.js pinning and system file opening are the foundations. The work is to connect them reliably, not to build a second 3D editor.

The immediate correctness work is History scalability and truthful turn finalization. The next vertical slices reconnect an ACP agent when Blender is enabled, import GLB without a renamed extension, wait for real model readiness and verify the final modified build; observable render jobs are built. How every agent runs, plans and recovers is [the agent harness](agent-harness.md), which also orders this work.

## What the real production session proved

The Liquid Chrome project produced a 23.04-second film, a 384-frame Blender clip and a live three.js version. It is evidence that the route can make a real work, not yet evidence that the route is repeatable.

| Observed result | What it proves | Product gap |
| --- | --- | --- |
| OMS connected to Blender and listed its MCP tools, but the running Kimi ACP session did not receive them | The plugin and gateway can connect | ACP receives the MCP list at session opening; mid-session enablement did not reach the current agent |
| The agent wrote `blender/rpc.py` and sent `execute_code` directly to port 9876 | A capable agent can recover by building its own client | The official permission, media and progress path was bypassed after a general Shell approval |
| Thirteen style-test scripts and repeated image inspection produced a deliberate visual iteration | The model can perform useful render/critique cycles | Version detection, scene setup and export compatibility were rediscovered in the project rather than provided by a reusable workflow |
| The 384 PNG frames occupied 818.4 MiB; the turn ended with `Invalid string length`, no checkpoint and a failed status despite the completed film | The rendering itself finished | External-turn History converts many small files to base64 and serializes one aggregate JSON value; a recovery failure can misreport the whole turn |
| GLB would not build until imported as `liquid-chrome.glb.png` | three.js can render the exported geometry | The film bundler has no GLB loader, type or MIME path |
| The live version added reflections, bloom, beat waves and camera punches | A time-driven WebGL scene is viable | The asynchronous GLB load has no readiness contract, so a procedural fallback can hide a missing or late model |
| The last live turn ran `check`, then edited twice more before saying final check had passed | Several final keyframes were inspected | The last modification was not rechecked, no loop boundary pixel comparison ran, and no final OMS MP4 export was recorded |

The 191 frame files individually below History's 2 MiB threshold alone account for 517,771,012 base64 characters before existing history, other changed previews and JSON syntax are counted. This closely matches the observed V8 string-length failure. The implementation must still add a focused regression to prove that path; the evidence is strong enough to prioritize it now.

## Non-goals

- No Blender scene editor, keyframe editor or general property inspector in the Studio.
- No direct loading of `.blend` in a browser and no second film engine.
- No arbitrary local socket client as the recommended integration.
- No silent substitution of procedural geometry for a required Blender model in a still or export.
- No unbounded frame, image or binary accumulation in History.
- No reset of a person's existing Blender scene without an explicit, informed approval.
- No new public motion or runtime format in this repository alone; a motionhub API change lands there first.

## Artifact model and folders

Use a small convention before considering a manifest:

```text
project/
  blender/
    scene.blend                 editable source
    scripts/
      build.py                  repeatable scene construction
      animate.py                animation construction
      export_glb.py             model export
  parts/
    scene.glb                   three.js runtime artifact
  media/
    scene.mp4                   final offline clip for <Video>
  previews/
    style.png                   a review image worth keeping
  .oms/
    jobs/<id>/                  managed render intermediates and bounded logs
```

Semantics matter more than the folder names:

- `.blend` is editable source and is never bundled into the film.
- `.glb` is a generated runtime artifact; its source, export time and freshness can be shown.
- `.mp4` is a generated clip that follows the existing media and `<Video>` rules.
- Frame sequences produced by an OMS job live in `.oms/jobs/`, already outside source History and film exports. Only the requested final artifact enters the project.
- A person-created `previews/` folder is not blindly declared disposable. Generated-cache exclusion applies to managed job output, not an arbitrary directory name.

Do not introduce a scene manifest until the first real workflow needs relationships that the artifact metadata cannot hold.

## Enable Blender in a running agent session

The recommended server already exists in `plugins/mcp/blender/oms.json`: a pinned `uvx` package, setup guide, telemetry disabled and `execute_blender_code` asking by default. The missing link is session refresh.

### Reconnect, preserving the conversation

When the enabled server set changes:

- Claude Code already restarts on relevant session settings; keep that behavior.
- Codex and ACP applied the set from the next session. Before the next turn, compare the relayed server set with the one used to open the current session (under way: `claude/m0-acp-mcp-reopen`).
- If it changed, restart the ACP process and call `session/resume` or `session/load` with the same session id and the new server list. Preserve the OMS panel and the working context described in Project continuity.
- If the same native session cannot be reopened, say so and use the agent harness's handoff rather than silently starting with no history.
- Tell the agent which Blender tools are now available. Do not ask a person to restart an unspecified “MCP client” when the Studio is the client.

Kimi Code's 60-second MCP limit continues to use the existing job plus `wait` path for a relayed call; a render is a Studio job whose `render_status` waits within that limit (Observable Blender jobs). A long Blender operation must not fall back to a general Shell command merely because it takes minutes.

### Scene ownership and safety

Blender is a stateful GUI, and the gateway's client is shared by projects by default. Before a project changes a scene:

- Name the Blender scene/file the project is bound to and whether another project is using it.
- Prefer a new project scene to `read_homefile` or factory reset.
- Detect unsaved changes where the add-on exposes them and ask before replacing the scene.
- Keep `execute_blender_code` approval at the MCP gateway. A general Shell approval is not presented as equivalent to informed approval for arbitrary Blender Python.
- Add project isolation or an explicit ownership lock before advertising two projects editing one Blender instance concurrently. The `perProject` idea in the MCP design is not implemented merely because it is documented as a future option.

## First-class GLB assets

### Build and serving

Add `.glb` to the film's file-loader assets with a TypeScript declaration and `model/gltf-binary` serving (under way: `claude/m0-glb-asset`). Test the Studio, `oms still`, `oms render`, the web player, project duplication and `.oms` packaging. The file is copied by content as other imported assets are; no `.glb.png` alias.

Add `.gltf` only with its external `.bin`, texture and relative-path dependencies. A lone `.gltf` file loader that loses those dependencies is not a completed path. HDR, EXR and compressed texture formats are separate decisions, not silently included in this slice.

### Readiness and failure

A still, check, review and export need to know when asynchronous assets required by the requested frame are ready. Add a small readiness bridge to the preview protocol: a film registers a promise with a label, and the stage waits for it before photographing. Errors include the asset path.

If the public runtime exposes this registration to motion authors, propose that API in `motionhubdev/motionhub` first. The Studio must not grow a private, incompatible film API.

A loading fallback is acceptable for interactive preview only when clearly marked as a fallback. A final still or export waits for the actual GLB or fails with its load error; it never presents fallback geometry as proof that the Blender model loaded.

## Observable Blender jobs

Built ([ADR 0042](../adr/0042-a-blender-render-is-a-studio-job-driven-frame-by-frame.md), `main/blender-render.ts`).
While the turn has MCP for Blender's `execute_blender_code` on, the agent gets three Studio tools in place of a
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
  resolution, and the frame is never counted.
- **The Studio's ffmpeg encodes** the frames. Only a finished MP4 enters `media/`, under a name no file has.
- **Before the card**, the Studio checks that `.oms/jobs/` and `media/` can be written.
- **The card** is one per job, under the person's choice for the code tool.
- **Scope and lifetime.** One job runs per project and its id is scoped to the project. Stop and the turn's end cancel
  it, and closing the project and Quit interrupt it; each waits for the job to settle. Nothing resumes after Quit.
- **The record** (`job.json` and a bounded `log.txt`) stays, the twenty newest kept; frames and a partial MP4 are
  deleted when a job ends. A record left running by a Studio that ended under it is marked interrupted and said once
  to the agent, which offers a fresh render.

Tested against a fake of the add-on's answers written from its 2.5.0 source
(`main/__tests__/fixtures/mcp-for-blender.ts`). A run against a real Blender should check:

- that `write_still` writes the absolute path for EEVEE and Cycles;
- that the scene's settings are restored;
- one frame's time against 180 s;
- that Blender answers between frames.

### Next slices

- **Resume within the same app run.** `render_start` continues a job stopped in this run from its complete, verified
  frames, which a stopped job keeps until Quit. Nothing resumes after Quit (ADR 0014).
- **Model export and a still render** as jobs, with their artifacts in `parts/` and `previews/`, on the same record and
  tools.
- **A "Render again" action** on an interrupted record in the panel, with the artifact UI.
- **The project's scene binding** from scene ownership (ADR 0041) in place of the file and scene the job records.

## History must survive binary production

External-turn History stored every eligible file's bytes as base64 and serialised all entries as one JSON string; a
per-file 2 MiB limit did not bound the aggregate, and the render's intermediate files crossed it at turn completion.

- **Storage** (ADR 0036, under way: `claude/history-blobs`): content-addressed blobs under `.oms/history/`, entries
  holding paths and digests, an entry visible only after it is written and read back. ADR 0007's recovery contract
  holds: every restore preflights paths and bytes, refuses external edits, discontinuous history and symbolic links,
  records an inverse entry, and History is never silently pruned. A budget, if one is needed, refuses by path and size.
  An old `.oms/history.json` is left in place and not read (CLAUDE.md's stage rule).
- **Failure isolation** (under way: `claude/m0-finalise`): a failure in `history.record` never rewrites a finished run
  into a failed one. The turn reports what was written and that Undo is unavailable; the error is logged with phase,
  file count, bytes and stack.
- Managed job intermediates are not source changes. Large source models and final media still need a recovery policy
  rather than silent omission.

## Final verification is a separate gate

Keep `check` fast: build, draw the structural sample and report sound/layout facts. Expose the existing export review as a stronger agent-facing verification path instead of letting the skill imply that fast `check` already proves deterministic redraws.

A final `verify_film` (or a clearly named equivalent):

- runs after the last source or asset change and records a **content revision**, not `build.version`. The revision is a digest of all imported sources, binary assets and render-affecting configuration; watcher and CLI counters are process-local and cannot identify a verified film after reopening;
- hashes again when verification finishes. An edit during verification, or a different digest on the next open, leaves the candidate result stale rather than verified;
- includes runtime errors, WebGL/shader errors and required asset readiness;
- uses the existing repeated/out-of-order frame comparison from export review;
- marks verification stale when a later source edit or export changes that content revision;
- for a declared loop, renders both mathematical boundary frames and compares their pixels within a stated tolerance, rather than inspecting only a late frame;
- for a live 3D route, completes a real MP4 export smoke test before the route is called export-verified.

The final agent response distinguishes work completed, checks passed and export performed. An all-done plan is not a substitute for this gate. Tests include verification followed by reopening and a source edit made while verification is running.

## File and 3D UI

The Code view already lists non-text files and opens them through `openProjectFile → shell.openPath`. Reuse that main-process path; do not add another program launcher.

### First slice

- Recognize Blender source, Python scene scripts, GLB models and rendered clips with appropriate labels and icons.
- Offer **Open in Blender** for `.blend`, using the existing system-associated open and surfacing an association failure.
- Keep **Open in your editor** for scripts and add the existing reveal/show-in-folder action where available.
- Fold managed or explicitly generated intermediates by default, with a way to show every project file. Never hide a person's only copy through a blanket extension rule.
- Let a model or clip be attached as a structured reference for the next agent message.

### Next slices

- An internal GLB preview with its load error and readiness, rather than relying on an arbitrary system association.
- Source/export freshness: a newer `.blend` marks the GLB as outdated and offers re-export through the connected workflow.
- Blender MCP connection, bound scene and unsaved-work state beside the artifact.
- Render still, export GLB and render animation actions using the same jobs the agent uses.
- A video/live comparison at the same film time, reusing the existing reference/comparison UI conventions rather than adding a separate player architecture.

## Reusable agent workflow

The film skill should describe the two supported paths and when to choose them, with measured render capabilities rather than assumptions such as “no GPU” from a CPU name. The Studio already detects the WebGL draw path; make relevant capability facts available to the agent.

A reusable Blender example should provide:

- project-relative paths supplied by the caller, never a hard-coded user folder;
- idempotent scene construction and explicit scene ownership;
- Blender version/engine enumeration and assertions that required animation channels were actually found and changed;
- deterministic seeds and one shared beat-grid configuration for BPM, bars, burst and snap;
- a style-frame confirmation before a long render;
- model export and final verification through the common tools;
- complete three.js resource disposal and an actual asset-loaded signal.

This replaces a growing `style_test1…N.py` collection as the recommended starting point, without preventing an agent from writing a project-specific script.

## Vertical slices and priorities

1. **P0 — Recovery correctness** (under way). Fix aggregate History failure, isolate finalization errors and preserve the actual turn outcome. Add aggregate, large-binary and restore/inverse-restore regressions.
2. **P0 — Scene safety before the first write.** Establish a project binding or single-project ownership lock, detect an unrelated dirty scene and ask before replacing it. Test an existing unsaved scene and two projects connecting at once; neither may overwrite the other's work. Only then enable production modeling.
3. **P1 — Live MCP enablement.** Enable Blender after a Kimi ACP session has started and use the official tool on the next message, with no custom socket client and no lost OMS conversation.
4. **P1 — Real GLB.** Build, serve and load a `.glb` directly; wait for its readiness in still/check/export and fail rather than silently substituting geometry.
5. **P1 — Long jobs** (built, ADR 0042). Render a short animation with real frame progress, managed intermediates and a final MP4. Stop, explicit Quit, project-scoped job ids and the fresh start after Quit are tested against a fake of the add-on; Kimi's limit bounds `render_status`'s wait rather than shell polling.
6. **P1 — Final verification.** Run the stronger review after the last edit, compare loop boundaries and complete an MP4 export smoke test. Record the content revision that passed; reopening and editing during verification cannot manufacture a pass.
7. **P2 — Artifact UI and reusable workflow.** Add the type-aware open/reference actions, then GLB preview/freshness and the parameterized Blender example.

Every slice runs the repository gate. The slices involving film playback also exercise the desktop preview and `oms` path; a build-only test is not evidence of a rendered 3D frame.

## Acceptance regression: the same work, without the improvised glue

Repeat a small Liquid Chrome-style project as the end-to-end fixture:

1. Start with an unrelated unsaved Blender scene and a second OMS project. Prove that ownership and dirty-scene checks prevent either project from overwriting the other's work.
2. Open the intended project with Kimi Code, bind a new scene, then enable MCP for Blender without clearing the conversation.
3. Build and confirm a style frame through the official MCP tools.
4. Render a bounded animation with visible frame progress; Stop cancels Blender/encoder cleanly, Explicit Quit leaves no running job, and reopening requires an explicit fresh render.
5. Finish the turn with a valid checkpoint even when its intermediate output is larger than the old string limit; that checkpoint restores and its inverse restores again.
6. Export and import a real `.glb`; a still and an export use that model, never the fallback.
7. Make a final live-3D edit and prove that verification runs after it, including loop boundaries. Reopen the project and edit during verification; neither can reuse a stale numeric build id as a pass.
8. Export an MP4, reopen the project and recover the agent conversation and current plan.
9. Confirm that no custom `rpc.py`, disguised `.glb.png`, stale final check or false successful/failed turn was needed.

That regression, rather than another visually successful demo, is the maturity bar.

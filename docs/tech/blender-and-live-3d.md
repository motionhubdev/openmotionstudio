# Blender and live 3D

> **Status:** Plan · **Updated:** 2026-12-05

How a project uses Blender for offline clips and portable live 3D without custom socket clients, disguised model files or unverified completion.

## Conclusion

Support two first-class paths around the Studio's one film engine:

```text
Blender scene → rendered MP4 → <Video>
Blender scene → exported GLB → three.js driven by useTime()
```

Blender remains an external modeling and rendering tool; it is not another film engine. The existing MCP for Blender plugin, loopback gateway, three.js pinning and system file opening are the foundations. The work is to connect them reliably, not to build a second 3D editor.

The immediate correctness work is History scalability and truthful turn finalization. The next vertical slices reconnect an ACP agent when Blender is enabled, import GLB without a renamed extension, wait for real model readiness, run observable render jobs and verify the final modified build. Project-level planning and session recovery are in [Project continuity](project-continuity.md).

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
- No unbounded frame, image or binary accumulation in `history.json`.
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
  .motion-studio/
    jobs/<id>/                  managed render intermediates and bounded logs
```

Semantics matter more than the folder names:

- `.blend` is editable source and is never bundled into the film.
- `.glb` is a generated runtime artifact; its source, export time and freshness can be shown.
- `.mp4` is a generated clip that follows the existing media and `<Video>` rules.
- Frame sequences produced by an OMS job live in `.motion-studio/jobs/`, already outside source History and film exports. Only the requested final artifact enters the project.
- A person-created `previews/` folder is not blindly declared disposable. Generated-cache exclusion applies to managed job output, not an arbitrary directory name.

Do not introduce a scene manifest until the first real workflow needs relationships that the artifact metadata cannot hold.

## Enable Blender in a running agent session

The recommended server already exists in `plugins/mcp/blender/oms.json`: a pinned `uvx` package, setup guide, telemetry disabled and `execute_blender_code` asking by default. The missing link is session refresh.

### Reconnect, preserving the conversation

When the enabled server set changes:

- Claude Code already restarts on relevant session settings; keep that behavior.
- Codex and ACP currently apply the set from the next session. Before the next turn, compare the relayed server set with the one used to open the current session.
- If it changed, restart the ACP process and call `session/resume` or `session/load` with the same session id and the new server list. Preserve the OMS panel and the working context described in Project continuity.
- If the same native session cannot be reopened, say so and use the continuity handoff rather than silently starting with no history.
- Tell the agent which Blender tools are now available. Do not ask a person to restart an unspecified “MCP client” when the Studio is the client.

Kimi Code's 60-second MCP limit continues to use the existing job plus `wait` path. A long Blender operation must not fall back to a general Shell command merely because it takes minutes.

### Scene ownership and safety

Blender is a stateful GUI, and the gateway's client is shared by projects by default. Before a project changes a scene:

- Name the Blender scene/file the project is bound to and whether another project is using it.
- Prefer a new project scene to `read_homefile` or factory reset.
- Detect unsaved changes where the add-on exposes them and ask before replacing the scene.
- Keep `execute_blender_code` approval at the MCP gateway. A general Shell approval is not presented as equivalent to informed approval for arbitrary Blender Python.
- Add project isolation or an explicit ownership lock before advertising two projects editing one Blender instance concurrently. The `perProject` idea in the MCP design is not implemented merely because it is documented as a future option.

## First-class GLB assets

### Build and serving

Add `.glb` to the film's file-loader assets with a TypeScript declaration and `model/gltf-binary` serving. Test the Studio, `oms still`, `oms render`, the web player, project duplication and `.oms` packaging. The file is copied by content as other imported assets are; no `.glb.png` alias.

Add `.gltf` only with its external `.bin`, texture and relative-path dependencies. A lone `.gltf` file loader that loses those dependencies is not a completed path. HDR, EXR and compressed texture formats are separate decisions, not silently included in this slice.

### Readiness and failure

A still, check, review and export need to know when asynchronous assets required by the requested frame are ready. Add a small readiness bridge to the preview protocol: a film registers a promise with a label, and the stage waits for it before photographing. Errors include the asset path.

If the public runtime exposes this registration to motion authors, propose that API in `motionhubdev/motionhub` first. The Studio must not grow a private, incompatible film API.

A loading fallback is acceptable for interactive preview only when clearly marked as a fallback. A final still or export waits for the actual GLB or fails with its load error; it never presents fallback geometry as proof that the Blender model loaded.

## Observable Blender jobs

Replace the recommended `Start-Sleep` polling loop with job-shaped tools:

```text
render_start  → job id and output request
render_status → state, current frame, total frames, recent bounded log
render_cancel → cancellation reaches Blender and its encoder
render_result → the final project artifact, or an actionable error
```

The existing MCP gateway's event stream, keepalive, job handover and `wait` are reused where they fit. The OMS task and the current plan show real frames/total, not an estimated percentage. A job has a deadline policy, cancellation and a bounded log. Its id is scoped to its owning project and current execution binding: one project cannot query or cancel another project's render.

Intermediate frames belong to the job's managed directory. During the same app run, a resumable job uses only complete, verified frames; a partial frame or MP4 is never treated as final. Stop cancels Blender first, then the encoder if rendering has reached it, waits for both to settle and publishes no partial artifact. Explicit Quit follows the same cancellation before agents and MCP servers close.

After an explicit Quit, **no in-flight Blender job resumes**, consistent with ADR 0014. On reopening, the job's bounded record reports that it was interrupted and offers a fresh render; it does not continue in the background or treat old output as current. Supporting native-job continuation after Quit would require a separate ADR and is not part of this plan.

Model export, a still render and an animation render share the same job/result conventions, so the agent and the UI do not learn three unrelated progress formats.

## History must survive binary production

The current external-turn note stores every eligible file's bytes as base64, and `ProjectHistory.save` serializes all entries as one JSON string. A per-file 2 MiB limit does not bound the aggregate. The real render's intermediate files crossed that aggregate boundary at turn completion.

Replace monolithic base64 storage with streamed, content-addressed recovery data. Proposed new state is `.motion-studio/history/entries/<checkpoint-id>.json` beside `history/blobs/<sha256>`; an entry is written and read back before its checkpoint becomes visible:

- Notes hold paths, sizes and digests, not every file's base64 contents.
- Changed before/after blobs are copied or streamed into Studio storage and referenced by digest. An incomplete blob is never referenced by a visible entry.
- Entries contain recovery references and enough metadata to refuse a restore over a person's later edit.
- Disk budgets and cleanup never remove the only recovery copy of a retained checkpoint. A budget refusal is reported by path and size; history is not silently pruned.
- Managed job intermediates are not source changes. Large source models and final media still need a correct recovery policy rather than silent omission.

A failure in `history.record` must not rewrite a successful agent run into a failed production. The turn reports exactly what was written and that Undo is unavailable or partial; the error is logged with phase, file count, bytes and stack. If a safe checkpoint is mandatory for an action, that requirement is stated before the action, not discovered after the files changed.

### Existing History and recovery semantics

A new ADR amends ADR 0007's storage decision and explicitly carries forward its recovery contract:

- A versioned reader imports existing `history.json` entries in their original order with their ids, labels, timestamps and before/after bytes. A legacy checkpoint can still be restored, and its inverse restoration can itself be undone.
- Every restore preflights all affected paths and current bytes; external edits, discontinuous histories, protected paths and symbolic links are refused. Unrelated files, imported media and installed motions stay untouched. An ordinary partial failure rolls back completed replacements as ADR 0007 describes.
- Migration is idempotent and atomic at the entry level. A crash during import leaves one authoritative history on the next open, never a checkpoint applied twice. The original `history.json` remains as recovery evidence; a failed or incomplete migration never destroys or rewrites it.
- A corrupt entry or a missing/mismatched blob blocks the affected restoration with an actionable error. It does not make later history silently disappear or cause an unchecked write.
- New inverse entries use the same blob safeguards. Restoring old history and then undoing that restoration is a required test, as are reopening after migration and rejecting a blob whose digest does not match.

This format receives a focused implementation PR. Regression fixtures cover aggregate overflow without allocating hundreds of megabytes in every test, large binary restoration, interrupted blob writes, legacy restore/inverse restore and preservation of unrelated user files.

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

1. **P0 — Recovery correctness.** Reproduce and fix aggregate History failure, isolate finalization errors and preserve the actual turn outcome. Add aggregate, large-binary and legacy restore/inverse-restore regressions.
2. **P0 — Scene safety before the first write.** Establish a project binding or single-project ownership lock, detect an unrelated dirty scene and ask before replacing it. Test an existing unsaved scene and two projects connecting at once; neither may overwrite the other's work. Only then enable production modeling.
3. **P1 — Live MCP enablement.** Enable Blender after a Kimi ACP session has started and use the official tool on the next message, with no custom socket client and no lost OMS conversation.
4. **P1 — Real GLB.** Build, serve and load a `.glb` directly; wait for its readiness in still/check/export and fail rather than silently substituting geometry.
5. **P1 — Long jobs.** Render a short animation with real frame progress, managed intermediates and a final MP4. Test Stop, Explicit Quit, project-scoped job ids and the required fresh start after Quit. Kimi's timeout uses job handover rather than Shell polling.
6. **P1 — Final verification.** Run the stronger review after the last edit, compare loop boundaries and complete an MP4 export smoke test. Record the content revision that passed; reopening and editing during verification cannot manufacture a pass.
7. **P2 — Artifact UI and reusable workflow.** Add the type-aware open/reference actions, then GLB preview/freshness and the parameterized Blender example.

Every slice runs the repository gate. The slices involving film playback also exercise the desktop preview and `oms` path; a build-only test is not evidence of a rendered 3D frame.

## Acceptance regression: the same work, without the improvised glue

Repeat a small Liquid Chrome-style project as the end-to-end fixture:

1. Start with an unrelated unsaved Blender scene and a second OMS project. Prove that ownership and dirty-scene checks prevent either project from overwriting the other's work.
2. Open the intended project with Kimi Code, bind a new scene, then enable MCP for Blender without clearing the conversation.
3. Build and confirm a style frame through the official MCP tools.
4. Render a bounded animation with visible frame progress; Stop cancels Blender/encoder cleanly, Explicit Quit leaves no running job, and reopening requires an explicit fresh render.
5. Finish the turn with a valid checkpoint even when its intermediate output is larger than the old string limit; an existing legacy checkpoint still restores and its inverse restores again.
6. Export and import a real `.glb`; a still and an export use that model, never the fallback.
7. Make a final live-3D edit and prove that verification runs after it, including loop boundaries. Reopen the project and edit during verification; neither can reuse a stale numeric build id as a pass.
8. Export an MP4, reopen the project and recover the agent conversation and current plan.
9. Confirm that no custom `rpc.py`, disguised `.glb.png`, stale final check or false successful/failed turn was needed.

That regression, rather than another visually successful demo, is the maturity bar.

# Project continuity

> **Status:** Plan · **Updated:** 2026-12-05

How a project keeps one understandable conversation, a current plan and a bounded working memory across turns, agents and context limits.

## Conclusion

The Studio should own the project's durable timeline and portable working context. A model provider's messages or a coding agent's native session is an execution detail that can be resumed, replaced or rebuilt without clearing what the person sees.

- **One project, one continuing timeline.** A turn, a question, a plan revision, an agent switch, compaction, recovery and reset are events in the same project, not reasons to discard its visible history.
- **A bounded working context, not an unbounded prompt.** Structured project memory, a coverage-marked summary, recent turns, the current plan and unresolved questions survive; old tool output and images do not accumulate in the prompt.
- **OMS owns plan state, not planning.** An agent chooses whether a turn needs a plan and may revise it. The Studio validates, records and displays that plan. It does not run a second planner or schedule the agent's tools.
- **Questions stay visible until answered.** Creative choices remain inline; dangerous approvals remain explicit. Neither depends on which agent asked.
- **New conversation is retired only after migration, compaction and reset work.** Reset changes what an agent receives, never the project's files or its existing timeline.

The Blender-specific continuation of this plan is [Blender and live 3D](blender-and-live-3d.md). Once this direction is accepted, the new on-disk formats and the retirement of New conversation need an ADR before implementation.

## Evidence in the current implementation

The current two storage paths are deliberately different, but the boundary is too exposed to the person:

- The built-in agent stores protocol messages in `.motion-studio/session.json`; the panel derives its transcript from them (`main/agent/loop.ts`).
- An outside agent stores `{kind, thread, items}` in `.motion-studio/agent.json`; the CLI owns the full context (`main/workspace.ts`). Switching agents replaces that state with an empty item list.
- ACP resumes or loads a saved session when possible, but a missing native session becomes `session/new` without a portable handoff (`main/agent/acp.ts`). The old panel items therefore do not imply that the new agent has the old context.
- An outside turn's panel is saved before and after the turn. A crash between those writes can leave it behind the CLI's own record.
- New conversation archives the panel transcript and clears the active state. Restoring a checkpoint also starts a fresh outside thread. Both are useful boundaries, but neither should erase the project's narrative.

The fixed Thinking / Editing / Checking / Looking row in `assistant.tsx` is a projection, not a required execution order. It nevertheless implies pending production work for a question that only needs research or an answer. Exploratory turns need no artificial checklist.

The existing question sheet already serves built-in and outside agents. Its pending state is inferred from the blocks after the question. A trailing assistant message invalidates that state; Kimi Code produced exactly that sequence in the Blender session, leaving the question in the log without its answer options. This is a correctness bug, not a reason to add a second, modal question system.

## Non-goals

- No exact cloning of another agent's hidden thinking, prompt cache or private protocol state.
- No unlimited model context, and no claim that compaction is lossless.
- No second planner in the Studio and no automatic execution of plan steps without the agent.
- No direct replay of one vendor's tool transcript into another vendor's session.
- No memory shared between projects without an explicit person choosing it.
- No modal interruption for every creative question.
- No deletion of raw history to make compaction possible.

## Three layers of state

```text
Durable project timeline (OMS, portable, append-only)
        ↓ projection and compaction
Portable working context (OMS, bounded, rebuildable)
        ↓ an agent adapter
Native execution state (model messages or a CLI session, replaceable)
```

### Durable timeline

Proposed `.motion-studio/timeline.jsonl`, one event per line with a project event id, turn id where relevant and a timestamp:

- user and visible assistant messages;
- tool summaries and links to their artifacts, rather than base64 images or unbounded output;
- a question and its answer;
- a plan snapshot;
- an artifact, checkpoint or verification change;
- an agent switch, a native-session recovery, compaction and reset;
- a checkpoint restoration or an undone turn, so later context knows that the files changed.

Text deltas are coalesced in memory and flushed at semantic boundaries; every token is not a disk write. Tool calls, questions, plan changes and turn endings are flushed before their results are considered settled. The timeline is portable and readable, but it is not sent wholesale to a new agent.

### Portable working context

Proposed `.motion-studio/context.json`, written whole and moved into place, with a schema version and an increasing revision:

```json
{
  "summary": { "text": "…", "through": "event-…" },
  "recentFrom": "event-…",
  "memory": {
    "brief": "…",
    "decisions": ["…"],
    "artifacts": [{ "kind": "model", "path": "parts/liquid-chrome.glb" }],
    "modifiedRevision": "sha256:…",
    "verifiedRevision": "sha256:…"
  },
  "currentPlan": null,
  "unresolvedQuestions": []
}
```

The exact field names can settle in implementation; the invariants cannot:

- A summary names the last event it covers and never pretends to cover later work.
- The current plan and unresolved questions remain structured, not summarized into prose.
- Decisions and user corrections outrank an assistant's unverified claims.
- Modification and verification are separate facts. Their revision identity is a content digest over every imported source and binary asset plus render-affecting configuration, never `build.version`: that counter restarts when a watcher or CLI process starts. Verification compares the digest before and after it runs, so an edit during verification leaves the result unverified. Reopening a project cannot make an old verification match a new build by number alone.
- Images and large results are references to project artifacts or bounded Studio state, not embedded data.
- A failed write leaves the previous context usable.

### Native execution binding

`.motion-studio/agent.json` becomes the current executor binding: agent/plugin id, native session or thread id, model choice where applicable and the last known recovery state. It is not the conversation's only copy.

The built-in agent's `session.json` can remain its protocol-correct working state. The panel no longer treats it as the durable project timeline. Kimi, Claude Code, Codex and other CLIs keep their own records in their own locations; the Studio neither duplicates nor edits those files.

## Continuity across loss, switching and recovery

### Native session loss

On the next message, an adapter first tries its normal resume. If the native session is gone:

1. Keep the OMS timeline and plan unchanged.
2. Create a new native session.
3. Give it a continuity packet: the project brief, confirmed decisions, current goal and plan, recent relevant messages, artifact paths, stale verification and the new user message's context.
4. Mark the packet as restored context, not as an instruction to redo completed work.
5. Append a small recovery notice and save the new binding before the turn runs.

The promise is task continuity, not exact recovery of hidden model state.

### Switching agents or models

The same OMS timeline remains visible. A model change within the built-in agent keeps its normalized conversation; a model change within an outside agent follows that agent's protocol. Changing agent runtimes creates or resumes the new runtime and supplies the continuity packet without clearing the panel.

A switch during a running turn remains forbidden. The person can stop first. A switch never carries a pending approval to a different runtime.

### History and Undo

Restoring a checkpoint appends a recovery event with the checkpoint and affected artifacts; it does not silently erase the project narrative. The next agent receives the restored state as current truth.

Undoing a turn removes or invalidates that turn in the **active context** and records why. The durable timeline keeps an undone marker. Outside agents still have the limitation documented in ADR 0008 unless their protocol supports a real rollback: restoring files does not erase their native memory, so the next handoff must state the restoration explicitly.

## Goals and plans

### One protocol for every agent

Add `update_plan` to the built-in tools and the Studio MCP tools. The agent submits a complete snapshot rather than a sequence of fragile patches:

```ts
interface TurnPlan {
  turnId: string;
  revision: number;
  goal: string;
  steps: {
    id: string;
    title: string;
    status: 'pending' | 'active' | 'done' | 'blocked' | 'skipped';
    detail?: string;
  }[];
}
```

Rules:

- A plan is optional. A direct answer or exploratory discussion normally has none.
- Only the current turn and current execution binding may advance it; `turnId + revision` rejects stale or out-of-order replacements.
- A snapshot replaces the visible plan and is appended to the timeline. Old snapshots remain available for review.
- One step is active at most. Step counts are not percentages and agent-reported completion is not measured tool progress.
- The agent may insert, skip or combine steps when evidence changes. It does not mark OMS verification or export as passed unless the corresponding real result exists.
- A local agent's native plan may be translated into the same event later. A turn has one visible source: an explicit OMS `update_plan` takes precedence over a native fallback; the two never overwrite each other alternately.

### Plan UI

While a plan is active, a compact card stays below the assistant header: goal, current step, completed count, current real activity, elapsed time and Stop. Expanding it shows every step and revisions. A completed turn leaves a folded snapshot in the conversation.

The card distinguishes:

- **Plan:** 3 of 5 steps reported done;
- **Actual work:** `Blender render, 210 / 384 frames`, when a tool reports it;
- **Verification:** not run, stale, passed or failed;
- **Waiting:** a question or approval, with an action that reveals it;
- **Blocked:** the failed tool and an action to ask for a different approach.

No plan means no placeholder and no fixed four-phase checklist. Thinking, editing, checking and reviewing can remain small activity labels derived from real events.

## Questions and approvals

### Correct pending state

Give each question a stable `questionId` and record its answer's event or user message. A question is pending until answered, cancelled by Stop or invalidated by a reset. Trailing assistant prose does not make it disappear.

The existing answer-as-next-user-message behavior can remain, but the outgoing message carries the question id so the timeline and the next working context link them. An unanswered question survives reopening, compaction and native-session recovery.

### Attention without modal overload

Creative choices keep the existing inline question sheet. It receives focus or is scrolled into view, supports keyboard selection and offers a written answer. If the assistant is hidden, an action reveals it. If the project is in the background, the notification says that an answer is needed rather than that the turn merely finished. Home keeps the waiting state.

Commands, outside writes, paid calls and destructive Blender operations remain explicit approvals. A modal is reserved for a dangerous action that truly must interrupt, not used as the default for `ask_person`.

Tests cover built-in and ACP questions, trailing assistant text, a custom answer, reopening a project, a hidden assistant and a second message that answers the question.

## Compaction, memory and reset

### Automatic compaction

Compaction runs at a turn boundary, never between a tool call and its result or while an approval is open. Actual agent/model usage is preferred; unknown usage is not treated as zero. A conservative estimate is acceptable when an agent reports nothing.

A compaction:

1. Selects a complete event boundary and preserves recent raw turns.
2. Produces or updates the structured memory and a summary with `through`.
3. Keeps the current plan, unresolved questions, current artifact state and stale verification verbatim.
4. Writes the candidate context atomically and leaves the timeline untouched.
5. Replaces the built-in protocol messages only where tool-use/result pairs remain valid.
6. For an outside agent, uses a supported native compaction or rebuilds its session from the portable context at the next turn.

A failed summarization or write keeps the previous context and says so. The person never needs to repeat the project because a compaction failed.

### Manual controls

**Compress context** is available while idle, or queues for the end of the turn. It reports the covered event and what recent material remains raw. The summary and memory can be inspected before trusting a long project to them.

**Reset context** is also idle-only; it is not another Stop. While a tool is running or a question/approval is open, the person first stops the turn. Stop rejects outstanding approvals, cancels the active tool through its adapter and waits for the old execution binding to settle before Reset can clear anything. Reset never lets an old process continue writing after its binding has been discarded.

Reset asks for confirmation because the next agent will not receive earlier messages automatically. Only after the old turn has settled does it clear the working context, current plan and native binding; files, assets, History, exports and the durable timeline do not change. A divider in the same timeline marks the reset, and the next message creates a fresh native session.

Only after both paths and migration pass does the New conversation action leave the UI. Existing archived conversations remain readable; they are not silently inserted into the new active context.

## Reliability and observability

- Preserve an outside agent's semantic events incrementally, with bounded text and artifact references, so a crash does not lose the whole turn's panel.
- Translate ACP image results into the same panel pictures Claude Code and Codex show; the durable timeline stores a bounded reference, not an ever-growing base64 string.
- Log failures with the phase (`agent run`, `history.record`, `saveAgent`, `compact`), stack, current tool and relevant sizes. A one-line `Invalid string length` is not enough to diagnose a completed render marked failed.
- Keep unavailable token usage distinct from measured zero in stored data as well as in the UI.
- Expose the final verification rules in [Blender and live 3D](blender-and-live-3d.md): an agent cannot turn a pre-edit check into a final acceptance claim.

## Migration from released state

People already have `session.json`, `agent.json`, `history.json`, `usage.jsonl` and `conversations/`. Migration is a reader/writer boundary, not a cleanup pass:

- A built-in `session.json` supplies the protocol working state and a transcript projection.
- An outside `agent.json` supplies its visible items and native binding; the CLI's own storage is left alone.
- Existing past conversations remain readable as archived segments and are never silently merged into the working context.
- New files are written and read back before an old reader is removed. A failed migration leaves the originals untouched.
- Project duplication and `.oms` continue to exclude `.motion-studio/`; no conversation, memory or native binding travels into an exported film.

## Vertical slices

1. **Question correctness and diagnostics.** Fix pending questions for both agent families, add the trailing-text regression, and record turn-finalization errors with their phase. Ship independently.
2. **Portable timeline.** Add the event reader/writer and migrate the built-in agent and Kimi Code without changing their model calls. Reopen, crash and read-back tests prove what is durable.
3. **Continuity.** Add the continuity packet for a lost Kimi session, then for switching between built-in and outside agents. Preserve pending questions and current artifacts.
4. **Agent-authored plans.** Add `update_plan`, its validation and the plan card through one complex turn. No native-plan adapter until this common path works.
5. **Compaction and reset.** Add bounded working context, manual controls and then automatic compaction. Test Reset during a running tool and a pending approval: it waits for Stop and settlement, and the old binding cannot write afterwards. Remove New conversation only after migration and both controls pass.
6. **Cross-agent native plans.** Where a vendor's plan events are complete and reliable, translate them into the same snapshots without introducing a second visible plan.

Each slice is driven through the real panel in English and Chinese, with at least one built-in agent path and one outside agent path.

## Acceptance

- An exploratory question produces no fake production checklist and no source checkpoint.
- A question followed by assistant prose still exposes its options; either agent family's answer is linked and survives reopening.
- Deleting a Kimi native session does not lose the project's confirmed direction, current plan or latest user request.
- Switching between the built-in agent and an outside agent continues the same visible timeline and states exactly what context was handed over.
- Automatic and manual compaction preserve protocol validity, current plans, open questions, artifact state and content-based modified/verified revisions. Verification remains stale after reopening when the content differs, and an edit made during verification invalidates its candidate result.
- Reset is refused while a tool or approval is active until the turn has been stopped and settled. It then changes no project file, leaves no old execution process able to write and leaves the old timeline readable.
- A crash during an outside turn leaves a bounded, truthful record of every settled event.
- No measured progress is replaced by an agent-invented percentage, and no all-done plan implies final verification.
- Existing projects open without losing their conversation, native binding, archived conversations, usage or History.

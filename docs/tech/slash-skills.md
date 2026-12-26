# Commands and skills in Studio

> **Status:** Current · **Updated:** 2026-12-25

How does Studio resolve a slash selection or a spoken request, and what may the agent do during that task?

Film stays in the base instructions. The [Skills page](skills.md) separates **My skills** (installed official and personal skills) and **Discover** (the [official catalog](skill-distribution.md)). **Help → Built-in commands** groups local actions by purpose. Browsing a built-in group shows each action's name, command, description and copyable example. It neither installs a skill nor starts a task. The Film group describes storyboard planning, not the always-active Film instructions.

## Selecting a task

- In project chat, `/` opens **Commands and skills**. Browse built-in groups or type to filter directly. English and Chinese names and keywords work in either language. For commands, an exact ID ranks above a prefix, then names and keywords, then descriptions. A group name is not an executable command. Commands requiring a linked playbook are omitted for an unlinked film; the directory still explains them.
- Pick an action before sending. A task chip can be removed without dropping the request. The task is separate from up to three explicitly selected [personal skills](skills.md), which stay with the conversation until removed ([ADR 0065](../adr/0065-a-skill-is-used-only-when-the-person-names-it.md)). Neither a video attachment nor a slash token embedded in prose activates a command.
- The composer resolves only an exact leading command token or an explicit selection. Visible names use lowercase words and hyphens. The internal `builtin:<id>` key distinguishes a built-in from an installed official ID; it is never the syntax a person types. A collision with an older install or personal name requires a source selection, not a first match. A queued message retains the selected source and version. The main process checks them again before dispatch. If the command changed or disappeared, the queue pauses rather than running a different command. Editing the queued text is not a new command selection.
- A selection supplies the guide for this task, not a standing instruction. The composer can carry the selected task through `ask_person` replies; **Exit command** answers without it. Stop, failure and normal completion end the selection. The main process resolves the guide and checks project prerequisites on send. A new turn does not inherit a tool restriction from a previous turn.

## Built-in actions

`shared/builtin-commands.ts` defines the metadata and IDs. `main/agent/builtin-guides.ts` contains the full guides. An explicit selection injects one guide. For a clear standalone request in the person's own words, Film instructs the agent to call `read_command` with a bare built-in ID. This is a tool call, not an independent intent classifier. Ordinary filmmaking needs no command. It is the agent's responsibility to recognize intent; writing the words of a command into a file or a tool result is not authorization.

| Built-in action | Outcome and boundary |
| --- | --- |
| `/storyboard` | Timed shot outline in chat; no film edits. |
| `/playbook-create` | `draft_playbook` presents a reusable draft for the person to review and save. |
| `/playbook-update` | Also started by **Update the playbook** in the editor. Review a linked film without editing it. Propose only reusable changes with evidence via `add_rule` or `propose_change` for approval. Neither file edits nor `add_lesson` can substitute for approval. |
| `/playbook-query` | Read the linked playbook and its available earlier films. Distinguish rules from precedent. |
| `/motion-search` | Search MotionHub; no import. |
| `/motion-use` | Resolve the target, import and apply the chosen motion, check and verify the film. Keep the downloaded original intact. |
| `/voice-search` | List available voices; no synthesis. |
| `/voice-generate` | Narrate all or selected lines with the configured voice, preserving valid takes. |
| `/voice-update` | Synthesize only a specified set of line IDs. See [speech approval and scope](sound-and-captions.md). |
| `/media-search` | Find images, clips or sounds and their credit requirements; no import. |
| `/review` | Inspect technical results and sampled frames, report evidence and limitations. No automatic fixes or delivery. |
| `/export` | Check and verify the current cut, complete the linked checklist where applicable and report the MP4 returned by `export_film`. |

### Enforcement

`read_command` accepts built-in IDs only. It cannot load a downloaded guide, read a personal skill, switch away from another active action or take over an explicit official command. The workspace checks for an active turn and a linked playbook where required. Once selected, the action narrows the tools already available; it grants none. For example, search does not imply import, and inspecting a film with `verify_film` does not permit `export_film`.

`allowsBuiltinTool` governs Studio dispatch, not just tool discovery. The built-in agent's initial list reflects an explicit selection; a later `read_command` still restricts subsequent calls. The [Studio server and MCP relay](mcp-servers.md) check the active action even for clients with cached tool lists. Third-party relay calls are blocked during a built-in action. The scope is cleared at turn end. A connected coding agent's own shell, files, network and independent tools remain subject to that host's permissions. A read-only Studio task is **not** a system-wide sandbox on an external agent. Instructions about intent and sequencing are not OS permissions.

## Installed official skills

Only the person selects these workflows. The Studio host loads a verified local guide; an offline guide does not make an online service available offline. Asking to customize the selected skill requests a separately named personal draft, not execution or replacement of the original.

| Official command | Result |
| --- | --- |
| `/video-breakdown` | Time-coded analysis in the conversation, optionally a written report |
| `/video-recreate` | A proposed shots.md, then an editable film after the person confirms |
| `/motion-extract` | A checked, project-local one-file MOTION.md |

All three guides (2.4.0) accept a chat upload, a reference from the project library, a project video such as `media/clip.mp4`, or a URL. Use the reference ID or exact project path without copying the asset. For a page, look for a direct HTTPS video link in the approval-controlled Studio browser. During these commands `save_media` saves the linked video as a reference for study, not as a film asset. If the link cannot be obtained, ask for a direct link or attachment. Outside Studio the command-line guides use an authorized local download, not a URL argument.

The workflows share the reference index and revisioned text observations in references.json via reference_notes. Removing the reference drops these notes. study_reference accepts up to 12 requested seek times. compare_reference returns three paired samples by default or up to six explicit pairs. Image times are requested seeks. See [audiovisual analysis](reference-av.md) for decoded timestamps, sound diagnostics and benchmark data. check_motion validates a local motion and expands its tokens. They can reuse a saved breakdown. References remain isolated under ADR 0027. Agent instructions govern edits and approval sequencing, including on coding agents with their own file access. They are not OS permissions. Persistent measurement caches, automated trajectory fitting and frame-accurate retiming are future work.

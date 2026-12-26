# Changelog

Every key change to OpenMotionStudio, newest first, by date. What counts as key and the entry format are in
`CLAUDE.md`, "The changelog".

## 2026-12-26 — OpenMotionStudio 0.5.1

- **What:** The desktop release adds editor workspaces, media imports, version comparisons, automatic preview following and configurable MP4 exports.
- **Why:** Review changes and adjust export settings without editing the film.
- **Breaking:** The preview follow toggle is gone. Manual controls still take priority.
- **Upgrade:** Install the desktop update. The CLI stays at 0.5.0.
- **Refs:** [Release](https://github.com/motionhubdev/openmotionstudio/releases/tag/v0.5.1).

## 2026-12-26 — Consistent preview toolbar controls

- **What:** Pick, Region and the resolution picker share a height and a transparent resting state.
- **Why:** Align the controls and reserve highlighting for interactions.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [Workspace](docs/design.md#the-workspace).

## 2026-12-26 — Automatic preview following

- **What:** The preview follows the agent without a toggle. Manual playback and navigation still take priority.
- **Why:** Keep the playback toolbar simpler.
- **Breaking:** The preview no longer offers an opt-out.
- **Upgrade:** Nothing.
- **Refs:** [Workspace](docs/design.md#the-workspace).

## 2026-12-26 — Carry creative choices across agent sessions

- **What:** Agents are asked to keep characters, look, music, decisions and progress in `film.md`. Studio refreshes these notes on each regular turn. The film skill now directs visual previews to the editable film by default.
- **Why:** Keep a selected design through a long conversation or an agent switch without replaying the whole chat.
- **Breaking:** None
- **Upgrade:** Nothing. For projects with only a title or no brief, the last generated design exchange can supply provisional context.
- **Refs:** `film.ts`, `workspace.ts`, `skills/oms/references/studio.md`, `docs/tech/agent-harness.md`

## 2026-12-26 — Play project media in agent replies

- **What:** Markdown links to indexed project clips and audio under `media/` now show playback controls in chat, including past replies.
- **Why:** Review a draft without leaving the conversation or changing the film.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `assistant.tsx`, `markdown.tsx`

## 2026-12-26 — Quieter keyboard shortcuts icon

- **What:** The editor’s question mark matches the disabled Checks icon at rest and stays clickable.
- **Why:** Keep the focus on Checks and Export.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `project-view.tsx`, `styles.css`

## 2026-12-26 — Follow the agent in the video preview

- **What:** Follow the agent starts on beside Pick and Region below the preview, with a subtle tint and a blue icon rather than a solid blue button. The player can show the moment the agent inspects without switching workspaces. Precise positioning depends on a preview event with a target, not a file change alone.
- **Why:** Let people see what the agent is checking without pulling them away from their work.
- **Breaking:** None
- **Upgrade:** Nothing. Open other workspaces from their tabs or the conversation.
- **Refs:** [Workspace design](docs/design.md#the-workspace), [Assistant panel](docs/tech/assistant-panel.md)

## 2026-12-26 — Tighten Home navigation spacing

- **What:** Reduced the gaps between Home sidebar items and sections without shrinking the buttons.
- **Why:** Keep more destinations in view on shorter windows.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/styles.css` (`.home-nav`)

## 2026-12-26 — Group context usage and compression in a ring

- **What:** Once the agent reports context usage and capacity, click the ring for exact usage, Compress where supported, and Reset. Both languages use Tokens.
- **Why:** Keep the header compact and distinguish context usage from project totals. Removing the task ring leaves only the context ring in the assistant header.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `assistant.tsx`, `docs/design.md`

## 2026-12-26 — Offer next messages only through suggest_next

- **What:** Remind the current agent to call `suggest_next` at turn completion. Only tool calls supply suggestions. Missing and repeated suggestions leave the composer empty. Local usage logs record suggestion outcomes without text.
- **Why:** Generic prompts kept asking for a recommendation the agent had already made.
- **Breaking:** The previous saved hint has no reliable source and is no longer shown. Conversation history stays intact.
- **Upgrade:** Copy any unsent hint you want to keep before updating.
- **Refs:** `apps/desktop/src/main/agent/next-prompt.ts`, `docs/tech/architecture.md`.

## 2026-12-26 — Choose MP4 settings before saving

- **What:** Desktop Export lets you choose resolution, frame rate, quality, H.264 or H.265, sound and subtitles. It estimates the file size and remembers your choices.
- **Why:** Save a smaller copy to share or a higher-quality copy to keep without editing the film.
- **Breaking:** None. Agent and command-line exports keep their defaults.
- **Upgrade:** Nothing.
- **Refs:** [Check and export](docs/tech/creator-workflow.md#check-and-export).

## 2026-12-26 — Accept file drops across the player

- **What:** External files dropped outside the film frame or while marking is unavailable attach to chat instead. Valid picture drops still support placement and replacement.
- **Why:** The player's margins and unavailable marking tools previously rejected file drags.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** Project editor and preview.

## 2026-12-26 — Keep keyboard focus visible beside a hovered button

- **What:** Buttons and list rows keep their full focus ring when the pointer moves to a neighbour. Selected assets also show keyboard focus.
- **Why:** It should always be clear which control the keyboard will activate.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [Controls](docs/design.md#controls).

## 2026-12-26 — Preview changes before restoring a version

- **What:** Version history pairs a dated timeline with before/after playback, the recorded request and file changes. Confirmation lists what restoring the selected side would change. Checks and Export now share one neutral style.
- **Why:** Compare the work and see what would be undone without changing the open film.
- **Breaking:** None. History uses the same checkpoints and current media.
- **Upgrade:** Nothing.
- **Refs:** [Return to earlier source](docs/tech/creator-workflow.md#return-to-earlier-source).

## 2026-12-26 — Show the file drop destination across the editor

- **What:** External file drags show an editor-wide overlay with a centered card for the current drop destination.
- **Why:** A small bottom hint was easy to miss when moving between the preview, assets and chat.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** Project editor.

## 2026-12-26 — Choose how to import long media

- **What:** Composer and library imports, including drops, offer full audio or video, a local first-ten-minute copy, or skip. Review a batch together and retry or cancel a trim without changing the source.
- **Why:** Long recordings no longer need an external editor before import.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [Creator workflow](docs/tech/creator-workflow.md).

## 2026-12-26 — Give new films stable folders and working titles

- **What:** New films get a local date and sequence number after `OMS` or the cleaned playbook name. Home and the editor mark working titles as Untitled until the person confirms a name. The first title proposal can refine that working title once.
- **Why:** A pasted URL should not become a folder name, and a temporary name should not be mistaken for a creative decision.
- **Breaking:** None. Existing projects keep their paths and titles.
- **Upgrade:** Nothing.
- **Refs:** `docs/prd/film-titles.md`, `apps/desktop/src/main/project.ts`.

## 2026-12-25 — Check films automatically and reuse the result for export

- **What:** Checks and Export sit together in the top bar and open separate dialogs. Inspect technical issues or ask the agent to fix them. MP4 export uses the current check instead of repeating it. Open Version history from the project menu. Creative review is optional in the playbook's Checklist chapter.
- **Why:** Keep the picture in place and avoid repeating checks or asking for a creative review just to save a video.
- **Breaking:** None. Existing local checkpoints are unchanged.
- **Upgrade:** Nothing.
- **Refs:** [Workspace](docs/design.md#the-workspace), [Playbooks](docs/prd/playbooks.md).

## 2026-12-25 — Restore next-message suggestions across agents

- **What:** The empty composer offers a local next step if an agent finishes a reply without suggesting one. The latest hint reappears on reopening the project. Questions take precedence.
- **Why:** A useful follow-up should not depend on an optional tool call or require a second model request.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/workspace.ts`, `docs/design.md`.

## 2026-12-25 — Study project media and links alongside attachments

- **What:** Video Breakdown, Video Recreate and Motion Extract can study project media in place, reference files, chat attachments and approved HTTPS media links.
- **Why:** A clip already in the project should not need a second upload. Online study sources stay separate from film assets.
- **Breaking:** None.
- **Upgrade:** Update the three official skills in Studio.
- **Refs:** `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/references.ts`, `skills/`.

## 2026-12-24 — Remove safe-area guides from the preview

- **What:** Removed the Guides button, both overlay frames and the G shortcut.
- **Why:** Keep the playback controls simpler.
- **Breaking:** G no longer toggles guides. Films and exports are unchanged.
- **Upgrade:** Nothing.
- **Refs:** [Stage controls](docs/design.md).

## 2026-12-24 — Name each tool at the top left

- **What:** Workspace headers now start with the active tab’s name instead of a return button. Asset library and Code use the same full-width header as Voice and Browser, with the title on the left and actions on the right; Playbook keeps the linked name and version.
- **Why:** The Video editor tab already provides a consistent way back without taking space from the current tool.
- **Breaking:** None
- **Upgrade:** Nothing. Use the Video editor tab or Esc to return.
- **Refs:** [Workspace design](docs/design.md#the-workspace)

## 2026-12-24 — Browse project assets and choose how to use a dropped file

- **What:** Import video alongside images, audio and fonts. Use the Assets sidebar for a quick preview or open Asset library to filter, sort, inspect and select several files. Drop an external file on the assistant for reference, on Assets to import it, or on the picture to prepare a request at that spot. Over a recognized image or video, choose whether to replace just that element or add a new one. Review the request before sending. Jump to observed uses without guessing where an asset appears.
- **Why:** A file shown to the assistant as inspiration is different from one meant to appear in the film. The drop target now makes that choice explicit.
- **Breaking:** None
- **Upgrade:** Nothing. To keep a file as a reference rather than importing it, drop it on the assistant instead of the picture or Assets.
- **Refs:** [Project assets](docs/tech/creator-workflow.md#project-assets), [Workspace design](docs/design.md#the-workspace)

## 2026-12-24 — Review a film and improve its playbook in the editor

- **What:** Play an example, see what to prepare, read the full method and quote a passage in chat. Check the current film without editing it, or ask the assistant to suggest reusable changes for approval. Review lessons, preview related films and compare or restore saved versions. New lessons can show their source film locally; sharing omits that label even when lessons are included.
- **Why:** Check what applies to this film and decide what should carry over to the next one without leaving the project.
- **Breaking:** None
- **Upgrade:** Nothing. Existing lessons without a recorded source stay unlabeled.
- **Refs:** [Playbooks in the editor](docs/prd/playbooks.md#in-the-editor), [Playbook files](docs/tech/playbook-files.md#the-example)

## 2026-12-24 — Keep the film’s playbook beside Video editor

- **What:** A linked playbook stays in the second tab. Hover to see its name and version, or open it to read the method, edit chapters and review lessons without leaving the project. For a film without a playbook, choose Tools → Playbook or accept a one-time offer after verification or export. Review the draft before saving. The assistant follows the newly linked playbook on the next turn.
- **Why:** Keep the method close while making a film, without asking people to plan a series before they have a working example.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [Playbooks in the editor](docs/prd/playbooks.md#in-the-editor), [Workspace design](docs/design.md#the-workspace)

## 2026-12-23 — Switch workspace modes with a sliding highlight

- **What:** Open workspaces share a sliding highlight. Left-click to switch, middle-click to close, or right-click to close one, others or all. On touchscreens, hold for half a second to open the same menu; sliding cancels the gesture. The grid icon opens Tools, with individual close buttons and Close all. Video editor stays open.
- **Why:** Switching modes cannot accidentally close a workspace.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [Workspace design](docs/design.md#the-workspace)

## 2026-12-23 — See the agent’s work without leaving the video

- **What:** Open workspaces from Tools, expand Assets to search the library, or keep Outline, Assets, Versions and Checks beside the picture. Tabs show the agent browsing, recording, finding motions or generating narration. Open a result from the conversation or turn on Follow the agent to switch views automatically.
- **Why:** You can keep editing while the agent works, then inspect a result or step in when needed. Closing a workspace tab does not cancel the work.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [Workspace design](docs/design.md#the-workspace)

## 2026-12-23 — Compact timeline layers

- **What:** Layers in different scenes share free rows, with names inside their blocks under one Layers label.
- **Why:** Adding scenes no longer adds empty rows just because their layers have different names.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [Workspace design](docs/design.md#the-workspace)

## 2026-12-22 — Keep variable-rate clips in sync during export

- **What:** Export keeps each picture on screen for its intended interval. A clip that still fails to draw is identified by name and time in the film.
- **Why:** Reordered frames in an export copy could make the renderer skip ahead and time out while waiting for the preceding picture.
- **Breaking:** None
- **Upgrade:** The next export rebuilds old clip copies and does not resume segments drawn with the old timing. Original media is unchanged.
- **Refs:** [Rendering](docs/tech/architecture.md)

## 2026-12-22 — Review playbook checks and request specific fixes before export

- **What:** The agent records its findings when it finishes a film. Export shows which items passed, failed or remain unchecked for this cut. Ask for a recheck without edits, or select items and ask the agent to fix only those. Neither action starts an export. Technical errors still block export; checklist results do not.
- **Why:** A tick could mean the agent had checked an item or the person had clicked it. Results could also belong to an earlier cut.
- **Breaking:** Earlier checklist results without a film revision stay on disk but appear as unchecked.
- **Upgrade:** Ask for a recheck in Export to see results for the current cut. No film files need to change.
- **Refs:** [Playbooks](docs/prd/playbooks.md), [Playbook files](docs/tech/playbook-files.md)

## 2026-12-22 — Keep player shortcuts active after scrubbing

- **What:** Space and K play or pause after dragging the timeline. Frame, scene and zoom shortcuts work there too.
- **Why:** The editor treated the seek bar like a text field.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Editor timeline

## 2026-12-22 — Keep the outline timeline continuous

- **What:** The line between scene markers stays connected when scenes are expanded or collapsed.
- **Why:** The line stopped short at the gap between rows.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Outline panel

## 2026-12-22 — Keep GitHub references in one place per project

- **What:** Film agents use the Studio's read-only repository copy. The Studio declines direct Git and GitHub CLI clone commands it receives instead of asking for command approval.
- **Why:** Cloning into scratch bypassed repository reuse and left partial copies among research notes.
- **Breaking:** None
- **Upgrade:** Nothing. Existing scratch files are untouched.
- **Refs:** [Architecture](docs/tech/architecture.md)

## 2026-12-22 — Keep MCP servers connected when several requests need a fresh sign-in token

- **What:** Concurrent requests share one refresh and retry with the renewed token. A late failure cannot erase a newer sign-in.
- **Why:** Servers that replace refresh tokens after each use could leave the Studio disconnected when several calls expired together.
- **Breaking:** None
- **Upgrade:** Sign in once more if the server already shows that it needs a sign-in.
- **Refs:** [MCP servers](docs/tech/mcp-servers.md)

## 2026-12-22 — Save playbooks without episode footage

- **What:** Playbooks can use placeholder clips and silence for omitted episode media. New films still identify what needs replacing.
- **Why:** An imported clip over 20 MB could prevent saving the entire playbook.
- **Breaking:** None
- **Upgrade:** Retry saving the existing draft.
- **Refs:** [Playbook files](docs/tech/playbook-files.md)

## 2026-12-21 — Keep a selected answer when typing spaces

- **What:** An interview's single choice stays selected until a nonblank custom answer replaces it. Multiple choices still allow extra text.
- **Why:** The Studio and Teamwork now share the same answer rules through `@motionhub/harness/conversation`.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `@motionhub/harness` 0.1.1, [the agent harness](docs/tech/agent-harness.md).

## 2026-12-21 — The built-in agent stops when it gets nowhere, and keeps long turns going

- **What:** The built-in agent's loop is a package, `@motionhub/harness`. A turn that fills the model's window is compacted part way instead of failing; one whose attempts keep failing ends and says so; a call cut at the length limit is sent again shorter; an answer whose connection dropped is reported instead of kept as finished; thinking a server puts in the reply's text is no longer shown.
- **Why:** DSH Teamwork's assistant runs the same loop, so a fix in one reaches both.
- **Breaking:** A plan's `goal` is `title` in `.oms/agent.json`: a plan from before keeps its steps and loses its heading.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0070](docs/adr/0070-the-agent-loop-is-a-package-other-products-share.md), [the agent harness](docs/tech/agent-harness.md#the-built-in-agent)

## 2026-12-21 — Send a selected queued message

- **What:** Send a pending message from its row. The red Stop square has a rounded outline. Queue pause and resume use icons only.
- **Why:** Act on one request without retyping it or resuming other paused work.
- **Breaking:** None. Interrupting a turn requires the explicit Stop and send action.
- **Upgrade:** Nothing.
- **Refs:** [Sending while the agent works](docs/tech/creator-workflow.md#sending-while-the-agent-works)

## 2026-12-21 — Show sending options only when needed

- **What:** During a turn, Stop stays visible. Type or attach something to see Send and its dropdown together.
- **Why:** Leave more room for the agent name and keep an empty composer uncluttered.
- **Breaking:** None. Enter still queues by default during a turn.
- **Upgrade:** Nothing.
- **Refs:** [Sending while the agent works](docs/tech/creator-workflow.md#sending-while-the-agent-works)

## 2026-12-21 — Return after saving settings

- **What:** Saving an assistant, model service, voice service or MCP server returns to the previous page. Failed saves keep your edits open. DeepSeek Harness shows a white whale on blue.
- **Why:** Continue from the list without another click and keep the icon legible in both themes.
- **Breaking:** None.
- **Upgrade:** Nothing. Reopen a newly saved MCP server to manage its tools.
- **Refs:** [Settings](docs/design.md).

## 2026-12-21 — Make films with DeepSeek Harness Desktop

- **What:** On Windows and macOS, choose DeepSeek Harness as a coding agent. It can use supported desktop models, including Kimi and an enabled Codex subscription, with the Studio's film instructions and tools. The model gets file tools and the Studio's connected tools, not the Harness shell, desktop skills or desktop MCP connections.
- **Why:** Use accounts you already set up in DeepSeek Harness without entering keys again in the Studio.
- **Breaking:** None.
- **Upgrade:** Nothing. To try it, set up DeepSeek Harness Desktop, then go to Settings → Assistants → Add an assistant and choose DeepSeek Harness. The standalone command-line installation alone is not enough.
- **Refs:** [Agent harness](docs/tech/agent-harness.md#deepseek-harness-desktop), [agent plugin](plugins/agent/dsh/oms.json).

## 2026-12-21 — Queue follow-up messages while the agent works

- **What:** Queue several requests in one project, edit or reorder them, pause the queue or move a request to the front. Stop and send interrupts the current turn and puts a new request first. The built-in agent, Claude Code and supported Codex sessions also take text corrections during a turn.
- **Why:** Plan the next edits without interrupting the current one or waiting by the editor.
- **Breaking:** While an agent works, Enter queues by default instead of trying to add text to that turn. Stopping does not undo changes.
- **Upgrade:** No migration. Use the send menu to correct a running task. Pending messages are saved locally and wait for you to resume after a restart or a change of agent.
- **Refs:** [Message queues](docs/tech/creator-workflow.md#sending-while-the-agent-works), [ADR 0069](docs/adr/0069-the-studio-queues-messages-by-project.md)

## 2026-12-21 — Start playbook examples on click

- **What:** Playbook cards have no play badge. Examples open paused. Click the picture or the player control to play or pause.
- **Why:** Browsing a playbook should not start video or sound.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [Design](docs/design.md)

## 2026-12-21 — Show icons for custom remote MCP servers

- **What:** Settings displays a custom server's own icon or its site's icon, with initials if neither is available. Full-color tiles fill the avatar without a second background; transparent cutouts keep a small inset when they touch the edge. Icons are cached locally and fetched without connection credentials.
- **Why:** Distinguish services with similar names at a glance.
- **Breaking:** None.
- **Upgrade:** Nothing. Opening MCP settings also fills in icons for existing enabled HTTPS servers.
- **Refs:** [MCP servers](docs/tech/mcp-servers.md)

## 2026-12-20 — Align the Studio and oms at 0.5.0

- **What:** Both packages use the same film checks and project reference rules, including media made available to a film from its references.
- **Why:** A film that uses these references needs the same access rules in the editor and on the command line.
- **Breaking:** Older builds may reject a film that uses the new reference handling.
- **Upgrade:** Use the 0.5 versions of both tools for the same project. No project conversion is required.
- **Refs:** [ADR 0064](docs/adr/0064-the-studio-and-oms-share-a-minor-version.md), `apps/desktop/src/main/film/film.ts`

## 2026-12-20 — Keep Home open while editing projects in their own windows

- **What:** Each project opens in its own window. Choose it again to return to that editor. The Studio remembers window placement. Close an editor to leave work running, then use My projects, the tray or a task notification to return. Requests wait for your answer. Closing Home hides it; Quit asks before stopping active tasks.
- **Why:** Switch between films without losing your place in the library or interrupting another task.
- **Breaking:** Projects no longer open inside Home. The separate-window button, move-back command and Ctrl/Cmd+Shift+N shortcut are gone. Project files are unchanged.
- **Upgrade:** No migration. Click a project directly. Use the Home icon in an editor, the tray or the app launcher to bring Home back.
- **Refs:** [ADR 0068](docs/adr/0068-home-and-project-editors-have-separate-windows.md), `apps/desktop/src/main/index.ts`, `docs/design.md`

## 2026-12-20 — Show progress in larger project status rings

- **What:** The sidebar and covers use matching rings. A blue arc fills with known progress and turns when the duration is unknown.
- **Why:** Make status easier to see without adding buttons or taking space from titles.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `docs/design.md`

## 2026-12-20 — Use small status dots instead of button-like symbols

- **What:** A small dot on the sidebar line and cover shows project status. Running work has a blue halo and requests for attention pulse amber. Reduced motion keeps both still.
- **Why:** Distinguish status from actions while keeping progress available on hover.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `docs/design.md`

## 2026-12-20 — Match project status icons on the sidebar and covers

- **What:** Open projects now show one of six icons on the sidebar line and the same icon on their cover. Hover for status and progress.
- **Why:** Keep titles on one line and distinguish finished, failed and stopped work from editing.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `docs/design.md`

## 2026-12-20 — Return to open editors from Home

- **What:** My projects now lists open editors and their live status. Click a title to return to its window or collapse the list with the arrow.
- **Why:** Switch between active projects without searching the library or moving a separate editor into Home.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `docs/design.md`

## 2026-12-20 — Call editable projects 作品 in Chinese

- **What:** The Chinese interface uses 作品 for editable projects, 作品文件 for shareable archives and 视频 for video exports. English labels and Remotion terminology stay unchanged.
- **Why:** Make it easier to tell what can be edited again from what can be played back.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/shared/translations.ts`, `docs/design.md`

## 2026-12-20 — Drop files anywhere in the editor

- **What:** A full-window drop target shows when the editor can receive files. The assistant shows preparation, then file cards with previews and a remove button.
- **Why:** You can see where a drop goes and review the attachments before sending.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [Editor and composer](docs/design.md)

## 2026-12-20 — Start a film with video and other reference files

- **What:** Pick, drop or paste videos, images, audio and fonts on Home or in project chat. The assistant can study the files or bring requested material, including just a section of a video, into the film.
- **Why:** A file offered for inspiration should not automatically become a film asset.
- **Breaking:** Composer attachments now start in the reference library instead of media/. Existing assets and video references stay in place.
- **Upgrade:** To import an image, sound or font directly, use Assets. Tell the assistant when you want to use an original or a specific time range.
- **Refs:** [Reference files](docs/tech/reference-remake.md) · [Creator workflow](docs/tech/creator-workflow.md)

## 2026-12-20 — Keep skill cards in place after installation

- **What:** Skill cards stay equally tall and show the installed version on the right. Skill installs, updates, saves, removals and example copies use the same top-center notification, including in dialogs. Voice sample confirmations now disappear automatically too.
- **Why:** A success message should not move the library or obscure the next action indefinitely.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Skills · My voice

## 2026-12-20 — Discover and use Studio’s built-in commands

- **What:** Browse seven groups in Help → Built-in commands. Skills now has just My skills and Discover. In project chat, type `/` instead of using a toolbar button. The menu shows commands on the left and descriptions on the right. You can also ask for a storyboard, playbook help, motions, narration, media, review or export. Agent narration shows the voice and billable lines for approval before synthesis.
- **Why:** Creators can find Studio’s own actions without installing anything. Search, review and delivery are separate tasks, so looking for an asset need not change the film.
- **Breaking:** New skill names cannot reuse a built-in command. Existing copies remain intact.
- **Upgrade:** When names coincide, pick the intended source in the slash menu. Optional video and motion skills remain separate downloads.
- **Refs:** [Built-in commands](docs/prd/built-in-commands.md) · [Task scope](docs/tech/slash-skills.md)

## 2026-12-20 — Align the Skills and My projects grids

- **What:** The first row of skills now starts at the same height as the ungrouped project grid.
- **Why:** Cards shifted upward when switching to Skills.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Home → Skills

## 2026-12-20 — Make skill address examples easier to read

- **What:** Installation examples and descriptions line up in padded rows and stack in narrow dialogs.
- **Why:** Long addresses were cut off and the text touched the border.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Install a skill

## 2026-12-20 — Install official skills when you need them

- **What:** Install, update or uninstall official skills in Skills → Discover or My skills. Select an installed command with `/` and ask the agent to adapt it. Review and save the draft under a different name to keep an independent personal copy.
- **Why:** Official skills can ship independently of Studio, and updates cannot overwrite your personal changes.
- **Breaking:** Shot breakdown, Recreate a video and Extract motion are no longer preinstalled. Studio ignores old bundled plugin copies without deleting them. Previously downloaded commands, personal skills and the always-on Film instructions are unaffected.
- **Upgrade:** Install any missing commands from Discover while online. Installed guides remain available offline. Uninstalling removes the command instead of restoring a bundled version.
- **Refs:** [Skills](docs/tech/skills.md), [Distribution](docs/tech/skill-distribution.md)

## 2026-12-20 — Simplify the Skills toolbar

- **What:** Removed Create a skill and its blank editor. You can still install skills, edit existing ones and save drafts from a conversation.
- **Why:** The rarely used creation flow took space beside search on both tabs.
- **Breaking:** You can no longer write a new skill from scratch in Settings. Existing skills are unchanged.
- **Upgrade:** Nothing. To add a handwritten skill, install its SKILL.md file.
- **Refs:** Skills page

## 2026-12-20 — Keep Film out of the Skills list

- **What:** My skills and Discover no longer list Film. Film creation still works in every project.
- **Why:** Film instructions are always in context, not a command to select.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Skills page

## 2026-12-20 — Open skill details from the whole card

- **What:** Click anywhere on a skill card to open its details. The card replaces the Preview button and shows focus around the whole card instead of the title. Other actions still work independently.
- **Why:** Clicking the status or empty space used to do nothing.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** Skills page

## 2026-12-18 — Windows open in the theme chosen

- **What:** An editor window, or any other, paints in the theme chosen in Settings from its first frame, instead of showing the system's dark theme for a moment before a light one. The chosen theme is also what web pages in the built-in browser and a film's `prefers-color-scheme` see.
- **Why:** Opening an editor flashed dark when the app was set to light on a dark system.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md` (Colour).

## 2026-12-18 — One look for fields, Selects, chips and focus

- **What:** Every text field, Select and field of parts (Install a skill's address, the page search, the composer, the browser's address) shares one look: the page's ground within a hairline, its edge darkening on hover and a cobalt edge with a faint halo in focus. Everything else the keys reach shows one quieter ring, half-strength cobalt hugging the control, in place of the full cobalt ring set apart from it. Fields only read, such as the workspace folder, no longer look editable. Chips on Home, in the motion library, in MCP categories and in voice kinds share one pill, filled on hover.
- **Why:** The same kind of control looked and answered the pointer differently from page to page.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md` (Controls).

## 2026-12-19 — Match loading layouts to their pages

- **What:** Home reserves the actual heading, composer, shortcuts and recent card layout. My projects and Playbooks use their own grids while loading. Editor windows wait for their project identity before rendering Home.
- **Why:** Avoid misplaced placeholders and visible jumps as a window loads.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`.

## 2026-12-18 — Simplify My projects

- **What:** Projects use a grid, grouped by playbook by default. Grouping sits after sorting. A shortcut beside each card's menu opens a separate editor window. Cards no longer repeat the source playbook.
- **Why:** Keep related films together and make opening another window a single click.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`.

## 2026-12-18 — Watch playbook examples once or in full screen

- **What:** Examples stop at the end. Play replays them, and the full-screen button keeps playback controls available. Escape returns to the page.
- **Why:** Watch an example at full size without its music and picture starting over automatically.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/playbook-page.tsx`.

## 2026-12-18 — Pause playbook examples when opening a film

- **What:** Starting or opening a film from a playbook pauses its example immediately, including sound.
- **Why:** The playbook page can stay open behind the editor, and a late preview could start playing there.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/playbook-page.tsx`.

## 2026-12-18 — Put General first in Settings

- **What:** General comes first on Home and in the editor. Tools is now MCP Tools in English.
- **Why:** Make common preferences easier to find and clarify which tools the section manages.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`.

## 2026-12-18 — Lower the Home heading and composer

- **What:** On taller windows, the Home heading and composer sit lower with more space between them.
- **Why:** Balance the space above the heading and below the latest projects.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/styles.css`.

## 2026-12-18 — Widen the Home composer

- **What:** The Home composer now grows to 840px and still fits narrower windows.
- **Why:** Give longer briefs more room before they wrap.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`.

## 2026-12-18 — Simplify the Playbooks toolbar

- **What:** Import now has a text label to the right of search. My playbooks and Discover open without introductory text.
- **Why:** Make importing easier to find and give the cards more room.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`.

## 2026-12-18 — Keep installed playbooks in Discover

- **What:** Discover shows installed site playbooks with an Installed label. Opening one uses its local copy. Search also matches the site ID.
- **Why:** Downloading a playbook made its public listing disappear, even when the catalogue loaded correctly.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`.

## 2026-12-18 — Keep Playbooks on the public site

- **What:** Studio always reads the public playbook listing from openmotion.studio. Desktop tests simulate responses inside their own isolated session.
- **Why:** A leftover test address in a terminal could make every retry contact a stopped local server while the error named the public site.
- **Breaking:** The desktop no longer accepts the OMS_PLAYBOOKS_INDEX environment override.
- **Upgrade:** Restart Studio. Tests can inject a fetch implementation instead of changing the launch environment.
- **Refs:** `apps/desktop/src/main/playbook-catalog.ts`, `apps/desktop/scripts/test-studio.mjs`.

## 2026-12-18 — Retry a catalogue without leaving the page

- **What:** Playbooks, model services and motions retry temporary connection failures, refresh when back online and offer **Retry** immediately after a failure. The last successful lists stay visible. The public playbook list also survives a restart. Local diagnostics record the result and preferred proxy type without addresses or credentials.
- **Why:** A short connection refusal could leave the page showing an error even after the connection recovered.
- **Breaking:** None.
- **Upgrade:** Nothing. Browsing a previously loaded playbook list offline does not download the playbooks.
- **Refs:** `apps/desktop/src/main/web-catalog.ts`, `docs/tech/playbook-files.md`, `docs/tech/model-services.md`.

## 2026-12-18 — Studio requests follow the system proxy

- **What:** Playbooks, motion downloads, model services, remote MCP connections, fonts, media, skills and GitHub imports use the computer's network settings without sharing the browser's sign-in cookies. Local agents still manage their own connections.
- **Why:** A catalogue could fail to load even when the same site opened in the browser.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/network.ts`.

## 2026-12-18 — Settings no longer loses an added agent, a key-less save or a microphone error

- **What:** An agent added from **Add an assistant** opens on its page and joins the list at once (it showed "No coding
  agents available" until the Studio restarted). A model service is not saved without its key, and a voice cannot list
  its voices before one is pasted. **Check now** on an agent's page says what it found. A microphone that cannot be
  opened says so under Measure the room. A key a service refuses is explained in Chinese too, and messages that
  pointed to Models, Voices or Providers now name the Settings section they mean. An MCP server is removed at the foot
  of its page, says in words what it still needs, and asks before its unsaved edits are left; saved before its tools
  were listed, it stays open and lists them. A field left empty is said under it in the app's language, not in the
  browser's bubble. A voice's and a model service's page carry its mark and state, and Add an assistant shows its
  services three to a row.
- **Why:** Walking every Settings page end to end found these; each left the person without feedback or with a
  service that could not run.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/settings.tsx`, `apps/desktop/src/main/workspace.ts`

## 2026-12-18 — Settings is five sections by what you come to do

- **What:** Settings is Assistants, Voice, Tools, Skills and General, kept open at the foot of Home's sidebar.
  Assistants lists the coding agents on this computer and the model services together, and **Add an assistant** adds
  either. Voice Services is now Voice, with **Add a voice service**; MCP Servers is now Tools; Skills is a page of its
  own. The Plugins page is gone: a plugin is added from its list and removed at the foot of its page with **Remove from
  the Studio**, which leaves the program on your computer installed. Esc or Cmd/Ctrl+[ goes back from a service's page
  to its list, which keeps where you had scrolled.
- **Why:** An agent or a voice had two entries, its list and a Plugins tab, and "Uninstall" read as removing the
  program from the computer.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [ADR 0067](docs/adr/0067-settings-is-organised-by-what-the-person-comes-to-do.md)

## 2026-12-18 — Home and Settings say what to do next and how it went

- **What:** Home's prompt is narrower and grows with your words; with no assistant set up, a strip inside it offers the
  next step (use the coding agent found, add an API key, or use a coding agent) instead of a lone button and a grey
  line; with films, the title sits near the top and the recent row is bounded; the version left Home's header. In
  Settings every page has the same title, each service, agent and plugin shows its state as a coloured tag, adding a
  model service starts with nothing chosen and saving a key tests it at once and shows the result under the form, a
  coding agent not ready yet is three steps and is checked again when you come back to the window, General no longer
  says "Settings saved." and hides launch at login where it cannot work, Voice Services lists the services first, the
  editor's Settings rail has icons, and a switch that is off is visible in both themes.
- **Why:** People could not tell from Home or Settings what was missing, what to do about it, or whether what they did
  worked.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [docs/design.md](docs/design.md)

## 2026-12-18 — The conversation keeps every picture whole; agents are sent smaller ones

- **What:** Every picture in the conversation — a still, a reference's contact sheet, a page's screenshot, a marked
  frame, a picture one of your MCP servers answered with, and one an agent generated — is kept whole in the project's
  `.oms/pictures/` and shown at its full size, for Codex and the ACP agents as well as Claude Code and the built-in
  agent. What an agent is sent is at most 1024 px wide (1536 high) as JPEG, never enlarged; a small box you mark is
  also sent up close beside its frame. Every agent can look at a picture in the project through the Studio, fitted the
  same way, and is told to rather than open the file whole.
- **Why:** An agent of yours keeps every picture it is sent in each request after; conversations of tens of MB broke
  off again and again on a slow network, while the panel kept few of the pictures at all.
- **Breaking:** `.oms/agent.json` names a new picture by its address in `.oms/pictures/`, not its bytes; a release
  before this one shows such a picture as missing. A picture an earlier release kept inline is still shown.
- **Upgrade:** Nothing. To lighten a conversation that already holds many pictures, compress it, or reset it.
- **Refs:** [ADR 0066](docs/adr/0066-the-conversation-keeps-every-picture-the-agent-is-sent-what-it-needs.md)

## 2026-12-17 — A new film talks to the agent you last chose

- **What:** A new project, whether made from Home's prompt, a playbook or an empty start, talks to the agent you last
  chose in a project or under Home's prompt, while it can still run; before, an empty start or a playbook always began
  on the built-in agent, and Home's prompt on the built-in agent whenever a model service was set up. The agent menu
  now opens over the stage, 300px wide, so a narrow assistant panel never cuts it off; a long model list is grouped by
  maker, a coding agent's default model is tagged, a service's own models are listed family by family with the newest
  and largest first, and effort is a track of steps. Home and the editor no longer wait on "Finding the agent…" or an
  agent's model list each time they open: they show what was found last, across windows and, for Codex's and ACP
  agents' models, across launches, while it is checked again behind them. While an agent works, the status line says when
  Codex reconnects to its model after a reply broke off, instead of "Thinking" alone.
- **Why:** People who work with one coding agent had to switch to it in every new project, and every window waited
  seconds while each agent was asked its version, its sign-in and its models.
- **Breaking:** None.
- **Upgrade:** Nothing: `settings.json` gains `lastAgent` the first time you choose an agent, and keeps Codex's models
  beside the ACP agents' in `agentModels`.
- **Refs:** `main/workspace.ts` (`newProjectAgent`), `main/providers.ts` (`lastAgent`), `docs/tech/agent-harness.md`.

## 2026-12-17 — Your own skills, named with / in a message

- **What:** Plugins → Skills keeps your own skills, a `SKILL.md` each in `~/.oms/skills/`: Create a skill says how to have a film's agent
  keep what was learnt there as one (or write it yourself); edit one, install
  one by pasting what follows `npx skills add` (`owner/repo`, `owner/repo@skill` or a GitHub link: the Studio
  downloads it, choosing among a repository's skills), from the skills your other agents keep (`~/.agents/skills`,
  `~/.claude/skills`, `~/.codex/skills`), or from a folder, a downloaded `.md` file or a `.skill`/`.zip` file (shown
  whole before anything is written), or uninstall it to the trash. Typing `/` in a message names a skill for the conversation, as a chip above the composer, at most three; every agent,
  built-in or your own, is given its text in your message, and again only when it may have lost it. An agent can draft
  a skill on a card, which you open and save.
- **Why:** Knowledge reused across films (brand rules, a way of explaining a subject, how to use a tool) had nowhere
  to live, and a skill the agent chose for itself would be confused with a playbook; naming it keeps it the person's
  choice (ADR 0065).
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [ADR 0065](docs/adr/0065-a-skill-is-used-only-when-the-person-names-it.md),
  [skills](docs/tech/skills.md)

## 2026-12-17 — OpenMotionStudio v0.4.0

- **What:** A release with everything since v0.3.0. Playbooks (制作手册): a film starts from one, built in, your own or
  from openmotion.studio, learns its rules as you work and is shared as `.omp`; a film file (`.oms`) carries its
  playbook. Your own voice: record a film's lines with a prompter, clean takes, clone your voice and fill the lines you
  did not record. The agents: the person's own MCP servers and recommended ones, the built-in agent runs commands in a
  sandbox and browses the web in the Studio's browser, which Claude Code, Codex and ACP agents drive too; agents read
  a GitHub repository whole, show their plans and context, reply in your language, and ask leave the same way, for a
  command or for the session. Blender scenes and `.glb` models in a film. A film's own title, proposed by its agent.
  Home's prompt with files and options. The export: the agent can export the MP4, an export draws its clips from
  copies made to seek in and draws again what a crashed GPU process left, its dialog shows each step, the frames and
  the time left, and saving a film file shows its progress too. Installers for macOS (Apple silicon and Intel),
  Windows (x64) and Linux (x64 and ARM64 AppImages) are on GitHub Releases.
- **Why:** These changes reached `main` after v0.3.0, and the people using a release had none of them; a minor version
  because they add features and change files the Studio keeps, and the one `oms` 0.4.0 shares (ADR 0064).
- **Breaking:** A project's Studio state is in `.oms/`, no longer `.motion-studio/`, which is left where it is and not
  read. Templates are now playbooks: `~/.oms/templates/`, `.omt` files and a project's `.oms/template.json` are no
  longer read. Past conversations can no longer be opened. Rename… no longer renames a film's folder. The entries
  below dated 2026-12-02 to 2026-12-17 say each in full.
- **Upgrade:** Install v0.4.0 over v0.3.0, or let the app download it and restart. To keep a project's conversation and
  History, rename its `.motion-studio/` to `.oms/` before opening it. Update `oms` to 0.4.0 to work on the same
  projects from a terminal.
- **Refs:** `apps/desktop/package.json`, [ADR 0064](docs/adr/0064-the-studio-and-oms-share-a-minor-version.md), the
  entries below dated after 2026-12-02.

## 2026-12-17 — oms 0.4.0

- **What:** `@motionhub/oms` 0.4.0 on npm, the oms of Studio v0.4.0: playbooks (`oms playbook`), a film in your own
  voice (`oms voice --recording` and `--clips` cleaning takes, `oms check` naming lines still to record), `.oms/` as a
  project's state, `oms render` drawing clips from cached copies made to seek in
  (`~/.cache/oms/seek/`) and drawing again what a crashed GPU process left, an export to a name holding a `#`, and
  `oms pack` gzipping off the main thread.
- **Why:** oms carries the Studio's engine and file formats, so it moves to the Studio's minor version with them; from
  now on oms x.y and Studio x.y work on the same projects (ADR 0064).
- **Breaking:** As Studio v0.4.0's: `.motion-studio/` and templates (`oms template`) are no longer read; `oms voice
  --recording` and `--clips` cut each line's ends and pauses and write `.oms/takes/`.
- **Upgrade:** `npm install -g @motionhub/oms@latest`, then run `oms install claude` or `oms install codex` again for
  the new skill.
- **Refs:** `apps/cli/package.json`, [publishing oms](docs/ops/publishing-oms.md), the entries below dated after
  2026-11-30.

## 2026-12-17 — The Studio and oms share their minor version

- **What:** Studio and `oms` versions agree on their major and minor parts: Studio 0.4.x and oms 0.4.x use the same
  engine and file formats and are released together from one commit, each under its own tag (`v0.4.0`,
  `oms-v0.4.0`); a patch is each one's own.
- **Why:** Which oms made films a Studio could open was not written anywhere; oms was at 0.3.2 beside Studio 0.3.0.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0064](docs/adr/0064-the-studio-and-oms-share-a-minor-version.md), [publishing oms](docs/ops/publishing-oms.md)

## 2026-12-17 — Antigravity's questions show as cards, and its calls to the Studio by their names

- **What:** A question Antigravity CLI puts with `ask_person` shows as the question card, with its answers to choose, as every other agent's does; its calls to the Studio's tools are named and marked in its work as the built-in agent's are ("Asking you", "Checking the film") instead of `Running MCP Tool …`.
- **Why:** Antigravity runs the Studio's tools as commands of its own whose input the Studio does not see, so its question was a bare step and the person did not know where to answer.
- **Breaking:** None.
- **Upgrade:** Nothing. A question asked before keeps its bare step.
- **Refs:** `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/shared/api.ts`, [Architecture](docs/tech/architecture.md)

## 2026-12-17 — A playbook keeps every file its films' build needs, left out or not

- **What:** Saving a film as a playbook keeps every file `film.tsx`'s build reaches through its imports, whatever the draft left out: a file the agent did not keep is kept, and a folder it left to each film that holds one (the film's fonts, say) is kept rather than left. Only a file no playbook can keep, such as footage too large, still refuses the save.
- **Why:** An agent's draft that left `media/fonts` to each film while `film.tsx` imported its fonts could not be saved, and the refusal asked the person to tick files the panel did not list.
- **Breaking:** None.
- **Upgrade:** Nothing: a draft refused before saves now from its card.
- **Refs:** `apps/desktop/src/main/playbooks.ts`, [Playbook files](docs/tech/playbook-files.md)

## 2026-12-16 — Saving a film file shows its progress, and no longer holds the Studio still

- **What:** Saving the project as a film file (.oms) shows the export's dialog with its own steps (reading the
  project's files, compressing them, writing the file), the files read of all, how many it holds and their size, the
  file's size and any dot-folders left out at its end; it can be cancelled. The compression runs a piece at a time
  off the main process's thread, with the same bytes as before; `oms pack` packs the same way.
- **Why:** A project with clips is hundreds of megabytes, which took seconds to compress in one call that held the
  whole Studio still, with nothing on screen to say so.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/oms-file.ts`, `apps/desktop/src/renderer/src/export-dialog.tsx`, [Design](docs/design.md)

## 2026-12-16 — Export a film whose file name holds a #

- **What:** An export into a file whose name holds a `#` (as "Weekly #3") joins its segments; `oms render` too.
- **Why:** ffmpeg read the segments' names in its list as URLs against the list's path, which a `#` cut short, so a
  film drawn whole failed at its last minute with "No such file or directory".
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/film/capture.ts`

## 2026-12-16 — The export's dialog says where it saves, the picture, the sound and the file's size

- **What:** Above its steps, the export's dialog lists where the MP4 is saved, the picture (size, frame rate, length,
  H.264 MP4), the sound's preset, and the file's size once it is written.
- **Why:** The dialog said how the export went but not what it was making, nor where.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/export-dialog.tsx`, [Design](docs/design.md)

## 2026-12-16 — An export shows each of its steps, and the time left, in a dialog of its own

- **What:** Once the file is chosen, an export, the person's or the agent's, opens a dialog over the whole window
  that only Cancel closes while it runs: its steps (the check, the clips, starting the renderers, drawing the frames,
  joining, the sound) each with what it took, the frames drawn, their rate and how many Chromes draw them, the time
  left reckoned from that rate, and any segment drawn again after a GPU crash. At its end it says the file and what drew
  it, or why it stopped, with Show in folder. `main.log` keeps each export's steps and times.
- **Why:** An export of a film with clips takes minutes; a percentage on the bar said neither what it was doing nor how
  long it would take, and the window could be changed under it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/export-dialog.tsx`, `apps/desktop/src/main/film/capture.ts`,
  [Architecture](docs/tech/architecture.md), [Design](docs/design.md)

## 2026-12-16 — Save a film as a playbook in one click, and only one its films can build from

- **What:** Save as a playbook sends its request to the agent at once. The drafted playbook's card shows its name to change, one line of what it holds and **Save the playbook**; **Read it first…** opens the draft with each chapter folded and drawn as text, editable on demand, and Save held at its foot. The draft keeps the media its kept code imports, and saving builds the playbook's files as a new film first: one whose films would not build is refused, naming what it imports and does not keep, and nothing is written. A saved draft's card now says it was saved; it used to stay as it was until the project was opened again.
- **Why:** Saving meant scrolling through every chapter as a raw field to reach Save, after sending a message the menu only typed; and a playbook could leave out pictures its code imports, so every film started from it failed to build.
- **Breaking:** None. A playbook saved before that leaves out media its code imports still starts films that do not build: save the film as a playbook again, under another name, and remove the old one from My playbooks.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/playbooks.ts`, `apps/desktop/src/renderer/src/playbook-draft.tsx`, [Playbook files](docs/tech/playbook-files.md)

## 2026-12-16 — Export without waiting on its check, the sound's loudness folded away

- **What:** Export MP4's dialog offers Choose where to save at once: the check runs beside it, an export started meanwhile checks the film while the save dialog is open, and one of a build already checked clean is not checked again; only a check that found an error holds it back. The sound's loudness (As mixed, web, speech, broadcast) is one folded line opening onto the app's own select instead of a native one.
- **Why:** The person waited on a check before they could even choose where to save, and then the export checked the film again; the loudness presets, which most never change, stood in front of everyone.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/export-dialog.tsx`, `apps/desktop/src/main/workspace.ts`, [Architecture](docs/tech/architecture.md), [Design](docs/design.md)

## 2026-12-16 — An export draws again what a crashed GPU process left untrusted

- **What:** When Chrome's GPU process crashes during an export, the Studio and `oms render` close that Chrome, open a
  new one and draw the segment it was on again from its start (at most 3000 frames), up to three times; only then does
  the export fail, saying so. The progress holds where it was while the segment is drawn again. The check drawn
  before an export does the same for the frame it was on, and a seek that failed for the crash now says it was the
  GPU, not a clip that did not reach its frame.
- **Why:** On some graphics drivers (an Intel Arc on Windows here) a film showing many clips at once crashed the GPU
  process in about one export in three; each such export failed and had to be started again by hand.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/film/capture.ts` (`exportFrames`), `apps/desktop/src/main/film/review.ts`,
  `docs/tech/architecture.md`

## 2026-12-16 — An export draws its clips from copies it can seek in quickly

- **What:** Before an export draws, the Studio makes a copy of each video clip in the film with a key frame every 12
  frames, kept in `.oms/build/seek/` and made once per clip; the export's Chromes decode the clips from those copies.
  The first export of a film with clips spends its first tenth of progress making them. `oms render` makes them too,
  into `~/.cache/oms/seek/`, where one unused for a week is removed.
- **Why:** A clip as recorded has a key frame every few seconds, and an export seeks to each of its frames, decoding
  from the key frame before it: a five-minute film with nine clips took 26 minutes, and now about 6½ (10 the first
  time, its copies made).
- **Breaking:** None.
- **Upgrade:** Nothing. The copies take about as much room as the clips themselves; deleting `.oms/build/seek/` (or
  oms's `~/.cache/oms/seek/`) frees it, and the next export makes them again.
- **Refs:** [ADR 0063](docs/adr/0063-an-export-seeks-in-copies-of-its-clips.md)

## 2026-12-16 — The agent exports the MP4, and a turn's work and changes read at a glance

- **What:** Every agent can export the film when the person asks: `export_film` writes the MP4 into the project folder under the film's title, never over a file there, with its progress in the editor's bar, and stops if the turn ends. A turn's changes are one line ("Changed 3 scenes · 5 layers · 12 lines") that opens onto their pills; each finished step in a turn's work is marked by what its tool does instead of a tick and says it in words (every Studio tool, and the built-in browser's steps in Chinese too), the turn's line counting a step it has no words for instead of naming its tool, and an agent's empty text between two calls no longer leaves a gap. The references and marks waiting for the next message are one line each, a mark's note taking the rest of the line.
- **Why:** The person had to export by hand after asking the agent to; the list of changes after a long turn was longer than anyone reads; a column of ticks said nothing about what each step did.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/renderer/src/assistant.tsx`, [Architecture](docs/tech/architecture.md), [Design](docs/design.md)

## 2026-12-16 — Home shows each open film's state on its card

- **What:** Home's line counting the tasks that need the person and those running, which opened to a row per task, is gone. Continue creating puts the films open in an editor first (one that needs the person, then one at work, then one only open) and shows every open one even past its four; each card carries its state: Needs you, Working with its progress, or Editing, and its caption says what the task is doing.
- **Why:** The line said how many tasks there were but not which film each was, and had to be opened to find out; the card is where the person looks for the film anyway.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, [Design](docs/design.md)

## 2026-12-16 — Home's prompt takes files, a length, frame and language, and any agent's model

- **What:** Home's prompt is laid out as the editor's composer. Files (images, fonts and sounds, up to eight) go with the words and are copied into the new film's `media/`; the film's length, frame and language can each be picked and go as a line of the first message; the agent chip and menu are the editor's, so a coding agent's model and effort, or a model service's model, are chosen on Home. A coding agent's model is chosen by name: its menu and Models no longer offer the agent's own default, and an agent with none chosen asks for one on its menu line. Its three starts are a knowledge explainer, a product launch and a financial analysis, each by its mark, filling the field with a sentence whose `[blanks]` hold examples, marked and gone through with Tab: one left as it was goes as its example, so a start runs untouched. **Start with an empty film** makes a film with its starter scene and asks nothing. The first message now goes by itself once the film is ready, also in a development build, where it used to wait in the composer.
- **Why:** A film starts from more than a sentence, and the person should not have to set it up again in the editor, or send the same words twice.
- **Breaking:** None.
- **Upgrade:** Nothing. An agent left on its own default keeps running on it until a model is chosen.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/main/index.ts`, [Design](docs/design.md)

## 2026-12-16 — A clip shown many times at once is decoded once in an export

- **What:** In a still and in each frame of an export, every `<Video>` showing the same clip shares one decoder: those at the same time share one seek and one decode, and each copies the frame into its own picture.
- **Why:** A film with a wall of tiles repeating a few clips decoded some thirty clips at every frame in each of an export's Chromes, which crashed the GPU's video decoder or let a clip's seek run out of time: the film could not be exported.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/preview/footage.tsx`, [Architecture](docs/tech/architecture.md)

## 2026-12-16 — An export whose GPU crashed fails instead of writing a frozen film

- **What:** When the GPU process of a Chrome drawing an export crashes, the export stops and says so, rather than writing every frame after as the last one drawn. A clip is read from disk only in the part the drawing Chrome asks for, not whole for each part.
- **Why:** A film playing a wall of some thirty clips at once crashed the GPU's video decoder on an Intel Arc: one export ended without an error, its film frozen from half a minute in.
- **Breaking:** None.
- **Upgrade:** Nothing. A film that plays many clips at once can still fail to export on such a machine; it now says why.
- **Refs:** `apps/desktop/src/main/film/chrome.ts`, `apps/desktop/src/main/film/serve.ts`

## 2026-12-16 — The title goes into the MP4, and a built-in playbook's film is dated

- **What:** An exported MP4 carries the film's title as its `title` tag. A playbook's earlier films are listed by their titles, and a playbook an agent drafts from a film is named for its title unless the agent names it. A film made from a built-in playbook is now in a folder named for the playbook and the day (`Kinetic type 2026-12-16`), as an episode of one of My playbooks already was, rather than `Kinetic type 2`.
- **Why:** The title is the film's name wherever the Studio names it; a dated folder tells two films from one playbook apart where the title does not yet.
- **Breaking:** None: folders already made keep their names.
- **Upgrade:** Nothing.
- **Refs:** [Film titles](docs/prd/film-titles.md), `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/main/playbooks.ts`

## 2026-12-16 — Every agent proposes the film's title on a card

- **What:** The built-in agent, Claude Code, Codex and ACP agents have `propose_title`: one to three titles on a card in the conversation, to use as they are or edited, or to decline with Not now; the card waits without stopping the agent, and a title used from it can be changed back there. Each message tells the agent the film's title and what the person did about it. The film skill now has agents write the title themselves only when the person gives its words or asks them to choose.
- **Why:** A film's name settles while it is made, and the agent often has the right one before the person thinks of it; the name is still the person's to choose.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [Film titles](docs/prd/film-titles.md), `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/plan.tsx`, `plugins/skill/film/SKILL.md`

## 2026-12-16 — A film has a title of its own, apart from its folder

- **What:** The Studio shows each film by its title, the first `# ` heading of its `film.md`, on Home, in the window and in the project's menu, and names the export and the film file after it; a film without one goes by its folder's name. Rename… in the project's menu now changes the title (written into `film.md` and kept in History), and Rename folder… renames the folder as Rename… did. When an agent's turn changes the title, the conversation says so with Change back.
- **Why:** A film's name settles in the conversation, while its folder is named once from the first brief; renaming a folder moves every path the agent and the preview hold.
- **Breaking:** Rename… no longer renames the folder: use Rename folder…. A film whose agent wrote a `film.md` already shows the title it wrote there.
- **Upgrade:** Nothing. To keep showing a film by its folder's name, empty its title with Rename….
- **Refs:** [Film titles](docs/prd/film-titles.md), `apps/desktop/src/main/project.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/project-view.tsx`

## 2026-12-16 — A window reloaded mid-task takes up the export or the agent's turn still running

- **What:** The Studio tells the window when an export ends, however it ended, and the progress button goes then. A conversation opened while the agent's turn still runs shows it running, with its open approval cards still to answer and Stop at hand.
- **Why:** A window reloaded during a task (or drawn again by `pnpm dev`) kept showing "Exporting 100%" after the video was written, or showed a waiting approval as "Not answered: the turn ended" while the turn waited on it, and refused every new message.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/assistant.tsx`

## 2026-12-16 — Pointing at a playing film with Pick or Region pauses it

- **What:** With Pick or Region on, a click or a drag on the picture while the film plays pauses it first, so the mark is made on the frame that was pointed at. Turning either on already paused it.
- **Why:** Played on with a tool on, the film kept moving under a pick or a region being drawn.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/preview.tsx`

## 2026-12-15 — The time and a copy under each of your messages, and screenshots pasted into the message box

- **What:** Under each message the person sends, the conversation shows when it was sent and a copy icon. Ctrl+V in the message box takes files copied from the computer, and a screenshot on the clipboard, into the next message, as Import files does; a screenshot is kept in the project as `media/pasted-<date>-<time>.png`.
- **Why:** A message's time and its words to reuse were out of reach, and a screenshot had to be saved to a file before it could be sent.
- **Breaking:** None: a message an earlier release kept shows no time.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/main/assets.ts`, [The assistant panel](docs/tech/assistant-panel.md)

## 2026-12-15 — Every agent's “for this session” means the same, and says what it allows

- **What:** Every card that asks leave for an agent, the built-in one, Claude Code, Codex or an ACP agent, offers Allow once, what it allows for this session under its arrow, and Deny: all commands, changes outside the project, one tool, downloads from one site, one site in the browser, or cloning repositories. The Studio keeps the answer and asks no more until the project closes or its agent changes or is reset; the agent is told only yes or no. Downloads and clones, asked each time before, can now be allowed for the session.
- **Why:** The same words meant different things on each card: Codex kept “for this session” for one exact command, so every other command asked again under a card already allowed for the session.
- **Breaking:** The built-in agent no longer allows the network for one program for the session; its card allows every command. A plugin's `sessionApprovals` is no longer read.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0062](docs/adr/0062-every-agent-asks-leave-the-same-way.md), `apps/desktop/src/main/approvals.ts`

## 2026-12-15 — Scrolling up a conversation goes on into its earlier turns

- **What:** The assistant panel draws the last three turns whole and folds the rest; scrolled to its top, it now brings the earlier turns in above and keeps what was in view where it was, so scrolling goes on up to the first message. The fold is a button that reads as one, and says "Show 7 earlier turns" in each language.
- **Why:** At the top of a long conversation the fold was a line of quiet text, so scrolling seemed to stop short of the earlier turns.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, [The assistant panel](docs/tech/assistant-panel.md)

## 2026-12-15 — Play at a film's end plays it again from the start

- **What:** With the film stopped at its last frame, Play (or K) starts it again from its first frame, instead of doing nothing.
- **Why:** A film that had played to its end could only be played again by first dragging back to its start.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/preview.tsx`

## 2026-12-15 — Agents reply in the language you write to them in

- **What:** Every agent replies in the language of your latest message, and switches when you do; only a message with no words to tell it by (a picture, a file, a pointer) is answered in the Studio's language. Until now every reply was asked for in the Studio's language, whatever you wrote in. A film's own words still stay in the film's language.
- **Why:** With the Studio in English and messages written in Chinese, agents answered in one language or the other from turn to turn.
- **Breaking:** None.
- **Upgrade:** Nothing. To have replies in one language, write to the agent in it.
- **Refs:** `apps/desktop/src/main/film/film.ts` (`replyLanguage`)

## 2026-12-15 — Tables in the agent's replies

- **What:** A table an agent writes in its reply (or a motion's MOTION.md holds) is drawn as a table: its headings on a quiet ground, ruled rows, each column aligned as its row of dashes says, and code, bold, italic and links in its cells. A table wider than the panel scrolls sideways on its own.
- **Why:** A table showed as its source, every row run together on one line.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/markdown.tsx`

## 2026-12-15 — Claude Code, Codex and ACP agents drive the Studio's browser

- **What:** The built-in browser's tools (`browse_open`, `browse_snapshot`, `browse_act`, `browse_edit`, `browse_shot`, `browse_take`, `browse_tab`, `browse_record`) reach Claude Code, Codex and ACP agents through the Studio's tools, as they reached the built-in agent: in a project open in a window, a site the person has not allowed asked on the same card, and a page they signed in to in the Studio's browser read as they see it.
- **Why:** A person who signed in to a site in the Studio's browser found that their own coding agent could not use it, and starting a new session did not help.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [The built-in browser](docs/tech/built-in-browser.md), [ADR 0051](docs/adr/0051-the-agent-browses-in-a-view-of-the-studios-own.md), `apps/desktop/src/main/agent/studio-mcp.ts`

## 2026-12-15 — ↑ in the message box goes to the start before the last message

- **What:** In the assistant's message box, ↑ on the first line first moves to the start of the text, and only from there brings back the message sent before; ↓ on the last line first moves to the end, and only from there comes forward. A message brought back by ↑ puts the caret at its start, so pressing ↑ again keeps going back.
- **Why:** ↑ replaced a message being written with an old one when the person only meant to move to its start.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, [Design](docs/design.md)

## 2026-12-15 — Claude Code's commands can be allowed for the whole session

- **What:** When Claude Code asks to run a command outside its sandbox (on Windows, every command it does not judge read-only), the card offers "Allow all for this session" under the arrow beside Allow once. Once chosen, its commands run without a card until the project closes or the agent changes or is reset; an edit outside the project and other tools are still asked. On every agent's approval card the answers keep to one row with allowing as the main button instead of Deny: Allow once is the button's face, and allowing for the session is under its arrow.
- **Why:** A task that runs many commands stopped at a card for each, most of all on Windows, where Claude Code has no sandbox.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0061](docs/adr/0061-claude-code-may-run-every-command-for-the-session.md), `apps/desktop/src/main/agent/claude.ts`

## 2026-12-15 — GitHub's MCP server can change GitHub, asking first

- **What:** The recommended GitHub MCP server connects to GitHub's full tools (`https://api.githubcopilot.com/mcp/`) instead of its read-only ones: an agent can open and comment on issues and pull requests, push files, create a branch or merge, and each tool that changes GitHub asks on the approval card by default; reading tools still run unasked. Its Settings steps say which token permissions allow which changes.
- **Why:** An agent working on a project should be able to file what it finds and propose its changes on GitHub, with the person deciding each one.
- **Breaking:** None.
- **Upgrade:** Nothing for reading. A token with read access only still reads, and a change it is not allowed fails at GitHub; give the token write access to Contents, Issues or Pull requests for the repositories where the agent may change them, and set a tool to off in the server's form to keep it from agents.
- **Refs:** [MCP servers](docs/tech/mcp-servers.md), `plugins/mcp/github/oms.json`

## 2026-12-15 — Agents read a GitHub repository whole

- **What:** An agent can clone a GitHub repository to read, with the new `get_repository` tool: one commit deep, into `.oms/repos/github.com/<owner>/<name>/` in the project, where agents read and search it and nothing writes it, and a film cannot import it. The first clone of a repository is asked on a card with its size; a private one is read with the token given to GitHub in Settings → MCP servers.
- **Why:** A film about a software project needs the project read as a whole, which a file at a time through GitHub's MCP server and a shell with no network or credentials could not do.
- **Breaking:** None.
- **Upgrade:** Nothing. To clone private repositories, give GitHub's MCP server a token with read access to them.
- **Refs:** [ADR 0060](docs/adr/0060-the-studio-clones-a-repository-for-the-agent-to-read.md), `apps/desktop/src/main/repositories.ts`

## 2026-12-15 — A filled line is tagged AI; filling offers the clone that filled the film last

- **What:** In the Voice view of a film in your own voice, a line said by your clone carries an AI tag beside Filled, and the head counts the lines filled by AI apart from those recorded (they were counted as recorded). Fill with your clone first offers the clone that last filled the film, before My voice's default.
- **Why:** An export holding a fill is labelled as AI speech, so the lines that cause it should be plain to see; and filling again should keep the voice the film already speaks in.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [your own voice](docs/prd/your-own-voice.md), `apps/desktop/src/renderer/src/voice-view.tsx`

## 2026-12-14 — Fill one line with your clone

- **What:** In the Voice view of a film in your own voice, each line with no usable take has a Fill button, and F fills the line chosen, with the clone chosen in Fill with your clone; Fill N lines still fills them all.
- **Why:** A person who records most lines can have the clone say just the one they cannot, without paying for the rest.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [your own voice](docs/prd/your-own-voice.md), `apps/desktop/src/renderer/src/voice-view.tsx`

## 2026-12-14 — oms check names the lines still to record

- **What:** On a film in your own voice (`voice="recording:…"`), `oms check` warns of the lines not yet recorded, those reworded since their take and those a clone filled, from the project's takes, where it said they were "not yet spoken" and to run `oms voice`. The agent's `check` names the same three from the takes too, and now tells reworded and filled lines apart.
- **Why:** A film narrated by its maker should be checked for its missing recordings outside the Studio as well.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/recording.ts`, `apps/cli/worker.ts`

## 2026-12-14 — A clone deleted at its provider is marked so

- **What:** When a clone fails to speak (Hear, voicing, a fill) and its provider no longer lists it, My voice marks it "No longer at its provider", the error says so, and it can be removed; a film whose fill was that clone asks for another. A clone not yet heard, or a provider whose list cannot be read, is left as it was.
- **Why:** A clone deleted in the provider's own console stayed listed as usable, and each use failed with only the provider's error.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/my-voice.ts`, `apps/desktop/src/main/workspace.ts`

## 2026-12-14 — An export with AI speech says so in its metadata

- **What:** An MP4 whose narration holds speech a voice service said or a clone filled carries an AI-content label in its metadata: a comment naming the services, and China's GB 45438-2025 implicit label as an `AIGC` field. A narration wholly your own recording carries none. `oms render` writes the same. Other metadata the film's media carried no longer reaches the export. The Remotion export's README says a Remotion render carries no label.
- **Why:** Labelling rules in China and the EU ask for a machine-readable mark on synthetic audio; it costs a viewer nothing.
- **Breaking:** An export no longer carries metadata from the film's media, and an AI-voiced export now has these two fields.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0059](docs/adr/0059-an-export-with-synthesized-speech-is-labelled-in-its-metadata.md), `apps/desktop/src/main/film/capture.ts`

## 2026-12-14 — Your clone fills the lines you did not record

- **What:** In a film you narrate yourself, the Voice view's Fill card (and Voice the film, and the agent's `voice_lines`) has a clone of your voice say the lines with no take of their words; each is marked Filled, and a take you record later replaces it. A recorded line is never filled over. `.oms/voice.json` keeps the clone that fills; a fill's clip in `voice/` names it as `by`. `check` names the lines not yet recorded or reworded, and the film skill asks before rewording a recorded line.
- **Why:** A person who reworded two lines, or never recorded some, should hear their own voice say them without a re-record.
- **Breaking:** `voice_lines` on a film whose voice is `recording:…` now fills with the person's clone, or says how to get one, where before it refused.
- **Upgrade:** Nothing.
- **Refs:** [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/recording.ts`, `apps/desktop/src/renderer/src/voice-view.tsx`

## 2026-12-14 — Clone your own voice in Settings, with your consent kept

- **What:** Voice Services gains Clone a voice: choose MiniMax or ElevenLabs (each saying what a clone costs), whose voice it is, tick the consent, read the passage (opening with that consent) or choose a recording, see what leaves the computer, clone, hear it and keep it. The clone joins My voice; a MiniMax clone not yet heard says when MiniMax drops it, and Forget deletes a clone at its provider. Samples are kept in the app's data (`my-voice/` in userData), each to hear, save a copy of or delete, and Delete everything about my voice forgets every clone and deletes every sample.
- **Why:** A person who narrates in their own voice can have the lines they did not record said in it, and only they can make a clone, after a consent the Studio keeps.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0058](docs/adr/0058-a-voice-is-cloned-only-by-the-person-after-their-consent.md), [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/my-voice.ts`, `apps/desktop/src/renderer/src/my-voice.tsx`

## 2026-12-14 — The MiniMax and ElevenLabs plugins can clone a voice, and MiniMax lists your clones

- **What:** The voice plugin protocol gains the capability `clone` (`clone` and `forget`, and a manifest's `cloning`, what a clone costs and needs). MiniMax 1.3.0 and ElevenLabs 1.2.0 implement it, and MiniMax's voice list now shows the account's clones first, beside its system voices. The Studio's own clone flow comes next.
- **Why:** Cloning the person's own voice is a step of [your own voice](docs/prd/your-own-voice.md); each provider's calls belong in its plugin.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [plugins](docs/tech/plugins.md), `plugins/voice/minimax/index.ts`, `plugins/voice/elevenlabs/index.ts`

## 2026-12-14 — My voice keeps the voices you use, and the agent offers them first

- **What:** Settings' Voice Services opens with My voice: your recording (kept from its first take), the AI voices you star from a provider's page or the Voice view's picker, each with a note ("product") and Hear, one the default a film with no voice is offered, and the Microphone card. The agent's `list_voices` lists My voice first with its notes. A take a provider transcribes is now counted in the project's usage.
- **Why:** A person who narrates with a few voices of their own should not search a provider's hundreds each time, and the agent should know which "my product voice" is.
- **Breaking:** `settings.json` no longer keeps a chosen voice beside each provider (`voices.<provider>.voiceId`); it is moved into `myVoices` (the first, in the plugins' order, the default). A Studio of an earlier version no longer sees each provider's chosen voice.
- **Upgrade:** Nothing: the voices are moved when the Studio first reads the file, and written so at its next save.
- **Refs:** [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/providers.ts`, `apps/desktop/src/renderer/src/my-voice.tsx`

## 2026-12-14 — A recording or clips made elsewhere are imported as takes and cleaned

- **What:** Made elsewhere in the Voice view imports a recording of the film's lines read in turn (transcribed by the person's first voice provider that transcribes, matched to the lines, kept whole in `.oms/takes/`) or a folder of clips one a line, each named by its line's id. Each line becomes a take, cleaned as a recorded one is and opened, put back or replaced in the same way. A line not heard in the recording, or with no clip, keeps what it had and is listed, where before one such line stopped the whole import. `oms voice --recording | --clips` take the same path, the project's cleaning with `--no-pauses`, `--no-fillers` and `--denoise` over it, and report what the cleaning cut.
- **Why:** A narration recorded on a phone or in another program should be as clean, and as easy to fix line by line, as one recorded in the Studio.
- **Breaking:** `oms voice --recording` and `--clips` now cut each line's ends and long pauses (and a recording's fillers) where they kept them before, and write `.oms/takes/`; a line read too differently no longer stops the import.
- **Upgrade:** Nothing. To keep a recording's pauses as read, pass `--no-pauses` (and `--no-fillers`).
- **Refs:** [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/recording.ts`, `apps/cli/oms.mjs`

## 2026-12-14 — A prompter records the lines in turn, or the film in one take

- **What:** Record N lines in the Voice view opens a prompter in the script's place: the line to read large, the lines before and after small, the level and a count of three. A line at a time, Space keeps the take and moves on while it saves, R takes the line again, P plays the last take, Backspace drops it and Esc returns to the script. Whole take records the lines in one take, Space marking where each ends (R reads a line again, Backspace goes back a line); the take is kept whole in `.oms/takes/` and cut into each line's take by those marks.
- **Why:** A narration of a dozen lines is read in one sitting, not a click per line.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [your own voice](docs/prd/your-own-voice.md), `apps/desktop/src/renderer/src/prompter.tsx`, `apps/desktop/src/main/recording.ts`

## 2026-12-14 — The Voice view shows each line's takes, for a film in your own voice

- **What:** In a film whose voice is the person's own, the Voice view counts the lines recorded and to record and the narration's length, filters All, To do and Issues, and tags each line Take, To record, Words changed or Read otherwise. ⋯ (or Enter) opens a line: the take used drawn with what the cleaning cut, each cut put back on its own, and every take heard as recorded or cleaned, chosen, shown in its folder or dropped from the list (its file stays in `.oms/takes/`). The side gains Record N lines, Cleaning (Shorten long pauses, Remove fillers, Reduce noise) and Findings. J and K move between lines and R records. A film with no voice is offered Use my own voice.
- **Why:** Recording a narration is done line by line and again; the person needs to see what is left, hear what the cleaning did, and undo a cut that was meant.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [your own voice](docs/prd/your-own-voice.md), `apps/desktop/src/renderer/src/voice-takes.tsx`

## 2026-12-14 — A recorded line is cleaned, and the microphone is chosen and measured

- **What:** A line recorded in the Voice view is now cleaned into its clip: trimmed to its words, long pauses shortened to half a second, fillers (嗯, 呃, um, uh…) cut when one of the person's voice providers transcribes (MiniMax, ElevenLabs or OpenAI, its transcript kept in the app's data so a take is paid for once), and noise reduced when asked; the raw take is never changed and each cut can be put back. `.oms/voice.json` holds how a film's takes are cleaned. The Voice view's Microphone card chooses the microphone (falling back to the system's default when it is gone) and measures the room's floor in five seconds of silence; the line being recorded shows its level, and a take that clipped, hit its five-minute limit or lost its microphone says so.
- **Why:** A take read in a real room has breaths, hesitations and long pauses that the person would otherwise cut by hand in another program.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/recording.ts`, `apps/desktop/src/renderer/src/recorder.ts`

## 2026-12-14 — A line is recorded in your own voice in the Voice view

- **What:** In a film whose voice is the person's own (`recording:<name>`), each line in the Voice view has a record button: click to record from the default microphone, click to stop. The take is kept as it was heard in `.oms/takes/` (listed in `.oms/takes/takes.json`), cut to its speech, levelled and made the line's clip in `voice/`, and the film plays with it at once. On macOS the Studio asks for the microphone the first time. The windows now refuse every browser permission but the microphone (audio only), the clipboard and full screen, which only the Studio's own page may use; a film's frame gets none.
- **Why:** An explainer narrated in its maker's own voice could only be imported as one take with `oms voice --recording`; and the windows' sessions had no permission handler, so Electron granted what a film's code asked for.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [ADR 0057](docs/adr/0057-a-window-may-hear-the-microphone-and-nothing-else-new.md), [your own voice](docs/tech/your-own-voice.md), `apps/desktop/src/main/permissions.ts`, `apps/desktop/src/main/recording.ts`

## 2026-12-12 — A film file carries its playbook, and a playbook is found by its id

- **What:** A film file made from a playbook now names it, and *Save the film file* asks whether to include the playbook itself when it is one of your own (your House rules and lessons only when you tick them; `oms pack --with-playbook [--rules] [--lessons]`). Importing such a film on another computer installs the playbook it carries after asking, asks before linking the film to a matching local series, and asks separately before updating its playbook. Opening separately shares no series summaries or earlier films with the film’s agent. A film whose playbook is not there yet opens on its own, asks again at its next opening if it carries one, and can be linked with your permission after the playbook arrives. The file count and size limits include the carried playbook and its reference, so saving refuses an oversized film before it travels. An unreadable playbook reference does not prevent the film itself from opening. Importing a `.omp` of your own keeps its id, and one whose id you have already asks to update yours (only to a newer version) or keep both (`oms playbook import --update` or `--keep-both`).
- **Why:** A film and its playbook moved to another computer could not find each other: a film named a folder of the first computer's, and every imported playbook took a new id.
- **Breaking:** An earlier Studio refuses a film file that names or carries a playbook. A film whose playbook is nowhere is no longer cut loose from it: it keeps its name and waits. `oms playbook import` of a playbook you already have refuses without `--update` or `--keep-both`.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0056](docs/adr/0056-a-film-file-carries-its-playbook-by-id.md), [playbook files](docs/tech/playbook-files.md), [playbooks plan](docs/tech/playbooks.md)

## 2026-12-12 — A playbook's tab in the editor, its versions and sharing without your lessons

- **What:** A film made from a playbook opens it in a **Playbook** tab beside the conversation (the chip at the top, which shows a dot when the playbook changed): its House rules, each to edit or remove and a new one to add, what it needs, its lessons, the earlier films made from it and this film's notes. Before an export the agent checks the film against the playbook's Checklist, and the export dialog shows each item. A playbook's page plays the film the person sets as its example (else the newest whole film made from it), compares its chapters with any kept version, and goes back to one. **Share…** leaves out the person's House rules and lessons unless they tick them, never carries the versions, and refuses a playbook whose files lack their media unless the person fills them from the example's film. `oms playbook pack` takes `--rules`, `--lessons` and `--fill <film folder>`.
- **Why:** The playbook was out of sight while a film was made, a playbook saved from a film played without its footage, and sharing one gave away the rules and lessons the person had gathered.
- **Breaking:** A shared `.omp` no longer carries House rules and lessons by default, and one whose files miss media is refused where it used to be packed. The chip's menu is gone: its actions are in the tab.
- **Upgrade:** Tick House rules and lessons in Share…, or pass `--rules --lessons` to `oms playbook pack`, to share them as before.
- **Refs:** [ADR 0055](docs/adr/0055-a-playbooks-example-is-a-whole-film-made-from-it.md), [playbook files](docs/tech/playbook-files.md), [playbooks plan](docs/tech/playbooks.md)

## 2026-12-12 — A film becomes a playbook with the agent

- **What:** *Save as a playbook* asks the film's agent to draft one: it asks what each film brings and keeps, then puts a draft on a card (`draft_playbook`), whose panel shows its name, each chapter, what it needs (the voice and Blender read from the film, and any MCP server the agent names) and the files it keeps, to change and save. After a film of no playbook is exported the Studio offers this once; after a film of a playbook is exported, where its files differ from the playbook's, it offers *Start every film from this one's form*, which shows what changes first. `oms playbook save` takes `--markdown` and records the needs it reads.
- **Why:** A playbook saved straight from a film got an empty scaffold for its method and every file the film had, this film's own pictures included.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [playbook files](docs/tech/playbook-files.md), [playbooks plan](docs/tech/playbooks.md)

## 2026-12-12 — A playbook changes at the moment, a version a day

- **What:** When the person corrects a film's agent in a way meant for every film, the agent asks on a card, **Every film** or **This film only**, and Every film writes the rule into the playbook's House rules at once, with **Undo** on the card. Another chapter's change is shown to the person line by line before it is written (`propose_change`), and what the agent learned that is not a rule yet is kept as a lesson for the person. A playbook keeps a version a day in `versions/` inside its folder (twenty kept), and one writer changes it at a time, so two windows or a window and `oms` can work on one playbook. `oms playbook rule` adds a rule from a terminal.
- **Why:** A rule carried back at the end of a film reached no film made meanwhile, and was lost when it never got carried back.
- **Breaking:** Carrying a film's files back to its playbook is gone: the agent's `update_playbook`, `oms playbook update` and **Carry back…** on the playbook's page. A playbook's `PLAYBOOK.previous.md` is no longer read: its page compares with the last kept version. `version` in `playbook.json` now counts the person's versions, a day each; the maker's is `origin.version`.
- **Upgrade:** Nothing is deleted. To give a playbook a film's files, copy them into its `files/` folder in My playbooks until saving a film as a playbook takes them.
- **Refs:** [ADR 0054](docs/adr/0054-a-playbook-changes-at-the-moment-a-version-a-day.md), [playbook files](docs/tech/playbook-files.md), [playbooks plan](docs/tech/playbooks.md)

## 2026-12-12 — Every film reads its playbook where it lives

- **What:** A film made from a playbook no longer holds a copy of its `PLAYBOOK.md`: its agent is given the playbook from My playbooks when its session starts, and the person's next message carries any chapter changed since. The agent can read the playbook's files and the earlier films made from it (`read_playbook`), and start a film from an earlier one's files (`start_from_film`, through History, deleting nothing). A new film's conversation opens with what the last film settled, what each film brings and what is missing here. Lessons are the person's notes and go to no agent; carrying a film back carries its files and cover, and the playbook's chapters are changed on its page.
- **Why:** A copy in every project went stale while the film was made, and carrying it back wrote over what the person had changed on the playbook's page since.
- **Breaking:** A project's `PLAYBOOK.md` is no longer read or carried back, so its chapters and lessons no longer reach the playbook. Until the next change to playbooks, an agent suggests a chapter's words rather than writing them.
- **Upgrade:** Nothing is deleted. To keep what a project's `PLAYBOOK.md` holds that its playbook does not, copy it into the playbook's page.
- **Refs:** [ADR 0053](docs/adr/0053-every-film-reads-its-playbook-where-it-lives.md), [playbook files](docs/tech/playbook-files.md), [playbooks plan](docs/tech/playbooks.md)

## 2026-12-12 — Templates are now playbooks

- **What:** What the Studio called a template is a playbook (制作手册), in the app, in `oms playbook` and on disk: `~/.oms/playbooks/` with `playbook.json` and `PLAYBOOK.md`, a project's `.oms/playbook.json`, a shared playbook is a `.omp`, and openmotion.studio's catalog is at `/playbooks/index.json`. A playbook the person saves or imports has an id of its own, not its name; what its films need is a list of a kind (a voice service, an MCP server or an app), what it is and why; and `PLAYBOOK.md` has an Inputs chapter for what each film brings of its own.
- **Why:** A playbook is the method every film follows and what the films learned, which "template" did not say; an id of its own lets a playbook be renamed and found again by the films made from it.
- **Breaking:** Templates in `~/.oms/templates/`, `.omt` files, a project's `.oms/template.json` and `HANDBOOK.md`, an earlier `SERIES.md` and `LESSONS.md`, and a series in `~/.oms/series/` are no longer read, and the template catalog on openmotion.studio is replaced. A need written as a word (`"voice"`, `"mcp:<name>"`) is dropped. No release shipped templates; only builds from `main` since 2026-12-10 wrote them.
- **Upgrade:** Nothing is deleted. To keep a template made with such a build, move its folder from `~/.oms/templates/` to `~/.oms/playbooks/` and in it rename `template.json` to `playbook.json`, `HANDBOOK.md` to `PLAYBOOK.md`, and `HANDBOOK.maker.md` and `HANDBOOK.previous.md` to `PLAYBOOK.maker.md` and `PLAYBOOK.previous.md` (without the maker's text an update from its maker cannot tell which chapters you changed); write a need as `{ "kind": "voice", "why": "…" }`. In each project made from it, rename `.oms/template.json` to `.oms/playbook.json` and `HANDBOOK.md` to `PLAYBOOK.md`, or the project no longer names its playbook.
- **Refs:** [ADR 0052](docs/adr/0052-templates-become-playbooks-each-with-an-id-of-its-own.md), [playbook files](docs/tech/playbook-files.md), [playbooks plan](docs/tech/playbooks.md)

## 2026-12-12 — Every agent can keep its working files in .oms/scratch/

- **What:** The built-in agent, Claude Code, Codex and ACP agents write a probe, a contact sheet, a one-off script or a repository cloned to read in `.oms/scratch/`, from their file tools and from sandboxed commands; the rest of `.oms/` stays the Studio's. The Studio makes the folder, and never opens it where it or `.oms` is a symbolic link.
- **Why:** The film skill and the export check already sent scratch files there, but every agent was refused, so scripts landed in the project and were packed with the film.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [the agent harness](docs/tech/agent-harness.md), [playbooks plan](docs/tech/playbooks.md), `apps/desktop/src/main/agent/shell.ts`

## 2026-12-11 — The built-in agent drags, waits, browses as a phone and keeps pictures from a page

- **What:** In the built-in browser the agent can go back, forward and reload, wait for a page, drag (a slider, a card between lists, an HTML drag and drop) and click or drag at a point for a canvas or a map, in `browse_act` and in a take's steps (a `drag` event in the take's JSON). `browse_open` lays a tab out for a screen size or a phone (touch, mobile layout and user agent), and a take of that tab records that screen. A new tool, `browse_take`, keeps a page's image, an SVG it draws, a shot of an element, or the page in `media/`, credited to the page with its licence not stated for the person to confirm.
- **Why:** A film about a web product needs its mobile view, its drag-and-drop and its own logo and screenshots, which the agent could not reach before.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [the built-in browser](docs/tech/built-in-browser.md), `apps/desktop/src/main/browser.ts`

## 2026-12-11 — The built-in browser has tabs

- **What:** The Browser view holds tabs under its head, a project's one browser keeping up to ten: + opens one, × closes one, and a link a page opens in a new tab opens one, shown at once. The agent acts on the tab shown; it can open a page in a new tab, list, switch and close tabs (`browse_tab`), and a take follows a click into a new tab and can switch back with a `{"tab": "t1"}` step, each a `tab` event in the take's JSON. While the agent drives or records, the person's tab buttons wait.
- **Why:** Web products open sign-ins, docs and previews in new tabs; one view per project loaded them over the page being worked on.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [the built-in browser](docs/tech/built-in-browser.md), `apps/desktop/src/main/browser.ts`

## 2026-12-11 — The built-in agent browses the web and records takes for the film

- **What:** A Browser view in the workspace (the globe in the top bar, key B) shows a web page the built-in agent opens, reads, acts in, edits and records; the person can type an address and go back, forward or reload. The agent's six new tools open a page, read it as a list of its controls, click, type, press and scroll in it, change what it shows by declared edits (a text, an attribute, hiding, removing, a style), look at it, and record a take: steps played at a person's pace into `media/takes/<name>.mp4` (at most 30 s, never over a file) with `media/takes/<name>.json` holding the edits and every move, click and keystroke, from which the film draws the pointer. A new site, a page on this computer or its network, and a click that sends, pays or deletes are asked on the approval card; a password or card field shows no value and cannot be typed into. Sign-ins made in it are kept for every project in the app's data. The film skill gains "Screen takes". On Windows the app keeps drawing while another window covers it.
- **Why:** A film that introduces a web product needs the product on screen, used as a person would use it, with data that may be shown; until now the agent could only find pictures and clips.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [ADR 0051](docs/adr/0051-the-agent-browses-in-a-view-of-the-studios-own.md), [the built-in browser](docs/tech/built-in-browser.md), `apps/desktop/src/main/browser.ts`

## 2026-12-11 — A picture Codex generates shows in the panel and is kept with save_media

- **What:** When Codex makes a picture with its own image generation (on the person's OpenAI or ChatGPT account), the assistant panel shows it as a "Generating a picture" step with the picture and its prompt, or why it failed (the account's image limit among the reasons). The agent keeps it in the project with `save_media`, given the path Codex saved it at, into `media/` under the name it chose and never over a file; the original stays in Codex's own folder. The film skill tells every agent to generate a picture only when the person asked or agreed, at the size the film draws it, and never to copy or shrink it with a command.
- **Why:** Codex's image generation is on by default and already ran in the Studio's sessions, but its pictures showed as nothing, cost the person's plan without a word, and reached `media/` through improvised copy commands.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [MCP servers](docs/tech/mcp-servers.md), [positioning](docs/prd/positioning.md), `apps/desktop/src/main/agent/codex.ts`, `apps/desktop/src/main/mcp.ts`

## 2026-12-11 — Home is one screen

- **What:** Home shows its title and composer, and under them, once the person has projects, one row of the projects opened last under Continue creating. The large card of the last project and the templates sections are gone from Home (templates are on the Template library page), and nothing needs scrolling from about 1280 × 800 up. A project card's menu opens upward or rightward where it would leave the page.
- **Why:** Home is for starting or going back to a film; what was under the composer pushed the latest films below the fold and repeated the template library.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** [design](docs/design.md), `apps/desktop/src/renderer/src/home.tsx`

## 2026-12-11 — A template keeps one handbook, in chapters

- **What:** A template's `SERIES.md` and `LESSONS.md` become one `HANDBOOK.md` (手册) in fixed chapters: Brief, Structure, Craft, Checklist, House rules (我的规则) and Lessons (经验记录), which each film's agent adds to and may end with a suggested rule. Any chapter may be changed, on the template's page or by an agent in a film. The template keeps the handbook of its last version (`HANDBOOK.previous.md`), and its page's Handbook tab puts a yellow dot on each chapter changed since and shows the change line by line; a lesson is promoted into a rule or dismissed there, and only new lessons go to the agent. An update from a template's maker merges by chapter against the maker's text of the version the copy had (`HANDBOOK.maker.md`): the chapters the person changed stay theirs, the rest are the new version's, and every lesson stays. A `.omt` carries the handbook whole, lessons included. The six built-in templates are rewritten as handbooks.
- **Why:** With two files the same lesson landed in either or both, a copy of a maker's template had nowhere for the person's own rules, and a lesson already folded into the method kept being given to every agent.
- **Breaking:** A `.omt` made now holds `HANDBOOK.md`, lessons included, and does not install in an earlier Studio. `SERIES.md` and `LESSONS.md` are no longer read once a handbook has been built from them, so a later edit to them is not seen. `oms` has no promote or dismiss: edit the template's `HANDBOOK.md` in My templates.
- **Upgrade:** Nothing: a template or project of an earlier Studio gets a `HANDBOOK.md` built from its `SERIES.md` (under Craft) and `LESSONS.md` (as new lessons) the first time it is read; both files stay where they are. Sort a copy's lessons into rules on its page.
- **Refs:** [ADR 0050](docs/adr/0050-a-template-keeps-one-handbook-in-chapters.md), [templates](docs/tech/templates.md), `apps/desktop/src/main/handbook.ts`

## 2026-12-11 — A template's page plays its own film; every template carries its cover

- **What:** Every template, built in, in My templates or on openmotion.studio, opens one page: its example plays on the stage from the template's own source (or from the newest film made from it, when the template leaves footage to each film), beside its name, facts and New film or Use this template; below are tabs for its method, lessons (the ones an agent is given marked), the films made from it, its versions and its files. A film can be carried back to its template from that page, the stage playing it first. The cover of one of My templates is set from a frame of its example, a film made from it or a picture, and from the editor's template menu; a cover chosen for a copy of a built-in or catalog template survives its maker's updates. Template cards show the cover and play nothing.
- **Why:** A video of a template went out of date with every change to it, and the person's own templates had none; the source is always there and is what a new film starts from.
- **Breaking:** A `.omt` without `cover.jpg` or `files/film.tsx` no longer installs, and a template without a cover cannot be shared until it has one. The catalog's `preview` is no longer read, and the six bundled template videos are gone (the app is about 3 MB smaller). Saving a film as a template waits for its cover.
- **Upgrade:** Give a template in My templates without a cover one on its page (Use this frame) before sharing it.
- **Refs:** [ADR 0049](docs/adr/0049-a-templates-example-is-its-own-film.md), [templates](docs/tech/templates.md), `apps/desktop/src/renderer/src/template-page.tsx`

## 2026-12-11 — A film's template is always one in My templates

- **What:** A film made from a built-in template copies it into My templates first, and every later film starts from that copy. A project imported or opened from the library that names a template outside My templates has it taken in (a built-in one, or a series still in `~/.oms/series/`), and is pointed at the copy; one that names a template that is nowhere no longer names one. A message box says which happened.
- **Why:** A film whose template lived elsewhere (a series in `~/.oms/series/`) showed in My projects under a template that could not be opened and was missing from My templates.
- **Breaking:** Using a built-in template now adds it to My templates at once, not when a film first carries lessons back. A project whose template cannot be found loses its `.oms/template.json`; its files are untouched.
- **Upgrade:** Nothing: opening each project settles its template. A series in `~/.oms/series/` is copied, never moved or deleted.
- **Refs:** [templates](docs/tech/templates.md), `apps/desktop/src/main/templates.ts` (`settleTemplate`)

## 2026-12-10 — Templates, series and projects explained where they are

- **What:**
  - The template library (模板库) has two tabs, My templates and Discover, each a grid of cards. Discover tags each card Built in or openmotion.studio.
  - A template has a cover, `cover.jpg` named in its `template.json`, carried in its `.omt`. A template saved from a film takes the film's still.
  - Each of My templates has a page of its own: its method (`SERIES.md`) and lessons (`LESSONS.md`), both readable and the lessons editable (the method too, for your own template), the films made from it, and its versions.
  - My projects says which template each film came from, and can group the films by template; a group's heading opens its template. Its grid narrows a column at a time.
  - Both pages keep their search, filters, order and view at the right of the title; the template library gains a search.
  - In the editor, a film made from a template shows it beside its name, with a dot when the film has lessons to carry back; carrying them back moved there from the export menu.
- **Why:** Templates, series and projects were separate lists with nothing linking them, and a template's method and lessons could not be seen.
  A template had no picture of its own: a saved one showed only initials.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [templates](docs/tech/templates.md), [design](docs/design.md), `apps/desktop/src/renderer/src/template-page.tsx`

## 2026-12-10 — Templates: built in or yours, shared as .omt, and from openmotion.studio

- **What:**
  - One kind of template. The six built-in films are templates, each with a `SERIES.md` of its method and checklist. My templates live in `~/.oms/templates/`. A film from a template is given its `SERIES.md` and its newest `LESSONS.md` lessons, and carrying a film back writes `LESSONS.md` (and, only for your own template, `SERIES.md`). The first carry-back from a built-in template copies it into My templates.
  - A template travels as one `.omt` file: Share… and Import a template… on Home, and `oms template pack` and `oms template import --yes`. An import first warns that a template runs code and directs the agent. A `.omt` never holds your `LESSONS.md`.
  - Home's templates page lists templates from openmotion.studio. Using one downloads it into My templates, checked against the catalog's size and SHA-256, and a newer version is offered as an update that keeps your lessons. The renderer may now show posters and previews from openmotion.studio.
- **Why:** A series' lessons were mixed into its maker's method, and the built-in films could not learn. There was no way to pass a template on, or to get one the project reviewed.
- **Breaking:** `~/.oms/series/` is no longer read: its templates do not appear on Home or in `oms template list`. `oms template new` no longer takes a series name from there.
- **Upgrade:** Move each folder from `~/.oms/series/` into `~/.oms/templates/` (it is then one of My templates). To keep a series' lessons apart from its method, move them from its `SERIES.md` into a `LESSONS.md` beside it, as `## YYYY-MM-DD — what` sections. Nothing is deleted.
- **Refs:** [ADR 0047](docs/adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md), [ADR 0048](docs/adr/0048-templates-travel-as-omt-from-openmotion-studios-catalog.md), [templates](docs/tech/templates.md), `apps/desktop/src/main/templates.ts`, `apps/desktop/src/main/template-catalog.ts`

## 2026-12-10 — What a sample Weekly episode taught the Studio

- **What:**
  - `save_media` fetches any https link a film needs (an author's clip), once the person approves a card naming its host, size and source page. It keeps a part of a long clip or sound in `media/` and the whole file in `.oms/originals/`, and credits it in `media/credits.json`. Every agent has it, built-in or outside.
  - In an episode of a series, the agent is told what the series already has, read from the project: missing media, `media/brand/` logos, media folders, and the scenes and pieces with their comments. `SERIES.md` is given up to 6 KB, by its sections, with the headings of the rest.
  - A logo from outside `media/brand/` is a warning. Saving a template names the media its code imports but does not keep. When a turn ends with lessons the template lacks, a toast offers to update it.
  - Agents reply in the Studio's language, whatever language the project's files are in.
  - The numbers reminder leaves out handles, links, dates, versions and ids. A check warns of large unused media and of pictures or clips at the project's root, and the film skill says to keep scratch work in `.oms/scratch/`.
  - A build error is now a pill at the stage's top right that opens to the whole text, with the last good preview left in view. An approval card puts its question first, folds a long command, and shrinks to one line once answered. While save_media fetches, the conversation panel says the file, its host, the MB come so far and the percent, then the part it cuts.
- **Why:** Making a sample AwesomeBuilders Weekly episode with Codex:
  - The agent downloaded authors' clips with curl, with no credit and with the whole files left in `media/` (401 MB).
  - It fetched logos the series already had.
  - It replied in Chinese because `SERIES.md` is in Chinese.
  - It flagged `@handles` as figures.
  - A new episode did not build until its left-out media were replaced.
  - A red build error covered the preview while the agent was still editing.
- **Breaking:** None.
- **Upgrade:** Nothing. A numbers reminder already confirmed may ask once more, since its list is now shorter. A change of the Studio's language reaches an outside agent at its next session.
- **Refs:** [ADR 0046](docs/adr/0046-a-series-template-carries-its-episodes-lessons.md), [MCP servers](docs/tech/mcp-servers.md), `apps/desktop/src/main/mcp.ts`, `apps/desktop/src/main/film/series.ts`, `apps/desktop/src/main/film/reminders.ts`, `apps/desktop/src/renderer/src/preview.tsx`, `apps/desktop/src/renderer/src/assistant.tsx`

## 2026-12-10 — Checks of the media a film draws and plays

- **What:** A check, in the Studio and in `oms check`, also warns of a picture or clip drawn more than 1.5× its size (soft), a clip that is black for a second or stands still for four (with where in it), and a sound under -40 LUFS or clipped. ffmpeg reads each file once; `.oms/media-report.json` keeps what it found.
- **Why:** Making AwesomeBuilders Weekly, builders' clips with black openings, long still screens and small logos drawn large were found only by watching the render.
- **Breaking:** None.
- **Upgrade:** Nothing. The first check of a film with long clips takes longer while ffmpeg reads them.
- **Refs:** `apps/desktop/src/main/film/media-check.ts`, `apps/desktop/src/shared/preview.ts` (inspection), [architecture](docs/tech/architecture.md), "Export"

## 2026-12-10 — Series templates that learn from each episode

- **What:** A project can be saved as a series template (the export menu, or `oms template save`): its files and a `SERIES.md` for the series' method, checklist and lessons, kept in `~/.oms/series/`. Home's templates page lists the series and makes a new episode from one (`oms template new`). `oms template save --leave media/clips` names the folders that are each episode's own, which the template never keeps. Every agent in an episode's project is given its `SERIES.md`, and adds the episode's lessons to it; `update_template` (once the person approves its card), the export menu or `oms template update` carries it back with the files every later episode should start from, as the template's next version.
- **Why:** Making AwesomeBuilders Weekly, each episode relearned what the last had found, from a playbook the agent never saw.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** [ADR 0046](docs/adr/0046-a-series-template-carries-its-episodes-lessons.md), `apps/desktop/src/main/templates.ts`, `apps/desktop/src/main/film/film.ts`, `apps/cli/oms.mjs`

## 2026-12-10 — Reminders of licences and numbers' sources, and export presets for loudness

- **What:** A check reminds the person of the media files the film uses that are not from the media library (their licence and credit) and of the figures it says and shows (their sources); they confirm each in the check panel or with `oms confirm <folder> <id>`, and `.oms/acknowledged.json` keeps it until a file or a number changes. The export dialog and `oms render --preset` make the sound for a place: as mixed, the web (-14 LUFS), speech (-16) or broadcast (-23), measured and set by ffmpeg's `loudnorm` in two passes.
- **Why:** Making AwesomeBuilders Weekly, every builder's clip needed its licence confirmed and every on-screen number checked against its source by hand; and each platform plays at its own loudness, so the mix was levelled outside the Studio.
- **Breaking:** None.
- **Upgrade:** Nothing. A film with files in `media/` not from the library, or with numbers, now has reminders in its check until they are confirmed.
- **Refs:** `apps/desktop/src/main/film/reminders.ts`, `apps/desktop/src/shared/export-presets.ts`, `apps/desktop/src/main/film/mix.ts`, [architecture](docs/tech/architecture.md), "Export"

## 2026-12-10 — Scenes as long as their narration, and a film's pronunciation list

- **What:** In a narrated film a `<Scene>` may leave out its `duration`: it lasts as long as its lines take to say, a lead before the first and a tail after the last (`<Film narration={{lead, hold, tail}}>`, a `<Scene lead tail min>`), so voicing the film times it and nothing is timed twice. Until its lines are voiced its length is estimated from their words; the outline marks it, and `check` says so. `useScene()` gives a picture its scene's length. `<Film say={{Qwen: 'Kwen'}}>` says a word one way wherever the film writes it, without touching its caption; a line's `<Say>` wins. A clip from a provider's voice is kept only while its line still says what the clip does, so changing a reading voices that line again; a person's recording is still matched by its caption. When a voice misreads a word, `voice_lines` and `oms voice` suggest the list. A Remotion export starts from `@motionhub/runtime` 0.14.0 and `@motionhub/remotion` 0.8.1.
- **Why:** A narrated film's scenes had to be timed by hand, voiced, then timed again to the speech, and a name misread in many lines needed a `<Say>` in each.
- **Breaking:** None: a scene with a `duration` is timed as before.
- **Upgrade:** Nothing to do. To fit a narrated film, take its scenes' `duration`s out and voice it.
- **Refs:** `@motionhub/runtime` 0.14.0, `@motionhub/remotion` 0.8.1.

## 2026-12-10 — A line's pauses and the words it is said as, in every voice

- **What:** A line may say how it is said: `<Pause s={0.45} />` between two of its words is a silence, and `<Say as="Kwen">Qwen</Say>` is captioned Qwen and said Kwen (`@motionhub/runtime` 0.13). MiniMax, Azure and ElevenLabs write the pause in their own markup (`<#0.45#>`, an SSML `<break>`, `<break time>` or a v3 pause tag); through OpenAI, which has none, each stretch is spoken alone and the stretches joined with the silence. A voice plugin writes pauses by the new capability `pause` and its `speakParts`. A line's clip is keyed by what is said, so a changed pause or `<Say>` is spoken again; a line without either keeps its clip.
- **Why:** A narration needs a beat before a name it reveals and between the items of a list, and a name read as written is often misread; only MiniMax's own markup could say so, written into the caption.
- **Breaking:** A `<Line text="…">` with children now says its children, and captions `text`, as the format says; it said `text` before.
- **Upgrade:** Nothing for a line without `text`. A line that gave `text` and children that differ is spoken again, as its children.
- **Refs:** `plugins/sdk/plugin.ts`, `plugins/voice/*/index.ts`, `apps/desktop/src/main/narration.ts`, `apps/desktop/src/main/voice.ts`, [plugins](docs/tech/plugins.md)

## 2026-12-10 — Looping clips, clips of any size in oms, narration from clips made elsewhere, italic faces

- **What:** `<Video loop>` starts a clip again from `trimBefore` for as long as it is drawn. Where oms drives Chrome (`check`, `still`, `render`), a clip is fetched in parts of 32 MB, so a clip over about 75 MB no longer closes Chrome with `write EOF`. `oms voice <folder> --clips <folder>` takes a narration made with other tools, one clip a line named by the line's id, into `voice/` for a `<Film voice="recording:…">`: levelled as a spoken line's are, its words timed by their share of its characters, nothing spoken or transcribed. `oms font` takes an italic as `400i` (`--family "Instrument Serif:400,400i"`) into `<slug>-<weight>-italic.ttf` and prints its `font-style`.
- **Why:** Moving AwesomeBuilders Weekly, an 8½-minute episode of builders' clips, from Remotion: every clip loops under a scene longer than it, several are 75–160 MB, its narration is voiced and cut a line a clip by its own pipeline, and its display face's italic was drawn slanted by the browser.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/preview/footage.tsx`, `apps/desktop/src/main/film/chrome.ts`, `apps/desktop/src/main/film/serve.ts`, `apps/desktop/src/main/recording.ts`, `apps/desktop/src/main/font.ts`, `apps/cli/oms.mjs`

## 2026-12-10 — A tagged `oms` version is published without waiting for approval

- **What:** A tag `oms-v<version>` now publishes the tested tarball on npm with `npm publish` by trusted publishing, with provenance, instead of staging it for `npm stage approve`. A prerelease version goes to the dist-tag `next`.
- **Why:** The approval added no check the workflow does not make, and a version was not out until a maintainer approved it.
- **Breaking:** None.
- **Upgrade:** Nothing for people installing `oms`. Maintainers no longer run `npm stage approve`; the trusted publisher on npmjs.com must allow `npm publish`.
- **Refs:** [ADR 0045](docs/adr/0045-oms-is-published-without-a-staged-approval.md), [publishing oms](docs/ops/publishing-oms.md), `.github/workflows/publish-oms.yml`.

## 2026-12-09 — A numbered list in an agent's reply counts on

- **What:** An agent's numbered list whose items are a blank line apart is drawn as one list, numbered 1, 2, 3, 4, not as four lists each numbered 1; a list keeps the number it starts at; and a line that ends in two spaces or a backslash breaks there, so an item's bold heading sits on its own line above its words.
- **Why:** The assistant's Markdown ended a list at a blank line and joined every line of an item or paragraph with a space.
- **Breaking:** None.
- **Upgrade:** Nothing: earlier replies are drawn the new way.
- **Refs:** `apps/desktop/src/renderer/src/markdown.tsx`

## 2026-12-09 — The built-in agent goes on after the Studio closed mid-command

- **What:** When the Studio closed while the built-in agent's command waited on its approval card or ran, the conversation kept the agent's call without its result, and every provider then refused each new message (Kimi: "must be followed by tool messages", MiniMax: "tool call result does not follow tool call"). Each such call is now answered as not run before the next message is sent, so the conversation goes on, a project already stuck included.
- **Why:** The agent's reply is kept before its tools run, so a Studio closed in between left a conversation no provider takes.
- **Breaking:** None.
- **Upgrade:** Nothing: a stuck project goes on with its next message.
- **Refs:** `apps/desktop/src/main/agent/loop.ts` (`answerUnanswered`)

## 2026-12-08 — A model service's models come from openmotion.studio

- **What:** Models → Add lists each service's models as openmotion.studio has them, read live from models.dev, instead of the list the release was built with: MiniMax now offers MiniMax-M4 on every way in, Token Plan included, and chooses it by default for a new service. The makers, their regions and plans still ship with the app. When the site cannot be reached, the model select says so, and a new catalogue service waits until it can; a service you already saved keeps running on its model.
- **Why:** A model released after a release was missing until the next one: MiniMax-M4 came out a day after the list was taken, so the MiniMax Token Plan offered only MiniMax-M3.1-Flash.
- **Breaking:** A service saved before 2026-12-02 (one that names no way in) is no longer matched to the catalogue by its address: it shows "Pick a model that reads images" until you pick it again from the catalogue, or save it once by its address so it answers the picture test. Setting up a new catalogue service needs the network.
- **Upgrade:** Nothing for services saved since 2026-12-02. For an older one, open it in Settings → Models and pick its service and model again. Nothing about you is sent to openmotion.studio: only the list of services asked for.
- **Refs:** `docs/adr/0044-a-model-services-models-come-from-openmotion-studio.md`, `docs/tech/model-services.md`, `apps/desktop/src/main/models/catalogue.ts`, `apps/desktop/src/main/providers.ts`, `motionhubdev/openmotionstudio-web` `site/worker.js`

## 2026-12-08 — Every model of an ACP agent, from the first time you open its menu

- **What:** The model menu of an ACP agent (Kimi Code, Antigravity) lists all of its models from the start, not only its default until a project has sent it a message. The first time, the Studio opens a session in your home folder just to ask the agent for its models; after that, the list its last session gave is kept, and so survives a restart.
- **Why:** An ACP agent lists its models only in a session, and the Studio forgot the list when it closed, so Kimi Code offered only "Kimi Code's default" until the first message.
- **Breaking:** None.
- **Upgrade:** Nothing. `settings.json` in the app's data folder gains `agentModels`, which earlier versions ignore.
- **Refs:** `apps/desktop/src/main/agent/acp.ts` (`listAcpModels`), `apps/desktop/src/main/providers.ts`, `docs/tech/architecture.md`

## 2026-12-08 — The composer recalls what you sent and offers the agent's next step

- **What:** In the assistant's message box, ↑ goes back through the messages you sent in this conversation and ↓ comes forward again to what you were writing. At the end of a turn the agent offers the message you would likely send next (a new Studio tool, `suggest_next`, which every agent reaches); it shows in the empty box, and Tab or → puts it there for you to read and send, while Escape sets it aside.
- **Why:** Sending a message again, or the obvious next one, meant typing it out.
- **Breaking:** None.
- **Upgrade:** Nothing. The suggestion is kept nowhere: it is gone after a restart.
- **Refs:** `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/renderer/src/assistant.tsx`, `plugins/skill/film/SKILL.md`

## 2026-12-08 — A quieter turn in the assistant

- **What:** While a turn runs, the assistant ends in one line of what the agent is doing, not an empty framed box, led by a new busy mark in place of the spinning loader, in the colour of its words: three dots hop, gather into one that turns from a circle to the Studio's eased square and back, and part again. A finished turn ends in a footer line under a hairline: a green tick, cross or square, how it went, its tokens, and Copy and Go back to before this as small buttons at its right, without the coloured edge and filled card; it no longer says how long the turn worked. What the agent said between its steps shows as it wrote it (`*…*` in italics, not with its asterisks), lined up with the steps. A Markdown heading in the agent's answer sits close to what follows it instead of a wide gap.
- **Why:** The progress and end cards read as heavy boxes, the agent's Markdown between steps showed raw, and a `###` heading kept the browser's own margin under it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/renderer/src/styles.css`, `docs/design.md`.

## 2026-12-08 — Codex starts when your own Codex has an MCP server the Studio relays

- **What:** Codex now gets each MCP server the Studio relays under a name of the Studio's own (`open_motion_studio_<id>`), with your own Codex server of the same name switched off for the session.
- **Why:** With MCP for Blender in both the Studio and your own `~/.codex/config.toml`, Codex refused to start a turn: `failed to load configuration: url is not supported for stdio in mcp_servers.blender`. It laid the Studio's server over yours of the same name.
- **Breaking:** None. Your `~/.codex/config.toml` is not changed.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/agent/codex.ts`, `docs/tech/mcp-servers.md`.

## 2026-12-08 — See an ACP agent think, and switch agents without waiting on checks

- **What:**
  - While Kimi Code, Antigravity or Gemini CLI thinks, the progress card under "Thinking" shows its newest thoughts as they stream, until it answers or calls a tool. Thoughts are shown only while the turn runs and are not saved with the conversation.
  - Sending a message to your own coding agent no longer asks it its version first every time, and switching agents or an agent's model no longer checks every installed agent again. The Studio goes by its last check, done when a project opens or Models closes. Asking Kimi Code its version takes over a second on Windows; switching agents did it twice.
- **Why:** A turn on a thinking model showed nothing but "Thinking" for half a minute, and switching agents or models took seconds.
- **Breaking:** None.
- **Upgrade:** Nothing. An agent installed or updated while the Studio runs is found the next time a project opens or Models closes, or at the next message if it was missing.
- **Refs:** `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/assistant.tsx`, `docs/design.md`.

## 2026-12-08 — Claude Code reads the film skill from a file

- **What:** The Studio gives Claude Code the film skill, with your project's `AGENTS.md`, as a file it writes to `.oms/claude-skill.md` before each start, instead of as text on its command line. A long skill or `AGENTS.md` no longer risks Windows' command-line limit of 32,767 characters.
- **Why:** The skill and `AGENTS.md` together were within about 140 characters of that limit; a little more would have stopped Claude Code from starting on Windows.
- **Breaking:** None. Claude Code 2.1.71, the oldest the Studio accepts, already reads `--append-system-prompt-file`.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/agent/claude.ts`, `docs/tech/architecture.md`.

## 2026-12-08 — A Blender example to start a scene from, and where 3D draws, measured

- **What:**
  - With MCP for Blender on, the agent has a new Studio tool, `blender_example`. It copies the film skill's Blender example into the project, never over a file there: `blender/scripts/scene.py`, which builds the project's scene in its own Blender scene again and again, renders a style frame into `previews/style.png` and exports `parts/scene.glb`; `parts/beat.json`, the beat grid the scene and the film share; and `parts/blender-model.tsx`, a three.js layer that loads the model with `useAsset`, plays its animation from the film's time as a loop, and frees what it gave the GPU. The skill tells agents to start from it instead of a growing pile of test scripts, and to confirm a style frame with you before a long render.
  - The scene script saves only the project's scene into `blender/scene.blend`: your open Blender file and its other scenes are not saved or moved.
  - For a film with three.js or a `.glb`, `check` now tells the agent whether this computer draws its 3D on the GPU or on the CPU, as the Studio measured it, instead of the agent guessing from the processor's name.
- **Why:** The real Liquid Chrome session rediscovered Blender's version, its engines and the glTF export in thirteen throwaway scripts, and guessed the export's speed.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/blender-and-live-3d.md` ("Reusable agent workflow", "Acceptance regression"), `plugins/skill/film/blender/`, `plugins/skill/film/SKILL.md`, `apps/desktop/src/main/blender-render.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/__tests__/blender-acceptance.test.ts`.

## 2026-12-08 — History no longer misses a file rewritten in the same instant

- **What:** A command that rewrote a file in place, at the same size, right after the Studio noted the project's files could go unrecorded in History, so undoing the turn did not put it back. A file written within 2 s of the earlier note is now always read again.
- **Why:** The Studio skipped re-reading a file whose size and times were unchanged. A file system's clock is coarse (Windows's ticks about every 15.6 ms), so such a rewrite could keep them all. Windows CI caught it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/history.ts`.

## 2026-12-08 — The Studio shows a 3D model itself, and says when its Blender scene changed

- **What:**
  - In the Code view, a `.glb` opens across the stage in the Studio's own model viewer instead of whatever program the system chose. It turns until you drag it, and says its size in metres and how many meshes, materials and animations it holds. A model that does not load is named with why.
  - A model exported by Blender from `blender/<its name>.blend` says so. When that scene was saved after the export, the row says Outdated and the viewer says `Outdated: blender/scene.blend changed after this export`. With MCP for Blender on, the viewer offers to ask the assistant to export it again, as a message put in the composer for you to send.
  - When the Studio cannot tell where a model came from, it says the source is unknown. That covers another name, another exporter, or no scene of that name.
- **Why:** A model is often an agent's output, and opening it in an arbitrary program said nothing about whether it loads, what it holds, or whether it still matches the scene it came from.
- **Breaking:** A `.glb` no longer opens in the system's program from its row; Show in folder still reaches it.
- **Upgrade:** Nothing. To have a model's source known, export `blender/<name>.blend` as `<name>.glb`, for example `parts/<name>.glb`.
- **Refs:** `docs/tech/blender-and-live-3d.md` ("File and 3D UI"), `docs/tech/architecture.md`, `docs/design.md`, `apps/desktop/src/preview/model.ts`, `apps/desktop/src/main/film/serve.ts`, `apps/desktop/src/main/files.ts`, `apps/desktop/src/renderer/src/code-view.tsx`.

## 2026-12-08 — Stop keeps Claude Code's turn account; verification counts what the film fetches; heavy Cycles frames warned

- **What:**
  - Stop on a Claude Code turn now interrupts it through stream-json's `control_request` instead of ending the process. The turn ends with Claude Code's own result, so its tokens and cost are counted, and the next message goes to the same process. If Claude Code writes no result within 5 s, or a message sent during the turn was still waiting in its queue, the process is ended as before and resumed for the next message.
  - `verify_film`'s content revision now includes every project file the film fetched while it was verified (a `.glb` loaded through `useAsset`, a picture, a JSON file), as the Studio served them. Exporting such a model again after a pass makes the result stale; before, the pass stood. `.oms/verified.json`'s `files` lists them with the sounds.
  - The card for a render in Blender now names a Cycles scene's samples, and says when a frame may take longer than MCP for Blender's 180 s answer limit (from the samples, the size and the device, an estimate). `render_start` tells the agent the same. The Studio never lowers the samples itself.
- **Why:** Stopping Claude Code lost the turn's cost and restarted its process. A model fetched at run time was outside the revision, so re-exporting it left a stale pass. A heavy Cycles frame failed the job only after the person had approved it, with no warning.
- **Breaking:** None. A verification kept before this release is compared with the files it recorded, which do not include fetched ones: verify again to cover them.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `docs/tech/blender-and-live-3d.md`, `plugins/skill/film/SKILL.md`, `apps/desktop/src/main/agent/claude.ts`, `apps/desktop/src/main/film/chrome.ts`, `apps/desktop/src/main/film/verify.ts`, `apps/desktop/src/main/blender-render.ts`, `apps/desktop/src/main/blender-render.py`.

## 2026-12-08 — Stills and exports wait for the model a film loads

- **What:**
  - The Studio draws with `@motionhub/runtime` 0.12.0, up from 0.8.1. A film loads a model with `useAsset('assets/robot.glb', () => new GLTFLoader().loadAsync(url))`, and the film skill teaches agents to.
  - A still, `check`, an export and `verify_film` wait for what each frame loads before photographing it, for up to 45 s. A model that does not load, or is still loading then, fails them with an error naming it, never a frame drawn without it.
  - While the preview plays it does not wait. The stage says "Loading assets/robot.glb" over a frame drawn without the model, until it has loaded.
  - A shader three.js could not compile, or a WebGL context it could not make, is now the film's error in the preview, `check`, an export and `verify_film`. Before, three.js only logged it and the frame drew without it. Its other logged errors and its warnings are not.
  - For a film with three.js or a `.glb`, `verify_film`'s asset readiness check is now real. It fails naming a model that did not arrive and passes naming each one the frames waited for. For a film that loads nothing with `useAsset` it is still not checked.
  - A motion's sound that plays its own recordings (runtime 0.10's `sample` voice) now renders in the Studio's sound effects instead of failing. A cue's `pitch` and `gain` (0.9) and `synth` voices (0.10) need nothing of the Studio.
  - An exported Remotion project pins `@motionhub/remotion` 0.8.0 (up from 0.6.0) and `@motionhub/runtime` 0.12.0. Its `<MotionProvider>` holds Remotion's render while a model loads.
- **Why:** A live 3D film loaded its `.glb` in a bare effect, so a still or an export could photograph the procedural fallback and present it as the model. A broken shader passed every check unseen.
- **Breaking:**
  - A film whose shader does not compile, or whose `useAsset` load fails, no longer exports; before, it exported without them.
  - A Remotion project exported earlier keeps the versions it pinned (`@motionhub/remotion` 0.6.0, runtime 0.8.1). It renders as before but cannot use `useAsset` and does not wait for a model.
- **Upgrade:**
  - Fix a shader or a model the export now names.
  - To keep an older Remotion export as it is, leave its `package.json` alone. To have it wait for models, export the film again into a new folder, or set `@motionhub/remotion` to `0.8.0` and `@motionhub/runtime` to `0.12.0` in its `package.json` and run `npm install`.
- **Refs:** [motionhub#151](https://github.com/motionhubdev/motionhub/pull/151), `docs/tech/blender-and-live-3d.md`, `docs/tech/architecture.md`, `plugins/skill/film/SKILL.md`, `apps/desktop/src/preview/core.tsx`, `apps/desktop/src/shared/preview.ts`, `apps/desktop/src/main/film/chrome.ts`, `apps/desktop/src/main/film/verify.ts`, `apps/desktop/src/main/film/remotion-export.ts`, `apps/desktop/src/main/film/effects.ts`.

## 2026-12-08 — The Code view knows Blender's files, models and clips

- **What:** In the Code view, a `.blend` is labelled Blender source and opens in Blender; when no program opens it, the view says so and why instead of doing nothing. A Python script under `blender/` is a Blender script, read in the Code view, with Open in your editor. A `.glb` is a 3D model and a video a Clip, and either can be added to your next message with @: the agent is given its path in the project. Every file has Show in folder. On Windows, the Studio no longer hands the system a script or a program it would run instead of open (`.py`, `.js`, `.vbs`, `.bat`, `.cmd`, `.ps1`, `.exe` and the rest of PATHEXT and the script hosts): Open in your editor says why and offers Show in folder. The frames and logs the Studio keeps for a render in `.oms/jobs/` are listed folded away, with a link to show every file; none of your own files, `previews/` included, is ever folded away.
- **Why:** On Windows, opening an agent's script ran it, outside every sandbox. Blender's files, the models it exports and the clips it renders were plain rows that opened in whatever the system chose, with a failure lost, and could not be pointed out to the agent.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/blender-and-live-3d.md`, `docs/design.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/files.ts`, `apps/desktop/src/renderer/src/code-view.tsx`, `apps/desktop/src/shared/api.ts`.

## 2026-12-08 — The agent verifies the film after its last edit

- **What:**
  - Every agent, the built-in one and the coding agents you connect, now has a `verify_film` tool, the final gate after its last edit:
    - the export's review, in which frames drawn again out of order must match;
    - with `loop`, the film's first frame compared with the frame at its end, failing with the difference;
    - for a film with three.js or a `.glb` model, its first second exported to an MP4.
  - The result is kept in `.oms/verified.json` against a digest of every file the film imports and plays. Any later edit, a re-exported model for example, makes it stale, and so does an edit made while it runs. Reopening the project keeps a result that still matches.
  - The review panel says whether the film is verified, stale or not verified.
  - The agent is asked to end by saying what it did, which checks passed and whether an MP4 was exported.
- **Why:** A fast `check` followed by more edits was reported as a final check that had passed. Nothing compared a loop's ends or exported a live 3D film before calling it done.
- **Breaking:** None.
- **Upgrade:** Nothing. A project has no verification until its agent runs `verify_film`.
- **Refs:** ADR 0043, `docs/tech/blender-and-live-3d.md`, `docs/tech/architecture.md`, `plugins/skill/film/SKILL.md`, `apps/desktop/src/main/film/verify.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/review-panel.tsx`.

## 2026-12-08 — A Blender render is a job you can watch and stop

- **What:** With MCP for Blender on, the agent renders an animation in your Blender with the Studio's new `render_start`, `render_status` and `render_cancel` tools, instead of one long script and a shell that waits:
  - You approve each render once, on a card naming the scene, the frames, the resolution, the engine and the MP4 it will write.
  - The Studio renders it frame by frame through MCP for Blender, so Blender stays usable between frames. The panel shows the real frames done, such as `120 of 384 frames`, and Home's task shows the same.
  - The Studio's own ffmpeg encodes the MP4 into `media/`, never over a file there: it takes the next free name.
  - Stop, the end of the turn, closing the project and Quit stop the render. Nothing of a stopped render enters the project, and nothing goes on after Quit.
  - A render holds Blender for its project as the agent's other Blender calls do. Another project's agent cannot take Blender while it runs. A render asked for while another project holds Blender is refused, naming that project. The render works in a scene the project already has in Blender: its own, or yours if you let it work there. Nothing changes in Blender before you approve the render. If the open file has unsaved work the project did not make, you are asked about it next. A scene that changed after your approval is not rendered.
  - A frame that takes longer than MCP for Blender's 180 s answer limit stops the render, with a note to lower the samples or resolution.
  - The frames are kept in `.oms/jobs/<id>/` only while the render runs, beside a small record and log that stay, the twenty newest kept.
  - A render the Studio closed under is said to the agent once, which offers a fresh one.
- **Why:** A render polled from a shell showed no progress, could only be stopped by closing Blender, and left hundreds of frames in the project and its History.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0042-a-blender-render-is-a-studio-job-driven-frame-by-frame.md`, `docs/tech/blender-and-live-3d.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/blender-render.ts`, `apps/desktop/src/main/blender-render.py`, `apps/desktop/src/main/blender.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/agent/studio-mcp.ts`, `apps/desktop/src/main/workspace.ts`, `plugins/skill/film/SKILL.md`.

## 2026-12-08 — Blender works for one project at a time, in a scene of its own

- **What:** With MCP for Blender turned on, the first project whose agent uses Blender holds it until that project closes. Another project's agent is refused with the name of the project holding it, and during a turn you are asked on a card whether to release Blender to it. Before the agent changes anything in Blender, the Studio asks Blender which file and scene are open and whether they have unsaved changes, and the project works in a scene of its own, `OMS <project name>`, made beside yours and marked with a digest of the project's folder, not the folder. This happens only once you have allowed the agent's call, so a call you deny leaves Blender as it was. If the open file has unsaved work the project did not make, a card asks first: **Bind a new scene**, **Work in the open scene** or Deny, which leaves Blender as it was. Code that would replace the open file (`read_homefile`, `open_mainfile` and the like) is asked every time, and nothing that may change Blender runs while the Studio cannot ask it what is open. The cards that let a command reach the network now say it can also reach programs on this computer, such as Blender, which runs any Python sent to it.
- **Why:** Every project shares the one Blender, so one project's agent could change another's scene, or a person's unsaved one, without anyone being asked.
- **Breaking:** None. The hold is kept in memory only, for the app's run.
- **Upgrade:** Nothing. A scene the Studio makes stays in your `.blend` only if you save it.
- **Refs:** `docs/tech/blender-and-live-3d.md`, `docs/tech/mcp-servers.md`, `plugins/skill/film/SKILL.md`, `apps/desktop/src/main/blender.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/main/agent/shell.ts`, `apps/desktop/src/main/agent/claude.ts`, `apps/desktop/src/shared/api.ts`, `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-12-08 — A message sent while the agent works stays in its turn

- **What:** A message you send while the built-in agent or Claude Code is working now stays inside the turn it joins. It shows where you sent it, the turn's plan card keeps updating in place instead of a second card starting, the work before and after it belongs to the same turn, and Undo takes back the whole turn, the message included, returning the turn's first message to the composer. Such a message is kept in `.oms/agent.json` marked `steered`. A handoff to a new session still names it as your latest request.
- **Why:** The panel took a message sent mid-turn for the start of a new turn, so the next plan snapshot opened a second plan card and the earlier one stopped updating.
- **Breaking:** None. A message sent mid-turn before this release is still read as the start of a turn of its own.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `docs/design.md`, `apps/desktop/src/shared/api.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/activity.ts`, `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-12-08 — An ACP agent's refused write names the path in the project, not where the project is

- **What:** When Kimi Code, Antigravity CLI or Gemini CLI writes to a part of the project the Studio keeps (`.oms/`, `.git/`, `node_modules/` or a motion from motionhub), the refusal it is sent, and so what it tells you, now says `motions/@acme/title/index.tsx is kept by the Studio (.oms/, .git/, node_modules/ or a motion from motionhub) and may not be changed.`, as Claude Code's does, instead of the file's full path with your home folder in it. A file it reads that does not exist is named the same way, and the panel's "Editing …" and "Changed …" lines name a file in the project relative to it. A path outside the project is named as the agent gave it. A write through a symbolic link in the project is now refused, as the built-in agent's is, since it would land outside the project.
- **Why:** The refusal showed where the project and your home folder are on disk, to the agent and in the conversation.
- **Breaking:** An ACP agent can no longer write a file through a symbolic link in the project.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/architecture.md`, `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/workspace.ts`.

## 2026-12-08 — A stopped Claude Code turn keeps its usage

- **What:** When you stop a Claude Code turn, the turn's tokens and model calls are now counted from what Claude Code streamed before the stop, and the context meter shows the last call's context. Its cost is left out of the usage log, since Claude Code says the cost only when a turn ends on its own.
- **Why:** A stopped turn counted nothing, so the usage and the context meter missed the tokens it had already spent.
- **Breaking:** None.
- **Upgrade:** Nothing. Turns stopped before this stay logged with no tokens.
- **Refs:** `docs/tech/architecture.md`, `docs/tech/agent-harness.md`, `apps/desktop/src/main/agent/claude.ts`.

## 2026-12-08 — Reset replaces New conversation; past conversations go

- **What:** New conversation is now Reset, in the same place in the assistant's head. A reset keeps the whole conversation in the panel and adds a divider, "Started afresh: the agent no longer remembers what is above."; the agent's own session goes, for every agent (Claude Code's session, Codex's thread, an ACP agent's session, the built-in agent's `.oms/native-session.json`), and with it a question the agent was still waiting on, Undo of the last turn, and the tools and commands you allowed for the session. Your next message starts the agent afresh: it is given nothing from above the divider. Switching agent after a reset hands the new agent only what was said after it. Several resets in a row leave one divider. Past conversations, and the clock icon that opened them, are gone.
- **Why:** The conversation is the person's (ADR 0040): starting the agent afresh no longer has to take what was said out of sight, and one place for it leaves nothing to set aside.
- **Breaking:** Past conversations can no longer be opened in the Studio. Reset no longer empties the panel.
- **Upgrade:** Nothing to do. Each conversation an earlier release set aside stays where it was written, in the project's `.oms/conversations/<ms>.json` (the name is when it was set aside, in milliseconds), untouched and no longer read: it is JSON you can open in any text editor, its `items` the conversation as the assistant showed it, without stills.
- **Refs:** `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `docs/design.md`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/shared/api.ts`, `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-12-08 — The built-in agent compacts a long conversation, and Compress asks any agent that can

- **What:** When the built-in agent's last model call filled three quarters of the model's context window (where the Studio knows the window), its next turn starts by having the model summarise everything before the latest turn; the summary takes the place of those turns in what the model reads and in `.oms/native-session.json`, while the conversation you see keeps every item, and a divider says the conversation was compacted. Tool calls always stay with their results. A summary that fails changes nothing, and the turn's end says so, beside the turn's own notice when it has one. The summary's call counts in the turn's usage. A new Compress button in the assistant's head, beside the context meter, compacts now, as a turn of its own: the built-in agent keeps the latest turn; Codex compacts its thread (`thread/compact/start`); an ACP agent is offered it only where it lists a `compact` command. Claude Code is not offered it, since the Studio starts it with its commands turned off; it still compacts on its own.
- **Why:** A long conversation with the built-in agent ran out of the model's window; the person's own agents compact by themselves but could not be asked to.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `docs/design.md`, `apps/desktop/src/main/agent/loop.ts`, `apps/desktop/src/main/agent/builtin.ts`, `apps/desktop/src/main/agent/codex.ts`, `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-12-08 — An agent that lost its session picks up the film

- **What:** When the next message opens a new session for an agent while the conversation already has turns (Claude Code cannot resume its session, Codex its thread, an ACP agent such as Kimi Code its session; or the built-in agent's own conversation is empty), the agent is given a short handoff from the project before your message: `film.md`'s start, your latest request, the plan as it last stood, the question your message answers, and the paths of the film, the assets it uses and the latest export. A divider says "<agent> started a new session; it was given the film, the latest request and the plan." An ACP agent's old line saying it does not remember what was said is gone. A session that resumes is given nothing. New conversation now also ends the agent's process, so Claude Code no longer goes on in the session it set aside.
- **Why:** A lost session left the agent starting from nothing while the panel still showed the conversation.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/film/film.ts`, `apps/desktop/src/main/agent/claude.ts`, `apps/desktop/src/main/agent/codex.ts`, `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/workspace.ts`.

## 2026-12-08 — One conversation for every agent, kept when you switch agent

- **What:** The conversation you see is now kept the same way for every agent, the built-in one included: in `.oms/agent.json`, as the assistant showed it. The built-in agent's dividers, plans and approval cards are still there when the project opens again, and a marked frame can still be opened. Switching agent keeps the conversation and marks the switch ("Now talking to Codex."); the agent you switch to starts with no memory of its own of this project, and so does an agent you switch back to. New conversation sets the conversation aside among past conversations and clears the agent's own session, for every agent. What the built-in agent sends its model is now kept in `.oms/native-session.json`.
- **Why:** The conversation is the person's, not the agent's: an agent's own session can be lost or replaced without losing what was said.
- **Breaking:** A project made before this opens with an empty assistant and a fresh built-in agent session: its earlier built-in conversation is no longer read. A switch of agent no longer clears the conversation you see.
- **Upgrade:** Nothing to do. The earlier built-in conversation stays in `.oms/session.json`, untouched; the Studio never reads or writes that file again.
- **Refs:** `docs/adr/0040-the-visible-conversation-is-the-projects-and-a-native-session-is-replaceable.md`, `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/main/agent/builtin.ts`, `apps/desktop/src/main/agent/marks.ts`, `apps/desktop/src/main/agent/loop.ts`.

## 2026-12-08 — The built-in agent takes a message mid-turn, keeps a plan and reports its context

- **What:** A message you send while the built-in agent works joins its turn at its next step, shown where you sent it and kept in the conversation; a message sent as it finishes is answered before the turn ends. Ctrl+Enter still stops the turn and sends. The composer's hint while a turn runs says Enter adds to the turn, or sends when it ends. On work of several steps the agent writes a plan (`update_plan`), which the Studio emits as the turn's `plan`. After each model call it reports how much of the model's context window the conversation fills (`context`), with the window from the catalogue where it knows the model. Only the latest three stills go to the model whole; older ones are sent as a line naming them, and `.oms/session.json` and the panel keep every still.
- **Why:** The built-in agent could not be corrected without being stopped, and every still went again in every request.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `docs/tech/architecture.md`, `docs/adr/0039-the-built-in-agent-runs-on-the-studios-own-loop.md`, `apps/desktop/src/main/agent/loop.ts`, `apps/desktop/src/main/agent/builtin.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/models/catalogue.ts`.

## 2026-12-08 — The assistant shows the agent's plan, its context and dividers, and follows what it does

- **What:** While a turn runs, an agent's plan is a card above what it is doing: each step done, under way, to do, blocked or skipped, the one under way inked; a newer plan replaces it whole. When the turn ends the plan folds into the turn as one line, and it stays in the conversation. The assistant's head shows how much of the model's context window the conversation fills, where the agent says its window. A divider marks where a conversation was compacted, recovered, switched or reset. The Thinking, Editing, Checking, Looking row is gone: the progress card says what the agent is doing now (writing, the call under way, its plan's step), from what it reports.
- **Why:** The fixed row guessed at what the agent did; an agent's own plan and its context tell the person where the turn stands and how much room is left.
- **Breaking:** None. A conversation kept by an earlier release opens as before.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `docs/design.md`, `docs/tech/architecture.md`, `apps/desktop/src/shared/api.ts`, `apps/desktop/src/renderer/src/plan.tsx`, `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-12-08 — Claude Code, Codex and ACP agents show their plans and context in the panel

- **What:** The plan card, the context meter and the compaction divider now show what your own coding agents report. Claude Code keeps its to-do list (`TodoWrite`, which runs without asking), shown as the turn's plan rather than as a tool line; its context is read from each turn's result, and its own compaction shows as a divider. Codex's plan (with its explanation as the goal), the tokens of its latest model call against the model's context window, and its compaction show the same way. An ACP agent's (Kimi Code, Gemini CLI, Antigravity) plan shows as the plan; its context does not, since ACP's usage report is not yet stable.
- **Why:** Each of these agents already plans, counts its context and compacts on its own; the panel now shows it in the same places as for every agent.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/agent-harness.md`, `apps/desktop/src/main/agent/claude.ts`, `apps/desktop/src/main/agent/codex.ts`, `apps/desktop/src/main/agent/acp.ts`.

## 2026-12-07 — Claude Code runs commands, asking you on the Studio's card

- **What:** Claude Code, driven by the Studio, gets its shell. Its commands run in its own sandbox (macOS, Linux and WSL2) without asking while they stay in it; a command run outside the sandbox (or on Windows), an edit outside the project and any other tool it asks for is a card in the assistant with allow once and deny, never for the session. Edits in the project run as before; edits to `.oms/`, `.git/`, `node_modules/` and motions from motionhub are refused.
- **Why:** Claude Code could not install a package or run a script in the Studio, which Codex and the ACP agents could; a headless Claude Code can now ask through the Studio.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0038-claude-code-asks-through-the-studio-and-has-a-shell.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/agent/claude.ts`, `apps/desktop/src/main/agent/studio-mcp.ts`.

## 2026-12-07 — The built-in agent runs commands, in a sandbox

- **What:** The built-in agent has a `shell` tool for what its other tools cannot do: ffmpeg (the Studio's own comes first on PATH), Python, Blender, ImageMagick. On macOS (Seatbelt) and on Linux with bubblewrap installed, a command runs unasked in a sandbox that writes only in the project (never `.oms/`, `.git/` or a motion from motionhub) and its own temp folder, reaches no network and cannot read your SSH, cloud and agent credentials or the Studio's own data. A command that needs the web asks first on the approval card (allow once, allow its program for this session, deny; never for this session to a shell, an interpreter such as Python or Node, Blender, a package or build runner, or a script in the project); one that needs the whole computer is asked every time (allow once or deny). On Windows, or Linux without bubblewrap, every command asks, once at a time, and the card says it is unsandboxed (on Linux, that installing bubblewrap ends the question). Its output streams under the step; Stop ends it and all it started; the files it changed are in History with the rest of the turn.
- **Why:** Making video needs programs the Studio has no tool for, and outside agents already ran them.
- **Breaking:** None.
- **Upgrade:** Nothing. On Linux, install bubblewrap (`apt install bubblewrap`) for commands to run without a card each; on Ubuntu 24.04 and later, AppArmor must let it make namespaces.
- **Refs:** `docs/adr/0037-the-built-in-agent-runs-commands-in-a-sandbox-and-asks-beyond-it.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/agent/shell.ts`, `plugins/skill/film/SKILL.md`, `CLAUDE.md`.

## 2026-12-07 — The agent follows the project's AGENTS.md

- **What:** When a project's folder has an `AGENTS.md` at its root, the built-in agent and Claude Code are given it after the film skill at the start of each turn, and Gemini CLI when its session opens, as the person's instructions for that project (its first 8 KB, never through a symbolic link). The skill's rules on what a film may claim, what must be readable and flashing still come first. An `AGENTS.md` in the home directory is never read.
- **Why:** `AGENTS.md` is the convention coding agents share for a project's instructions; Codex, Kimi Code and Antigravity CLI already read it, and the agents that did not now get it too.
- **Breaking:** None.
- **Upgrade:** Nothing. A project's `AGENTS.md`, including one in an imported film file, now steers the agent: read it before working in a project you did not write.
- **Refs:** `docs/tech/architecture.md`, `docs/tech/plugins.md`, `apps/desktop/src/main/film/film.ts`, `apps/desktop/src/main/workspace.ts`, `plugins/agent/gemini/oms.json`.

## 2026-12-07 — An MCP server turned on mid-conversation reaches an ACP agent's session

- **What:** Turning an MCP server on or off while talking to an agent speaking ACP (Kimi Code, Gemini CLI, Antigravity) now reaches it with the next message: the Studio reopens the agent's session with the new servers, going on with the same conversation where the agent can resume or load it, and saying so in the panel when it has to start a new session instead. Before, the agent kept the servers its session was opened with until the conversation was cleared.
- **Why:** An agent that never saw a server turned on mid-conversation (MCP for Blender) worked around the missing tools on its own.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/mcp-servers.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/workspace.ts`.

## 2026-12-07 — A question stays open until it is answered

- **What:** The agent's question keeps its answers in the composer's place until the person answers it, stops the turn or starts a new conversation, even when the agent says or does more after asking, and after the project is opened again.
- **Why:** An agent that wrote more after its question (Kimi Code did) took the answers away, and the question could no longer be answered from them.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/activity.ts`, `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-12-07 — A finished turn stays finished when the Studio cannot keep part of it

- **What:** When the Studio cannot keep part of a turn the agent finished (the turn's History checkpoint, motionhub's files put back, the usage log, or the conversation), the turn keeps the agent's own outcome, and a notice under it says what was not kept, such as that Undo is unavailable for that turn. Each such failure is written to the app log with the step that failed. Before, a History that could not be saved made a finished turn of Claude Code, Codex or an ACP agent read as failed.
- **Why:** A large History failed to save in a real session, and a turn the agent completed was reported as failed.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/workspace.ts` (`finishTurn`), `apps/desktop/src/main/agent/loop.ts`.

## 2026-12-07 — Codex runs without the person's hooks, memories and skills list

- **What:** The Studio starts Codex with your own hooks, the program `notify` runs after a turn, memories, the list of your skills in the model's context, apps and plugins switched off, and web search at Codex's default (`cached`) whatever your `config.toml` says. Your global `AGENTS.md`, execution rules and a `model_instructions_file` still reach the Studio's sessions, since Codex has no setting that turns them off; your default model and effort are still used.
- **Why:** Only the Studio's settings should reach the agent (ADR 0008); a hook or notify program of yours ran on every Studio turn, and Studio turns could read and feed your memories.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0008-the-persons-own-coding-agent.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/agent/codex.ts`.

## 2026-12-07 — Long turns on Anthropic's API clear old tool results

- **What:** On Anthropic's own API, the built-in agent asks for old tool results (stills and file reads, mostly) to be cleared once a conversation passes half the model's context window, or 200k tokens if that is less. The oldest go first, in large batches; the last six and your answers to the agent's questions are kept. Nothing in the project's saved conversation changes.
- **Why:** Stills sent back as pictures make a long session grow fast; clearing the old ones lets it go on longer and keeps each call cheaper, while batches keep the prompt cache useful.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/architecture.md`, `apps/desktop/src/main/agent/model.ts`.

## 2026-12-07 — Thinking models over Chat Completions keep their reasoning

- **What:** The built-in agent keeps the reasoning a thinking model sends over Chat Completions (DeepSeek's thinking mode, Kimi's thinking models and others that send `reasoning_content`) and sends it back with each of its replies, so a turn of tool calls on such a model no longer fails with "The `reasoning_content` in the thinking mode must be passed back to the API" and the model keeps its train of thought. The reasoning is kept in the project's conversation, and is never sent to another service.
- **Why:** DeepSeek refuses a tool exchange whose reasoning is not passed back, and Kimi's thinking models expect their reasoning on every earlier reply.
- **Breaking:** None.
- **Upgrade:** Nothing. A conversation saved before keeps working; replies from before have no reasoning to send back.
- **Refs:** `docs/tech/architecture.md`, `apps/desktop/src/main/agent/openai.ts`, `apps/desktop/src/main/agent/model.ts`.

## 2026-12-07 — History keeps each file's bytes once, as a blob

- **What:** History keeps the bytes of the files a turn changed in `.oms/history/blobs/`, each once and named by its SHA-256, and the list of checkpoints in `.oms/history/entries.json`, which names them. A turn that writes many large binary files keeps its checkpoint, and a restoration checks History's copy of every file before it changes any. A file over 2 MiB is still left out of History, as media.
- **Why:** All of History was one `history.json` rewritten as one string, so a turn that wrote many binary files (renders from Blender) failed to save with `Invalid string length` and lost its checkpoint.
- **Breaking:** History from an earlier build in `.oms/history.json` is no longer read: a project opens with an empty History. The file is left where it is.
- **Upgrade:** To go back to a file in the old History, keep `.oms/history.json` (or a copy of the project) and take the file's bytes from it by hand; nothing else to do.
- **Refs:** `docs/adr/0036-history-keeps-contents-as-blobs-named-by-digest.md`, `docs/adr/0007-local-checkpoints-track-agent-source-writes.md`, `docs/tech/creator-workflow.md`, `apps/desktop/src/main/history.ts`.

## 2026-12-07 — A film imports a .glb model

- **What:** A film can import a 3D model as a `.glb` (`import ship from './media/ship.glb'`) and load it with three.js's `GLTFLoader`, in the preview, a still, an MP4 export and the web player `oms player` writes; a film file (`.oms`) keeps it. The web player's frame may now fetch its own `data:` URLs, which is how the loader reads a model there. A `.gltf` is not taken: its buffers and textures are files of their own.
- **Why:** A 3D film had to disguise a model as an image (`model.glb.png`) for the bundler to take it.
- **Breaking:** None.
- **Upgrade:** Nothing. A film that imported a model renamed to `.png` can import it as `.glb` again.
- **Refs:** `apps/desktop/src/main/film/film.ts`, `apps/desktop/src/main/film/serve.ts`, `apps/cli/web.ts`, `docs/tech/architecture.md`, `plugins/skill/film/SKILL.md`.

## 2026-12-07 — A project's Studio state is in .oms/

- **What:** The Studio keeps its own state inside a project (the film's build, the conversation, History, usage, covers, references) in `.oms/` instead of `.motion-studio/`. A new project's `.gitignore`, and the one `oms init` writes, leave out `.oms/`. Import project opens a picked folder as a project before taking a name ending in `.oms` for a film file, and refuses a `.oms` folder.
- **Why:** One name, `oms`, for everything of the Studio's: the command, the film file and now the state folder.
- **Breaking:** A project from 0.3 or before opens with a new conversation, History, usage log and cover. Its `.motion-studio/` is left where it is and no longer read; a release up to 0.3 opening a project after this one treats `.oms/` as the person's files.
- **Upgrade:** To keep a project's conversation and History, rename its `.motion-studio/` to `.oms/` before opening it, and add `.oms/` to its `.gitignore`.
- **Refs:** `docs/adr/0035-a-projects-studio-state-is-in-oms.md`, `docs/tech/architecture.md`, `apps/desktop/src/main/project.ts`.

## 2026-12-04 — 3D MCP servers, in a category of their own

- **What:** Settings, MCP Servers, filters the recommended servers by a new 3D category, with MCP for Blender (the community's server for the Blender on this computer, started through uvx with its usage records off; running Python in Blender asks first), Meshy and Tripo (3D models from text or a picture, signed in to in the browser). Test and save results and errors in Settings and the Voice panel show as toasts, and the MCP list leaves room at the foot of the page.
- **Why:** 3D models and scenes are material for a motion film, and the services that make them now offer MCP servers.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/mcp-servers.md`, `docs/tech/plugins.md`, `plugins/mcp/blender/`, `plugins/mcp/meshy/`, `plugins/mcp/tripo/`, `docs/design.md`.

## 2026-12-04 — MCP servers signed in to in the browser

- **What:** A remote MCP server that takes an account instead of a key is signed in to from its form in Settings, MCP Servers: Sign in opens the server's own page in your browser, and the Studio keeps the sign-in in the keychain and renews it. Replicate, Runway, LottieFiles, Canva and Notion join the recommended servers, and a server added by address can be signed in to the same way. A new server added by address starts with no header row.
- **Why:** Many services offer their MCP server only to a signed-in account, with no key to paste.
- **Breaking:** None.
- **Upgrade:** Nothing. `keys.json` may hold a server's sign-in, sealed, as `mcp:<id>:@oauth`; it goes when the server's address changes or the server is removed.
- **Refs:** `docs/adr/0034-a-remote-mcp-server-is-signed-in-to-in-the-persons-browser.md`, `docs/tech/mcp-servers.md`, `docs/tech/plugins.md`, `plugins/mcp/`, `apps/desktop/src/main/mcp-oauth.ts`.

## 2026-12-04 — Local MCP servers, through npx or uvx

- **What:** Settings, MCP Servers, adds a server that runs on this computer, started through the person's own Node (`npx`) or uv (`uvx`), found where their installers put them; the form says where to get either when it is missing. "Paste a configuration" reads the `mcpServers` JSON of Claude Code, Claude Desktop, Cursor or VS Code and lists its servers before adding them. MiniMax (Hailuo video and images, its key shared with the MiniMax voice) and Brave Search join the recommended servers. A local server is started on first use, again after it exits, and ended when the Studio quits.
- **Why:** Many MCP servers, Brave's and MiniMax's among them, are only local programs, and most configurations people already have start them with npx or uvx.
- **Breaking:** None.
- **Upgrade:** Nothing. `settings.json`'s `mcp` may hold a local server as `{ "transport": "stdio", "command", "args", "env" }` (the variables' names only), and a recommended one its `settings`; each variable's value is sealed in `keys.json` as `mcp:<id>:<NAME>`. A version before this one ignores a local server.
- **Refs:** `docs/adr/0033-a-local-mcp-server-runs-through-a-runtime-the-person-installed.md`, `docs/tech/mcp-servers.md`, `docs/tech/plugins.md`, `plugins/mcp/minimax/`, `plugins/mcp/brave/`, `apps/desktop/src/main/mcp-stdio.ts`, `CLAUDE.md`.

## 2026-12-04 — Recommended MCP servers, installed in one click

- **What:** Settings, MCP Servers, lists the servers installed (with each one's mark, state and switch) above the servers the Studio recommends: fal for video and images, Exa, Tavily, Firecrawl and Perplexity for research, and GitHub's read-only tools for data. Each card says what it needs (a key, an optional one, and whether it is paid by use); Install opens its form with the vendor's steps and its key, and Uninstall takes the key with it. A call to a tool that spends the person's credit says so on its card. The positioning says that generating through a service the person connected is their choice.
- **Why:** Adding a server by its address and headers asks the person to know how each vendor wants its key; the services that matter most for making a film should take one paste.
- **Breaking:** None.
- **Upgrade:** Nothing. `settings.json`'s `mcp` may hold a recommended server as `{ "catalogue": true, "enabled", "tools" }` under its id, and `keys.json` its key as `mcp:<id>:<header>`. The recommended servers are optional plugins, not installed until the person installs one.
- **Refs:** `docs/tech/mcp-servers.md`, `docs/tech/plugins.md`, `plugins/mcp/`, `apps/desktop/src/main/providers.ts`, `docs/prd/positioning.md`.

## 2026-12-03 — Each MCP tool allowed, asked or off, and what it makes kept in the project

- **What:** Editing an MCP server in Settings lists its tools, each allowed, asked or off; a read-only tool is allowed by default and every other one asks, and an off tool is offered to no agent. While a tool runs the assistant says which one it is waiting for, with its progress. A picture, sound or file a tool answers with is saved in the project's `media/` and the agent is told how to use it; a link a tool answered with (a generated video, say) can be fetched into `media/` by the agent's new `save_media`. Kimi Code, which stops waiting for an MCP call at 60 s, gets a longer call's result through the Studio's `wait` tool.
- **Why:** Asking before a search every time wears the person out, and a tool that generates a video is no use to a film until its file is in the project.
- **Breaking:** None.
- **Upgrade:** Nothing. `settings.json`'s `mcp.<id>` gains `tools`, the choices that differ from the default; an older version ignores it. The Kimi Code plugin's manifest gains `mcpTimeout` and is installed again on its own.
- **Refs:** `docs/tech/mcp-servers.md`, `apps/desktop/src/main/mcp.ts`, `apps/desktop/src/main/agent/studio-mcp.ts`, `plugins/agent/kimi/oms.json`.

## 2026-12-03 — The person's own MCP servers, for every agent

- **What:** Settings has a new section, MCP Servers, for adding a remote MCP server by its address, with headers such as an API key, and testing it. Its tools are offered to the built-in agent, Claude Code, Codex and ACP agents, which reach them through the Studio. Before each call, the assistant shows a card naming the server, the tool and what it is sent, with three answers: allow once, allow for the session, or deny.
- **Why:** A film often needs something from outside the project, such as research, a brief or data. Many services ship an MCP server, and the Studio should be the one place that holds their keys and asks before using them.
- **Breaking:** None.
- **Upgrade:** Nothing. `settings.json` gains `mcp` (each server's name, address, header names and whether it is on), and `keys.json` gains `mcp:<id>:<header>` values, sealed like every other key. An older version ignores both.
- **Refs:** [ADR 0032](docs/adr/0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md), `docs/tech/mcp-servers.md`, `apps/desktop/src/main/mcp.ts`, `apps/desktop/src/main/agent/studio-mcp.ts`.

## 2026-12-02 — `check` warns of a scene whose picture is not drawn from its time alone

- **What:** After its frames, `check` (in the Studio and `oms check`) draws the middle of the first, the middle and the last scene again, latest first, and warns of a scene whose picture comes out visibly different: one drawn with `Math.random`, a clock, a CSS animation or a canvas never cleared. It is a warning ("Worth a look") and does not stop an export. The film skill says so.
- **Why:** The export draws frames out of order on several pages at once, so such a film flickers or jumps in the MP4 while its preview looks right; nothing caught it before the person watched the export.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/film/review.ts`, `plugins/skill/film/SKILL.md`, `docs/tech/creator-workflow.md`.

## 2026-12-02 — The agent writes a film's intent in `film.md`, and plans by what changes, not by line

- **What:** Before it writes a new film, or takes one in a new direction, the agent (the Studio's and `oms`'s) writes `film.md` at the project's root: who the film is for, a benchmark and what to take from it and what not, three ways to tell it and the one taken, the takeaway, the hook, the signature moment, the look, the tempo when the person gives music, and what to avoid. It reads the file again on every turn; the person may change it. When no look was given and two would make different films, the agent offers three directions that differ in kind. It plans each scene by what the viewer sees change and what carries over from the scene before, not a title card a sentence, and asks of its stills whether the picture still says what the lines say with the captions covered. The film skill's import example names `media/`, where a project's files are, not `assets/`.
- **Why:** Without a written intent an agent, a weaker model most of all, falls back on its most worn idea, and an explainer drawn line by line becomes slides with moving decoration; both are what people who make films with agents report as the common failure.
- **Breaking:** None. A person's own `film.md` at a project's root is read by the agent as the film's intent.
- **Upgrade:** Nothing for the Studio, which takes the new skill with its next version; nothing for a skill installed by `npx skills add`; an `oms install` skill takes it from the next oms release.
- **Refs:** `plugins/skill/film/SKILL.md`, `apps/cli/skills/oms/SKILL.md`, `apps/cli/skills/oms/references/craft.md`, `apps/cli/skills/oms/references/review.md`, `docs/tech/creator-workflow.md`.

## 2026-12-02 — The film skill suggests how to draw each layer, and leaves the choice to the agent

- **What:** The film skill (the Studio's and `oms`'s) says how to choose a way to draw each layer: weighed from what the person asked for, the motion the film draws in, what the picture needs and what it costs to make and export. Its usual starting points are HTML and CSS for words and interface, SVG for icons, lines and charts, a 2D canvas redrawn whole each frame for particles, pixel art and patterns, a fragment shader for surface (grain, a CRT's curve), three.js for real depth, and found media for real places and people. The agent may take another way, or a library whose licence allows it, when that serves the film better, and says why in its plan. `oms`'s drawing guide adds what each choice costs in the Studio (words drawn as pixels go unchecked and cannot be picked; WebGL exports slowly without a GPU) and recipes for a canvas, a shader over or through the picture, and a hand-drawn line that boils.
- **Why:** The skill said only "SVG, HTML for text, a canvas for thousands of particles, three.js for 3D", so an agent had little to go on when a picture needed texture, pixel art or a hand-drawn line, and a weaker model tended to reach for the same way every time.
- **Breaking:** None.
- **Upgrade:** Nothing for the Studio, which takes the new skill with its next version; nothing for a skill installed by `npx skills add`; an `oms install` skill takes it from the next oms release.
- **Refs:** `plugins/skill/film/SKILL.md`, `apps/cli/skills/oms/film-format.md`, `apps/cli/skills/oms/references/drawing.md`.

## 2026-12-02 — OpenMotionStudio v0.3.0

- **What:** A release with everything since v0.2.0. A project's agent may be Kimi Code, Antigravity CLI or Gemini CLI as well as Claude Code and Codex, each a plugin installed or uninstalled in Settings → Plugins. A model service is picked from a catalogue (Anthropic, OpenAI, Google Gemini, DeepSeek, Kimi, MiniMax, Qwen, GLM, Volcano Engine, SiliconFlow, OpenRouter, Ollama, LM Studio, or any by its address): its region and billing, then only a key, and only models that read images and call tools. The assistant's agent menu lists the coding agents and the model services side by side, each opening its models, price and effort. Local agents, model providers and voice services in Settings are each a list, every service its own page; Plugins says which are set up and opens each one's page. Every service shows its own mark. Six starter films; reference videos the agent studies; pictures, clips and sounds a film may use commercially; anonymous usage statistics, on unless turned off. A voice sample plays again, and MiniMax's speech reaches its audio. Installers for macOS (Apple silicon and Intel), Windows (x64) and Linux (x64 and ARM64 AppImages) are on GitHub Releases.
- **Why:** These changes reached `main` after v0.2.0, and the people using a release had none of them; a minor version because they add features, not only fixes.
- **Breaking:** A saved model service whose model is not known to read images and call tools asks for another model before the agent runs on it (see "A model service is a maker, an account, a key and a model that reads images" below). Nothing else.
- **Upgrade:** Install v0.3.0 over v0.2.0, or let the app download it and restart. Projects and settings carry over.
- **Refs:** `apps/desktop/package.json`, the entries below dated after 2026-11-24.

## 2026-12-02 — MiniMax’s voice asks for its region as model services do, and says a Token Plan key will do

- **What:** MiniMax’s voice settings ask for its Region, Mainland China or International, as a row of buttons (it was a Site picked from a list by domain). Its guide says a pay-as-you-go key or a Token Plan’s Subscription Key will do, speech sharing the plan’s allowance with text, and Open MiniMax’s keys opens the key page of the region chosen (the one it opened had moved). A voice plugin’s choice may now name, for each value, the page where its key is made.
- **Why:** A model service’s region and plan are chosen as buttons; a voice should read the same. For speech a plan and pay as you go differ only in the key, at the same address, so there is no billing to choose.
- **Breaking:** None: the region is stored as before (`china` or `global`).
- **Upgrade:** Nothing.
- **Refs:** `plugins/voice/minimax/oms.json`, `plugins/sdk/plugin.ts`, `docs/tech/plugins.md`.

## 2026-12-02 — Local agents, model providers and voice services are each a list, and each service its own page

- **What:** In Settings, Local Agents, Model Providers and Voice Services list their services in one sheet, each row with its state (a word and a dot) and a chevron. A row opens that service's own page, with the way back to the list above its heading; Add a provider opens a page that starts from the service tiles. The agent menu's and Plugins' Set up open on that page. Nothing in a list is shown selected.
- **Why:** The services sat as cards above a form that changed with the one selected, so what was being set up was hard to tell, and the selected card turned solid ink, hiding its state.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`, `apps/desktop/src/renderer/src/settings.tsx`.

## 2026-12-02 — A model service is a maker, an account, a key and a model that reads images

- **What:** Models → Add shows the model services as tiles: Anthropic, OpenAI, Google Gemini, DeepSeek, Kimi, MiniMax, Qwen, GLM, Volcano Engine, SiliconFlow, OpenRouter, Ollama and LM Studio. A maker with more than one way in asks for its region (Mainland China or International) and billing (pay as you go, or its Coding Plan or Token Plan); then the key, and a default model from a list that shows its context and price. A service is set up once: the assistant's agent menu lists the coding agents and the model services, each under its own name (one that cannot run is greyed out, says why, and only its Set up button opens its settings), and opens each to pick its model from a list (with its price on the right where it is paid by the token) and, for a coding agent, its effort from a row of all of them; a service by its address lists only the models it does not say cannot read images or call tools. Name, protocol and address are filled in and folded away. Any other service is added by its address, its models listed on asking. The list comes from a snapshot of models.dev the Studio ships (`pnpm models` takes a new one), and holds only models that read images and call tools; a model added by its address, or on this computer, is shown a picture and must say its colour. The built-in agent always sees its stills and your marks as pictures. Model presets are no longer plugins: Settings → Plugins' Model Providers tab lists the services the Studio has, with nothing to install, each with a Set up that goes to adding it, or, for one already set up, its state and a way to its page, and its tabs follow the order Settings lists them, local agents first. A stored key is sent only to the address it was saved for: a provider whose address changes asks for its key again.
- **Why:** Connecting a service took three places and six fields, most of them known before anything was typed, and none of them helped choose the model; a maker's mainland, international and plan accounts each need their own address (ADR 0031).
- **Breaking:** A saved provider whose model is not known to read images and call tools (one its service does not list, or one added by its address before this) is shown as needing a model, and the agent does not run on it until another is picked, or until it answers the picture test. The "model reads images" setting is gone.
- **Upgrade:** Nothing for a provider on a model that reads images. Otherwise open Models, pick a model from the list (or save a provider added by its address again so its model is shown the picture), and use it as before. The copies of model presets an earlier version installed in userData/plugins/model/ are removed at start.
- **Refs:** `docs/adr/0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md`, `docs/tech/model-services.md`, `apps/desktop/src/main/models/`, `apps/desktop/scripts/models.mjs`, `apps/desktop/src/renderer/src/model-service.tsx`.

## 2026-12-01 — Kimi Code, Antigravity CLI and Gemini CLI as a project's agent, each a plugin

- **What:** Every coding agent is now an agent plugin naming a protocol the Studio speaks: Claude Code and Codex on their own, and, new, Kimi Code (`kimi acp`), Antigravity CLI (`agy acp`) and Gemini CLI (`gemini --acp`) on the Agent Client Protocol, installed from Settings → Plugins → Local Agents. The Studio does an ACP agent's file work inside the project itself, gives it no terminal, puts each command it wants to run to you as a card, never sends its own commands (such as Kimi's `/yolo`), and says when the agent's own settings trust a folder holding the project, where it writes without asking. Each agent shows its own mark.
- **Why:** Many people already use one of these agents; each now needs a manifest, not a module of its own (ADR 0030).
- **Breaking:** None. Claude Code and Codex keep their settings, under the same names in `settings.json`.
- **Upgrade:** Nothing. To use Kimi Code, Antigravity CLI or Gemini CLI, install its plugin in Settings → Plugins → Local Agents, then pick it at the top of the assistant. Gemini CLI no longer takes a personal Google sign-in: it needs a Gemini API key or a Code Assist Standard or Enterprise account.
- **Refs:** `docs/adr/0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md`, `plugins/agent/`, `apps/desktop/src/main/agent/acp.ts`, `apps/desktop/src/main/agent/harness.ts`, `docs/tech/plugins.md`.

## 2026-12-01 — Messages float over the top of the window

- **What:** "Settings saved." (providers, voices and the general preferences), a setting changed in another window, a preference that could not be saved, an export's result and errors show as one kind of toast over the window's top centre, fading in and out; one that only reports leaves by itself (Settings saved after 2.5 s), one that needs you stays until dismissed.
- **Why:** Settings' message sat in the page above its title and pushed it down, and the other messages appeared in the bottom corner, each its own way.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/toast.tsx`, `apps/desktop/src/renderer/src/styles.css`, `docs/design.md`.

## 2026-12-01 — Every service shows its own mark

- **What:** Each voice and model preset plugin carries its service's icon (`icon.svg` and a brand colour in its `oms.json`), and the Studio draws it wherever the service is named: Settings' providers, presets, voices and plugins, the voice view, and the model menu. A saved provider shows the mark of the preset at its address. OpenAI, Azure, ElevenLabs, Kimi, Qwen and GLM have marks for the first time.
- **Why:** Six services showed only their initials, and the marks lived in the renderer apart from the plugins that name the services.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `plugins/ICONS.md`, `plugins/*/*/icon.svg`, `apps/desktop/src/renderer/src/provider-logo.tsx`, `docs/tech/plugins.md`.

## 2026-12-01 — Settings installs and uninstalls plugins

- **What:** The Studio's voices (Azure, ElevenLabs, MiniMax, OpenAI), model presets and the film skill are its own plugins (ADR 0028), installed into `userData/plugins/` from the catalogue the Studio carries and checked against its digests at every start (ADR 0029). Settings → Plugins installs and uninstalls them; three presets are offered and not installed by default: Kimi, Qwen and GLM. The model protocols stay the Studio's own code.
- **Why:** So a voice or a provider can be added or removed without a new feature in the Studio, by the mechanism a plugin downloaded later will use.
- **Breaking:** None: the first start installs every plugin v0.1 had built in, and `settings.json` and `keys.json` keep their shape. Uninstalling a voice that was set up removes its settings and key, after asking.
- **Upgrade:** Nothing. Deleting `userData/plugins/` puts the Studio's own plugins back on the next start.
- **Refs:** `plugins/`, `apps/desktop/src/main/plugins/`, `docs/adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md`, `docs/adr/0029-a-plugin-is-installed-from-a-catalogue-the-studio-trusts.md`, `docs/tech/plugins.md`.

## 2026-12-01 — Everything clickable shows the hand

- **What:** Checkboxes, the labels that toggle them and switch rows show the hand cursor, as buttons, disclosures, switches and sliders do, from one rule; a disabled control shows none.
- **Why:** Only buttons and a few controls set it one by one, so a checkbox and the row of a switch in Settings looked unclickable.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/styles.css`, `docs/design.md`.

## 2026-12-01 — The panels resize by dragging again

- **What:** The assistant (280 to 560 px), the project tools (280 to 480 px) and the timeline (120 to 420 px) resize by dragging their edges again. The timeline is the height it is dragged to and the stage takes the rest, instead of the timeline taking whatever the stage left.
- **Why:** Each handle sat in the gap beside its panel but inside it, and the panel clips what it holds, so no handle could be seen or grabbed; and the timeline's dragged height was only its least, so in a tall window dragging it changed nothing.
- **Breaking:** None
- **Upgrade:** Nothing: a height kept from before is used as the timeline's height.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`, `apps/desktop/src/renderer/src/layout.tsx`, `docs/design.md`.

## 2026-12-01 — The stage's play bar keeps its buttons' size

- **What:** The buttons under a film keep their size however narrow the stage is, and play stays round; as the stage narrows it drops the film's size and rate, then the tools' names, then the film's length.
- **Why:** The bar's buttons shrank with it where its labels no longer fitted, which squeezed play into an oval.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/styles.css`, `docs/design.md`.

## 2026-12-01 — The editor's stage shows its picture again

- **What:** The editor's stage draws the film's picture again, above its play bar.
- **Why:** The Reference view wrapped the film's picture in a `stage-solo` box, a name the pill of one layer drawn alone already had; the pill's rules won, so the picture shrank into a small box at the top of the stage and the play bar rose to the top.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/preview.tsx`, `apps/desktop/src/renderer/src/styles.css`, the entry for the Reference view.

## 2026-11-30 — Leaving a page or a window stops what it plays

- **What:** A page or a window the person leaves stops everything it plays: the film, a template's video, a voice sample, an asset's sound, a reference. It stops on another page (Settings, the code, voices or motions in the stage's place), on another Studio window taking the focus, and on a window covered, hidden, minimised or closed. Going to another application leaves it playing.
- **Why:** A template kept playing with its sound behind the editor it had just opened or in a hidden or minimised main window, and the editor stopped only its film, so samples and sounds went on out of sight.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/main/index.ts`, `apps/desktop/src/renderer/src/preview.tsx`, `docs/design.md`, `docs/tech/architecture.md`.

## 2026-11-30 — A template's preview plays its sound

- **What:** An opened template plays with its sound, on at first, with a switch beside play that turns it off and on; the cards stay silent. The bundled template videos now carry their sound.
- **Why:** Templates come with music, effects and narration, and a preview without them did not show what the copy would be.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/scripts/render-templates.mjs`, `docs/design.md`.

## 2026-11-30 — The Mac window loses its title bar again

- **What:** On macOS the window has no title bar again: its buttons sit over the top bar of each page and the logo starts at the window's left edge.
- **Why:** Moving windows into workspaces (2026-11-15) dropped `hiddenInset` from the window while the pages still left the buttons room, so a title bar sat above a blank gap left of the logo.
- **Breaking:** None
- **Upgrade:** Nothing
- **Refs:** `apps/desktop/src/main/index.ts`, `docs/design.md`.

## 2026-11-30 — oms 0.3.2

- **What:** `@motionhub/oms` 0.3.2 on npm. Its skill names motionhub's own motions by their `@motionhub` scope (0.3.1's example, `@iamsuosi/plumb-line`, no longer resolves), carries the stricter craft and review rules (kinds of film, honest pictures, three more review questions; the entry of 2026-11-27) and says a remake shows the person's own product; its build refuses an import from `.motion-studio/` and a copy of a reference video (the entry below).
- **Why:** An agent following 0.3.1's skill was told to take a motion that motionhub.dev no longer has under that name, and terminal agents did not get the rules the Studio's agent already had.
- **Breaking:** A film that imported a file from `.motion-studio/` no longer builds with `oms`.
- **Upgrade:** `npm install -g @motionhub/oms@latest`, then move the installed skill folder aside (`~/.claude/skills/oms` or `~/.codex/skills/oms`) and run `oms install claude` or `oms install codex` again for the new skill.
- **Refs:** `apps/cli/package.json`, [publishing oms](docs/ops/publishing-oms.md), the entries below of 2026-11-30 and 2026-11-27.

## 2026-11-30 — Reference videos the agent studies, never the film

- **What:** A person can give the agent videos to study: Add a reference video… in the composer's + menu, or a video dropped on the workspace. The Studio keeps each in the project's `.motion-studio/references/` under its hash, with its length, size, rate, sound and cuts in `.motion-studio/references.json` (up to 10 a project, 10 minutes and 2 GB each), and adds it to the next message; the @ picker lists them under References. The agent looks at one with the new `study_reference` tool (built-in, and on the Studio's MCP server for Claude Code and Codex): frames tiled into one picture, with their times and the cuts. Given a reference the first time, every agent writes its look as a motion of the project's own and its shots in `shots.md`, and asks the person to confirm the shots before it writes the film. The stage's Reference view (R) plays the reference beside the film on the same playhead, at an offset kept for each reference, and the timeline draws its cuts and sound on a lane of its own. A film's build now refuses any import from `.motion-studio/` and any video that is a copy of a reference. The project's title menu moves the references to the trash.
- **Why:** "Make one like this" was described in words, which lose what the person liked: the cut points, the holds, the order of the reveals ([ADR 0027](docs/adr/0027-a-reference-video-is-studied-never-shown.md)).
- **Breaking:** A film that imported a file from `.motion-studio/` no longer builds; nothing the Studio wrote did.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/references.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/desktop/src/main/film/film.ts`, `apps/desktop/src/main/film/film.md`, [ADR 0027](docs/adr/0027-a-reference-video-is-studied-never-shown.md).

## 2026-11-27 — The oms skill guards claims, holds and the review more closely

- **What:** The `oms` skill's craft guide adds starting beats for seven kinds of film (ad, tutorial, before and after, data story, offer, kinetic type, logo), rules for a hook, still text while it is read, few beats, one call to action, a held last picture and at most three flashes a second, and widens "Honest pictures": no invented quote, review, price, code, deadline, spec or feature, the product's real screens and supplied logo, generated people and documents said to be generated, before and after framed alike. Its review asks three more questions: every claim given, text still and clear, the story read with the sound off. Every agent, the Studio's included, now holds these claims, legibility and the flash limit whatever motion a film draws in; a motion still decides durations, easings and layout ([ADR 0026](docs/adr/0026-a-motion-decides-the-look-not-what-a-film-may-claim.md)).
- **Why:** Terminal agents could make a promo with a made-up review or price, or move words while they were meant to be read; the rules are adapted from openmotion's recipes (Apache-2.0).
- **Breaking:** None.
- **Upgrade:** Nothing for a skill installed by `npx skills add`; an `oms install` skill takes it from the next oms release.
- **Refs:** `apps/cli/skills/oms/references/craft.md`, `apps/cli/skills/oms/references/review.md`, `apps/desktop/src/main/film/film.md`, [ADR 0026](docs/adr/0026-a-motion-decides-the-look-not-what-a-film-may-claim.md).

## 2026-11-27 — Six starter films, each showing what the Studio can do

- **What:** Home's three templates, which were one film with three titles, are six distinct films of about 20 seconds, each a whole short film with its own score or bed: **Kinetic type** (one face's weight axis cut to a 120 BPM score: a whisper, a shout, a weight wave, a word a beat, a breath, a close), **A narrated explainer** (how a rainbow forms, from the sky to one drop and back, in four steps, with its narration's clips in `voice/` and captions lit word by word; it speaks with no voice provider set up), **A story in numbers** (the United Nations' years to each billion people, counted to their real values, the population curve since 1800 and the UN's projection to its peak, the source on screen) **Cut to the beat** (a film timed to a CC0 track made for it, through `<Sound>`), **A top five** (a countdown drawn from one table, a scene a place with each item as a disc to scale, then the board; here NASA's diameters of the five largest planets) and **An event announcement** (date, place, programme, speakers laid out for their number, and how to come, from one block of sample details). Each is a folder of `apps/desktop/resources/templates/`, copied whole into the new project with its face, its sound (effects made with `oms sound`, a track or a narration) and their licences. A card rests on a film's frame at 1.5 s.
- **Why:** The old templates showed none of what the Studio does; a person starting from one learns nothing about narration, captions or sound, and none could be reused by changing its content.
- **Breaking:** None. Projects made from the old templates are independent copies and stay as they are.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/examples.ts`, `apps/desktop/resources/templates/`, `apps/desktop/scripts/render-templates.mjs`.

## 2026-11-27 — Anonymous usage statistics, on unless turned off

- **What:** A packaged Studio counts a fixed list of events in PostHog: the app starting, a project opened, a motion added from the hub, an agent turn (agent, outcome, model id, seconds, tool calls, tokens as an order of magnitude) and an export finished, failed or cancelled, with the Studio's version, system, chip and language. Under a random id kept in `settings.json`, with no profile kept and IP addresses dropped; never a path, a name, a brief, a prompt, a reply or a key. Settings → General → "Share anonymous usage statistics" turns it off.
- **Why:** Without it the makers could not tell how the Studio is used or how often an export fails.
- **Breaking:** None.
- **Upgrade:** Nothing; to share nothing, turn the switch off in Settings → General.
- **Refs:** [ADR 0025](docs/adr/0025-the-studio-counts-anonymous-usage-unless-turned-off.md), `apps/desktop/src/main/statistics.ts`.

## 2026-11-26 — oms 0.3.1

- **What:** `@motionhub/oms` 0.3.1 on npm, with `oms media search` and `oms media use` (the entry below): pictures, clips and sounds a film may use commercially, from Wikimedia Commons and Openverse, with their credit in `media/credits.json`.
- **Why:** Terminal agents could not find a real place's picture or sound for a film; the Studio's agent now can, and people who install `oms` from npm had no way to.
- **Breaking:** None.
- **Upgrade:** `npm install -g @motionhub/oms@latest`, then move the installed skill folder aside (`~/.claude/skills/oms` or `~/.codex/skills/oms`) and run `oms install claude` or `oms install codex` again for the skill's new commands.
- **Refs:** `apps/cli/package.json`, [publishing oms](docs/ops/publishing-oms.md), the entry below.

## 2026-11-26 — The agent finds pictures, clips and sounds a film may use commercially

- **What:** The Studio's agent (built-in, and Claude Code or Codex through the Studio's tools) has `search_media` and `use_media`, and `oms` has `oms media search <image|video|sound> <words…>` and `oms media use <id> <folder> --name <name>`. They search Wikimedia Commons and Openverse (Freesound's sounds, Flickr's pictures and more) and offer only public domain, CC0, CC BY and CC BY-SA files; `use_media` asks the source for the licence again, takes the file into `media/` (a picture at most 1,920 wide; a clip cut to at most 30 s and made H.264 without sound; a sound cut, levelled to -16 LUFS so a `<Sound>`'s volume means the same for any file, and made AAC) and keeps its credit in `media/credits.json`, saying how to credit it and that a share-alike picture is shown whole.
- **Why:** A film about a real place or event could only draw it: no photograph of it, no sound of it. VisoTalk's `asset search` found pictures only; this also finds the sound of a place and recorded clips, and records each file's credit where a publisher can read it.
- **Breaking:** None.
- **Upgrade:** None in the Studio. Terminal agents: oms 0.3.1 (the entry above).
- **Refs:** `apps/desktop/src/main/media.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/cli/oms.mjs`, `apps/desktop/src/main/film/film.md`.

## 2026-11-26 — oms 0.3.0

- **What:** `@motionhub/oms` 0.3.0 on npm, with everything since 0.2.0: a web player carries its clips as files beside `frame.js`, and plays them while it plays (the two entries below).
- **Why:** A film with recorded clips made a player too large for a host's per-file limit, and played at a few frames a second; people who install `oms` from npm had neither fix. A minor version, since a player folder with clips no longer plays opened from disk.
- **Breaking:** A player folder of a film with a `<Video>` must be served, not opened from disk (the entry below).
- **Upgrade:** `npm install -g @motionhub/oms@latest`, then write the player again (`oms player`).
- **Refs:** `apps/cli/package.json`, [publishing oms](docs/ops/publishing-oms.md), the two entries below.

## 2026-11-26 — The web player plays its clips instead of seeking each frame

- **What:** While oms's web player plays, a film's `<Video>` clips play beside its time, as in the Studio's preview; paused or scrubbed, each shows its exact frame again. A clip at a `playbackRate` slower than a browser plays (below 1/16) is held on its frame while the film plays, in the preview too, instead of failing the film.
- **Why:** The player moved every clip to each frame and waited for it to decode: a film with a phone recording beside a desktop one played at 3 to 9 frames a second, with callouts drawn over the clips running ahead of them. The same section now plays at 30.
- **Breaking:** None. A still, an export and the paused player draw the exact frame as before; while playing, a clip may be up to 0.15 s off the film's time before it is put back.
- **Upgrade:** Build the player again (`oms player`).
- **Refs:** `apps/cli/player.ts`, `apps/desktop/src/preview/core.tsx`, `apps/desktop/src/preview/footage.tsx`, [architecture](docs/tech/architecture.md).

## 2026-11-26 — A web player carries its clips as files beside frame.js

- **What:** `oms player` and `oms preview` write each recorded clip a film imports as a file of its own, `clips/<hash>.mp4` or `.webm`, instead of a base64 `data:` URL inside `frame.js`; the player fetches them as the page opens, plays once they are in, and hands each to the sandboxed frame as a Blob when it asks (`oms:clip`). The frame still loads nothing from the host. Faces and images stay in `frame.js`.
- **Why:** A film with several screen recordings made `frame.js` 15 to 17 MB, which a host with a per-file limit refused (an artifact allows 16 MB a text file); a ten-clip marketing film had its footage recompressed to fit. Now no file is larger than the largest clip, and clips download a third smaller.
- **Breaking:** A player folder of a film with a `<Video>` no longer plays opened from disk (a `file:` page cannot fetch its clips, and says so): serve the folder, or use `oms preview`. A film without clips is unchanged.
- **Upgrade:** Write the player again with `oms player` to split the clips out of an existing folder.
- **Refs:** ADR 0024, `apps/cli/web.ts`, `apps/cli/player.ts`, `apps/desktop/src/preview/footage.tsx`, `docs/tech/architecture.md`.

## 2026-11-25 — General settings make the next update step clear

- **What:** Studio updates shows the installed version, check result and next action together, with distinct checking, downloading, success and failure feedback. Automatic checks use the same switch as General's other immediate preferences, and the interface is translated in Chinese.
- **Why:** The version, check button and result were separate rows, making the current state and next step hard to scan; the update preference also looked different from the switches beside it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/updates.tsx`, `apps/desktop/src/renderer/src/styles.css`, [design](docs/design.md).

## 2026-11-25 — The agent menu shows each agent's mark and Claude's model versions

- **What:** The composer's agent menu leads each row with its mark: Claude Code's and Codex's own, and for the built-in agent the icon of the service its model is reached through (Anthropic, DeepSeek, Gemini, MiniMax, Ollama, OpenRouter, LM Studio, from Simple Icons; initials for any other). Claude Code's models are named with their versions (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5). The website's hero film is an OMS film again, shot from an explainer of the Moon's phases (`apps/desktop/scripts/shoot/promo`).
- **Why:** In the menu the agents were names alone, hard to tell apart at a glance, and "Opus" did not say which Opus.
- **Breaking:** None.
- **Upgrade:** Nothing. The names follow what Claude Code's aliases run: change them in `CLAUDE_MODELS` when a new model ships.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/renderer/src/provider-logo.tsx`, `apps/desktop/src/renderer/src/provider-icons/`, `apps/desktop/src/main/agent/claude.ts`.

## 2026-11-25 — Applying a motion new to the project restyles the film

- **What:** Apply to the video, for a motion from motionhub the project does not hold yet, takes it into the project and then asks the agent to restyle the film with it, as it does for one already held. The website's hero film is shot again from one take through the whole Studio (describe, look, mark, voice, export) and cut into eight captioned chapters, in English and in Chinese (`apps/desktop/scripts/shoot`).
- **Why:** The library asked the agent while the workspace still held the assistant disabled for the import, so the request was dropped: the motion was added and the film never changed. The shoot of the website's film found it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`, `apps/desktop/scripts/shoot/runner.cjs`, `apps/desktop/scripts/shoot/cut.py`.

## 2026-11-24 — oms 0.2.0

- **What:** `@motionhub/oms` 0.2.0 on npm, with everything since 0.1.0: films play recorded clips (`<Video>`); `oms render` draws on the GPU where it can be and says which path it drew on (`OMS_RENDER_GPU=0` or `1` to choose); a frame's limit counts only the time the computer is awake, and a Chrome that does not answer when it is closed is killed; `oms pack` leaves out the project's dot-folders and names them; `oms font` cuts in the words a film imports from outside its folder.
- **Why:** These changes reached `main` after 0.1.0, and people who installed `oms` from npm had none of them; a minor version because they add features, not only fixes.
- **Breaking:** An export's pixels now depend on the machine's GPU and driver; `OMS_RENDER_GPU=0` gives the software frames, the same everywhere.
- **Upgrade:** `npm install -g @motionhub/oms@latest`, and update the skill (`npx skills update oms -g`, or `oms install` again).
- **Refs:** `apps/cli/package.json`, [publishing oms](docs/ops/publishing-oms.md), the entries below from 2026-11-23 to 2026-11-24.

## 2026-11-24 — OpenMotionStudio v0.2.0

- **What:** A release with everything since v0.1.3: the Studio exports in headless Chrome, several stages at once, drawn on the GPU where it can be; an export keeps running with the window hidden and can be cancelled while a frame hangs; a film travels as one `.oms` file, opened from the system or with Import project, without the project's dot-folders; films play recorded clips (`<Video>`) and keep a recorded narration; the assistant picked on Home is the new project's; updates are downloaded in the app and installed on restart. Installers for macOS (Apple silicon and Intel), Windows (x64) and Linux (x64 and ARM64 AppImages) are on GitHub Releases.
- **Why:** These changes reached `main` after v0.1.3, and the people using a release had none of them; a minor version because they add features, not only fixes.
- **Breaking:** An export's pixels now depend on the machine's GPU and driver (`OMS_RENDER_GPU=0` gives the software frames, the same everywhere); a film with mono sounds or a synthesized narration exports 3 dB louder in those parts; an MP4 from a film with `<Film captions>` has no subtitle track, its `.srt` beside it as before.
- **Upgrade:** Install v0.2.0 by hand over v0.1.3 from GitHub Releases or openmotion.studio; later releases arrive in the app. The Windows installer stays unsigned until SignPath is set up.
- **Refs:** `apps/desktop/package.json`, the entries below from 2026-11-20 to 2026-11-24.

## 2026-11-24 — Cancel stops an export whose frame never comes

- **What:** Cancel on "Exporting n%" stops the export at once, and frees the Studio, even while a stage is waiting for a frame its Chrome never gives back; a headless Chrome that does not answer when it is closed is killed 5 s on, in the Studio and in `oms`.
- **Why:** An export of the UTMB example hung on a frame; its cancel was seen only between frames, and closing a Chrome that no longer answered waited for it forever, so "× Exporting 38%" did nothing.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/main/film/chrome.ts`.

## 2026-11-24 — The assistant picked on Home is the new project's

- **What:** The marks of the assistants ready under Home's prompt are a choice, the first picked unless the person clicks another; Start creating opens the new project with that agent, and its brief goes to it as soon as the film is ready.
- **Why:** Choosing Claude Code under the prompt opened the project with "Set up a model" selected (the built-in agent, with no model), and the brief waited until the agent was picked again in the project.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/main/index.ts`, [design](docs/design.md).

## 2026-11-24 — An export runs to its end with the Studio's window hidden and the computer left alone

- **What:** While an export runs, the Studio holds a power request (`prevent-app-suspension`): the computer does not sleep under it, and macOS does not put a Studio with its window hidden into App Nap. A frame's 60 s limit counts only the time the computer is awake, so an export that was asleep with the computer (a lid closed) carries on when it wakes, in the Studio and in `oms`.
- **Why:** The UTMB example's export ran from the evening with its window behind other apps, reached 38 % and failed the moment the laptop woke from standby: the frame on its way when it slept had "taken longer than 60 s".
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/main/film/chrome.ts`.

## 2026-11-24 — A film file leaves out the project's dot-folders, and says so

- **What:** Film file (.oms) in the Studio and `oms pack` leave out every folder whose name starts with a dot, wherever it is in the project, as they already left out `.git/` and `.motion-studio/`; the Studio's notice and `oms pack` name each one left out with its size. Dot-files such as `.gitignore` are still packed.
- **Why:** A tool's cache in the project went into the film: the UTMB example's `.data-cache/`, 182 MB written by the agent's fetch script, made a 170 MB film file of a 1.8 MB film.
- **Breaking:** None. A film file packed from a project that kept a film's own files in a dot-folder no longer holds them; no part of the film format lives in one.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/oms-file.ts`, `apps/cli/oms.mjs`, ADR 0019.

## 2026-11-24 — A film is drawn on the GPU where it can be

- **What:** The Studio's stills and exports, and `oms render` and `oms still`, draw a film's WebGL on the machine's GPU (ANGLE on Direct3D 11, Metal or Vulkan) when the headless Chrome can draw it there, and in SwiftShader on the CPU when it cannot (no GPU, a blocklisted one, a software driver). It is found once a process, and every stage of an export draws on the same path. `OMS_RENDER_GPU=0` asks for the CPU, `=1` for the GPU even where Chrome blocklists it. The export's notice ("drawn on the GPU (…)") and `oms render` say which drew it.
- **Why:** The UTMB example exported in about 25 minutes on SwiftShader and in under 3 minutes on the laptop's Intel Arc GPU, with frames the same to the eye (46.9 dB PSNR against SwiftShader's).
- **Breaking:** An export's pixels now depend on the machine's GPU and driver: the same film on two machines can give slightly different files. `OMS_RENDER_GPU=0` gives the software frames, the same everywhere.
- **Upgrade:** Nothing. Set `OMS_RENDER_GPU=0` where frames must match across machines.
- **Refs:** ADR 0022, `apps/desktop/src/main/film/chrome.ts`, `apps/cli/worker.ts`.

## 2026-11-24 — A `.oms` film file opens in the Studio from the system

- **What:** The installers register `.oms` (`application/vnd.openmotionstudio.film`) with a document icon, and the Studio takes a film file the system hands it (a double-click, Open with, a drop on the Dock) into a new project as Home's Import does, starting or bringing forward the running Studio. Windows's NSIS installer registers the type and its uninstaller removes it; macOS declares the type `dev.motionhub.studio.film`. On Linux the desktop file names the type, and `resources/openmotionstudio-film.xml` beside the program says what `*.oms` is, for `xdg-mime install`.
- **Why:** A film file downloaded from openmotion.studio could only be opened from inside the Studio.
- **Breaking:** None.
- **Upgrade:** Install the new version with its installer (Windows, macOS). On Linux, install the desktop file and the mime file as `docs/tech/creator-workflow.md` says.
- **Refs:** `apps/desktop/electron-builder.yml`, `apps/desktop/build/`, `apps/desktop/src/main/index.ts`, `apps/desktop/src/main/oms-file.ts`, [creator workflow](docs/tech/creator-workflow.md).

## 2026-11-24 — The Studio exports in headless Chrome, several at once, with a GPU trial

- **What:** The Studio draws its stills and exports in the same chrome-headless-shell `oms render` uses, one browser a core as memory allows, instead of one offscreen Electron window; the installer carries that Chrome. `OMS_RENDER_GPU=1` is a trial that draws a film's WebGL on the machine's GPU (ANGLE: Direct3D 11 on Windows, Metal on macOS, Vulkan on Linux) in place of SwiftShader. Also from the same work: the agent's `use_font`, thirty minutes for Claude Code's long tools, a film file saved from the export menu, MiniMax's split words taken once, a film's WebGL contexts freed as its canvases go, and the composer keeping its words when the agent is switched.
- **Why:** A 1:55 three.js film took over an hour to export from the Studio. In headless Chrome it took 391 s on a Windows laptop (3 browsers), and 129 s with `OMS_RENDER_GPU=1` on its Intel Arc GPU, the picture the same to the eye (PSNR 44-46 dB against the software draw).
- **Breaking:** None. A GPU draw is not bit for bit the software one, so it stays opt-in until it is checked on macOS and Linux.
- **Upgrade:** Install the new version. To try the GPU, start the Studio or `oms render` with `OMS_RENDER_GPU=1`.
- **Refs:** ADR 0021, `apps/desktop/src/main/film/chrome.ts`, `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/main/film/stage.ts`, `apps/desktop/scripts/fetch-chrome.mjs`.

## 2026-11-24 — `oms font` cuts in words a film imports from outside its folder

- **What:** `oms font` builds the film and takes the characters of every source it is built from, beside the project's own, so text a film imports from outside its folder (a copy file shared by several films) is in the face it cuts. A film that does not build (one importing the very fonts being fetched again, say) is cut from the project's own sources, and oms says what it left out and why.
- **Why:** A film drawing words from a shared file outside its project got a face without them, and those characters fell to the machine's own font.
- **Breaking:** None.
- **Upgrade:** Update oms, and run `oms font` again in a film that imports words from outside its folder.
- **Refs:** `apps/cli/font.ts`, `apps/cli/worker.ts`, `apps/cli/oms.mjs`.

## 2026-11-24 — A film plays recorded clips: `<Video>`

- **What:** `<Video src={clip}>` (from `@motionhub/runtime`, the clip imported as an image is) draws the clip in the preview, stills, the export, oms's web player and the timeline's scene frames, where it was a grey box. Each frame of a still or an export shows the clip's own frame at that time: the page waits until the clip has been moved there and its frame painted, and oms, where it drives Chrome's frames, draws them while it waits. While the preview plays, the clip plays beside the film's clock. It honours `startAt`, `trimBefore`, `playbackRate` and `objectFit`, plays muted and holds its last frame once it has ended. A film may import a MOV (a macOS screen recording) as well as MP4 and WebM. A clip named by a path, not imported, is refused with how to give it, and one that cannot play, load or reach its frame fails the film with its reason. Each place a film plays holds each whole clip in memory, so clips are cut to the seconds they are shown.
- **Why:** Films made from screen recordings and footage (a product walkthrough, a demo) could not be made: every clip rendered as a placeholder.
- **Breaking:** None: a film that drew `<Video>` showed a grey box and now shows its clip.
- **Upgrade:** Update oms (`npm install -g @motionhub/oms@latest`) and the skill (`npx skills update oms -g`, or `oms install` again) for the film format that names `<Video>`.
- **Refs:** `apps/desktop/src/preview/footage.tsx`, `apps/desktop/src/preview/core.tsx`, `apps/cli/chrome.ts`, `apps/cli/scripts/test-installed.mjs`, `apps/desktop/scripts/test-studio.mjs`, [architecture](docs/tech/architecture.md) ("Video"), `apps/desktop/src/main/film/film.md`.

## 2026-11-23 — The oms skill installs with `npx skills add`

- **What:** `npx skills add motionhubdev/openmotionstudio --skill oms -g` installs the oms skill for Claude Code, Codex and the other agents the `skills` installer knows. The skill folder now holds its film format and example film itself, so it is whole however it is installed; `oms install` copies that folder alone. The repository's `run-desktop` skill, for working on the Studio, is marked internal and not offered.
- **Why:** `skills add` copies a skill's folder from the repository, and it found only `run-desktop`: the oms skill sat outside the folders it searches, and its film format and example were added at packing.
- **Breaking:** None.
- **Upgrade:** Nothing: a skill installed by `oms install` holds the same files.
- **Refs:** `skills.sh.json`, `apps/cli/skills/oms/`, `apps/desktop/scripts/build-cli.mjs`, `apps/cli/oms.mjs`, `apps/cli/__tests__/skill.test.ts`.

## 2026-11-23 — The check names characters no face on the machine has

- **What:** On a machine with no face at all for a film's characters (Chinese on a Linux server without Chinese fonts), the check before an export and `oms check` said nothing about them, though the film drew them as empty boxes. They are now named like any character the film's faces lack.
- **Why:** The check compared a character in the film's faces with the generic face's, and a character no face has is drawn as the first face's missing-glyph box, which differs from the generic face's: it read as drawn.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/shared/preview.ts` (the frame's inspection).

## 2026-11-23 — `oms` is installed from npm

- **What:** `@motionhub/oms` is published on npm (`npm install -g @motionhub/oms`), from a tag `oms-v<version>` on main: the workflow packs the tarball once, drives it installed on Linux, macOS and Windows, and stages it on npm by trusted publishing for a maintainer's approval. Every pull request now packs, installs and drives `oms` on the three platforms too.
- **Why:** A person or their agent can get `oms` without the repository and pnpm, and each version is tested as people install it, where they use it.
- **Breaking:** None.
- **Upgrade:** `npm install -g @motionhub/oms` replaces a tarball installed by hand.
- **Refs:** [ADR 0020](docs/adr/0020-oms-is-published-on-npm-from-a-tag.md), [publishing oms](docs/ops/publishing-oms.md), `.github/workflows/publish-oms.yml`, `.github/workflows/build.yml`, `apps/cli/package.json`.

## 2026-11-23 — A film travels as one `.oms` file: `oms pack`, and Import project in the Studio

- **What:** `oms pack <folder> [--out <file.oms>]` writes a project as one film file (`<folder>.oms` beside it by default): the project's own files in a gzipped tar, the format of a motion's package, without renders, stills, `.git`, `node_modules` or the Studio's state (`.motion-studio/`, which holds conversations). Home's Open project becomes **Import project**, at the right of the prompt's foot (and Ctrl/⌘ O): it opens a project folder where it is (picked by its `film.tsx` on Windows and Linux), or takes a film file into a new folder in the workspace named after it and opens it; a file holding a path outside its project, a link or no `film.tsx` is refused and leaves nothing behind.
- **Why:** A film an agent made in a terminal reaches the Studio, or another person, as one file a chat or a mail can carry.
- **Breaking:** None: a new file format beside the folder, which stays the truth.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** [ADR 0019](docs/adr/0019-a-film-travels-as-one-oms-file.md), `apps/desktop/src/main/oms-file.ts`, `apps/cli/worker.ts`, `apps/cli/oms.mjs`.

## 2026-11-23 — The Studio keeps a recorded narration, and offers only the weights a face has

- **What:** A film narrated from the person's own recording (`voice="recording:<name>"`, from `oms voice --recording`) opens in the Studio with a Voice view that says so, lists any line missing from the take, and no longer asks to choose a provider, whose voice would have replaced the recording. A text picked on the picture is offered only the weights its face is declared in (a film's Noto Sans SC at 400 and 900 offers those two), not all nine.
- **Why:** Opening an `oms` project in the Studio, the Voice view invited the person to speak over their own recording, and a weight the film's face lacks drew in a fallback face.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/voice-view.tsx`, `apps/desktop/src/renderer/src/preview.tsx`, `apps/desktop/src/preview/pick.ts`, `apps/desktop/src/shared/preview.ts`, `docs/tech/sound-and-captions.md`.

## 2026-11-23 — `oms voice --recording` says every difference from the script

- **What:** Importing a recording now says who transcribed it, and when the transcript kept from an earlier import was used (nothing paid); lists every line that was cut though read otherwise than written, each difference as written against heard (`"一瞬间" heard as "一眨眼"`, `added "嗯"`), since its caption shows the written words; and lists the words said between the lines, which no clip holds, with their times. `oms voice --list` puts a tab after each voice, whose name may hold blanks. A web player opened from disk no longer logs an error for the soundtrack it cannot fetch. The skill says what to ask the person to record, what `recording:<name>` names, how to read the import, that a voiced line may take `at`, and how long a narrated film runs past its speech.
- **Why:** A trial import cut a line with a word changed at 97 % and said nothing, so the caption showed a word the narration did not say; and it gave no way to tell who transcribed the take or whether it was paid for again.
- **Breaking:** None. A script that read `oms voice --list` by its two blanks reads a tab now.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/main/recording.ts`, `apps/cli/worker.ts`, `apps/cli/oms.mjs`, `apps/cli/player.ts`, `apps/cli/skills/oms/`, `docs/tech/sound-and-captions.md`.

## 2026-11-23 — Films draw with `@motionhub/runtime` 0.8.1

- **What:** The Studio, `oms` and an exported Remotion project draw with `@motionhub/runtime` 0.8.1: word captions in Chinese and Japanese join without blanks, a caption's lengths are pixels in either form, a caption with no colour of its own is white on a dark ground and keeps 64 px from the frame's sides, and a film's voice may name a provider's voice with blanks and brackets (`minimax:Chinese (Mandarin)_News_Anchor`).
- **Why:** What OpenMotionStudio's film trials found wrong in captions and voices, fixed in the runtime.
- **Breaking:** None.
- **Upgrade:** Nothing; `oms` takes it with the next install.
- **Refs:** motionhubdev/motionhub#117, `apps/desktop/package.json`, `apps/desktop/src/main/film/remotion-export.ts`.

## 2026-11-23 — `oms voice --recording` takes a narration from the person's own take

- **What:** `oms voice <folder> --recording <file>` takes a film's narration from one take of its lines, read by the person as written, in a film whose voice is `recording:<name>`: the take is transcribed with each word's time by MiniMax, OpenAI or ElevenLabs (`--transcribe`, else the first whose key the environment holds; kept by the file's hash in `~/.cache/oms/transcripts`), matched to the lines character by character, and cut into `voice/` one clip a line, as a spoken narration's are. Each caption word is the script's own text, timed by what was heard for it. A line heard less than 75 % as written stops the import with what was heard, and nothing is written.
- **Why:** A person often wants their own voice on a film an agent wrote; read from the script, the take times the film and its captions as a synthesized voice does.
- **Breaking:** None.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/main/recording.ts`, `apps/desktop/src/main/narration.ts`, `apps/cli/worker.ts`, `apps/cli/oms.mjs`, `apps/cli/skills/oms/`, `docs/tech/sound-and-captions.md`, `docs/adr/0016-terminal-agents-author-films-through-the-oms-command.md`.

## 2026-11-23 — `oms voice` speaks a film's narration

- **What:** `oms voice <folder>` speaks the film's lines in its `<Film voice>` into `voice/`, as the Studio's Voice the film does: only lines whose words changed are spoken, and each voiced line then lasts as long as its speech in the preview, `oms render` and the web player. The key is read from the environment oms runs in (`MINIMAX_API_KEY`, with `MINIMAX_REGION=china` or `MINIMAX_BASE_URL` for an account on minimaxi.com; `ELEVENLABS_API_KEY`; `OPENAI_API_KEY`; `AZURE_SPEECH_KEY` with `AZURE_SPEECH_REGION`), never written or printed. `oms voice --list <provider>` gives its voices. `oms check` says which lines are not yet spoken and which speech is cut short. The film format `oms install` puts beside the skill keeps its narration rule, and the skill says how to write and time a narration.
- **Why:** A film made with `oms` could only be captioned; the Studio already speaks a film's lines, and `oms` now uses the same code and the same `voice/`.
- **Breaking:** None. A project voiced by `oms` opens in the Studio as it is.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again. A MiniMax voice whose name has blanks (`Chinese (Mandarin)_News_Anchor`) needs `@motionhub/runtime` 0.8.1.
- **Refs:** `apps/cli/worker.ts`, `apps/cli/oms.mjs`, `apps/desktop/src/main/voice.ts`, `apps/desktop/src/main/narration.ts`, `apps/desktop/scripts/build-cli.mjs`, `apps/cli/skills/oms/`, `docs/adr/0016-terminal-agents-author-films-through-the-oms-command.md`.

## 2026-11-23 — Motion search finds any of its words; a web player seeks on any host; a check names every face a stack lacks

- **What:** A motion search (`oms motion search`, the Studio agent's `search_motions`) gives the motions with any of its words, those with more of them first, where it gave only those with every word; `oms motion search` with nothing found lists the words motions are tagged with. A web player takes its whole soundtrack into memory, so it seeks on a host that answers no range requests. A check names every face of a stack it reaches before a loaded or generic one, not only the first. `oms font` takes several families at once (`--family` again, each `Name` or `Name:400,700`). The film format and the skill say a motion's own components are drawn as it made them, and that a check does not see what overlaps inside one layer.
- **Why:** A sixth trial of the skill, a data film in a motion it was asked to use, found no motion for "chart data", saw a web player's seek jump back to its start on a plain static server, needed a second check to learn its Chinese face was missing, ran `oms font` once a family three times over, and met a motion component that seemed to break the motion's own rule.
- **Breaking:** None. A search that found nothing may now find motions with some of its words.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/main/motions.ts`, `apps/desktop/src/main/agent/tools.ts`, `apps/cli/player.ts`, `apps/desktop/src/shared/preview.ts`, `apps/cli/oms.mjs`, `apps/desktop/src/main/film/film.md`, `apps/cli/skills/oms/`.

## 2026-11-23 — A check says where an error was thrown and warns of a scene still empty after it enters; `oms init` ignores renders

- **What:** An error a film's page throws, in the check before an export, in `oms check` and in `oms still`, now names the project file, line and column it was thrown at, from the bundle's source map, instead of a bundled name alone (`Cannot access 'W' before initialization (at parts/cover.tsx:5:16)`). The check also draws each scene half a second after it opens and warns when none of its layers shows anything yet. `oms init` writes a `.gitignore` for the renders, subtitles and stills at the top of the folder and the Studio's state. The skill gives a portrait film's layout and caption numbers, takes the film's length for `oms sound` from `oms check`, says the first run downloads Chrome, and holds the second scene until the first has been checked and looked at.
- **Why:** A fifth trial of the skill, a portrait film, met an error named only by a bundled variable, contradictory portrait numbers, and captions running to the frame's edges, and drew all its scenes before looking at one.
- **Breaking:** None. A check draws one more frame a scene.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/main/film/film.ts`, `apps/desktop/src/main/film/review.ts`, `apps/desktop/src/shared/preview.ts`, `apps/desktop/src/preview/core.tsx`, `apps/cli/oms.mjs`, `apps/cli/worker.ts`, `apps/desktop/src/main/film/film.md`, `apps/cli/skills/oms/`.

## 2026-11-23 — `oms font` takes a face cut to the film's words; a film with captions exports without a second subtitle track; check warns of overlapping layers

- **What:** `oms font <folder> --family <name> [--weights 400,700]` takes a face from Google Fonts cut to the characters the project writes, into `media/fonts/` with its licence (its copyright, and the SIL Open Font License's text when it is under it), and prints the `@font-face` to declare. An export of a film that draws its lines as captions (`<Film captions>`) no longer embeds them as a subtitle track as well; the `.srt` beside it is still written, and the export dialog says so. The check before an export warns of two placed layers of a scene that overlap. The film format says a film's own caption lengths are numbers of pixels.
- **Why:** A fourth trial of the skill spent most of its look on finding and cutting a Chinese face by hand, got two sets of subtitles in a player that showed the track over the drawn captions, saw its caption padding ignored when written as '14px', and found an overlap between layers only by eye.
- **Breaking:** An MP4 exported again from a film with `<Film captions>` has no subtitle track; its `.srt` is beside it as before.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/cli/font.ts`, `apps/cli/oms.mjs`, `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/main/film/review.ts`, `apps/desktop/src/renderer/src/export-dialog.tsx`, `apps/desktop/src/main/film/film.md`, `apps/cli/skills/oms/`, `docs/adr/0016-terminal-agents-author-films-through-the-oms-command.md`.

## 2026-11-23 — A check names every character a face lacks, captions included; `oms sound` writes where you say and measures each cue alone

- **What:** The check gathers what falls to an unloaded or fallback face over every frame it draws and warns once a face, naming each layer and the captions with all their characters; it had warned once a face at the first layer it saw and never looked at captions. `oms sound --out` is a path from the current directory, as `still`'s and `render`'s are, and must be inside the project; it was a path inside the project. Each cue's printed peak is now its own: measured without the sound's bed and before the next cue begins.
- **Why:** A third trial of the skill missed characters lacking in a later title and in its captions, wrote its effects track to a doubled path, and read cue levels that were the bed's and their neighbours'.
- **Breaking:** `oms sound --out media/effects.wav` run from outside the project now refuses the path; give it from where you run it, as `--out "<folder>/media/effects.wav"`.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/shared/preview.ts`, `apps/desktop/src/main/film/review.ts`, `apps/desktop/src/main/film/effects.ts`, `apps/cli/oms.mjs`, `apps/cli/skills/oms/`.

## 2026-11-23 — The skill draws a film in a look of its own unless a motion is asked for, and `oms sound` has a sound of its own

- **What:** The skill's look step no longer searches motionhub by default: a film gets a look of its own in `parts/kit.tsx`, and `oms motion search` and `oms motion use` run only when the project already has a motion or the person asks for one. `oms sound` in a project with no motion that has a sound renders oms's own sound (every role from `land` to `out`, no bed) instead of refusing. The film format and the skill say how a film in no motion styles its captions (its own `caption` tokens in a `<MotionScope>` around the `<Film>`), since without a motion `<Film captions>` draws black text on nothing.
- **Why:** A film's look should come from its subject, as VisoTalk's did, not from whichever motion a search turns up; a film in a look of its own still needs its effects, and a trial in one drew its captions black on a dark ground.
- **Breaking:** None. A project with no motion now gets a track from `oms sound` where it got an error.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/cli/skills/oms/`, `apps/desktop/src/main/film/effects.ts`, `apps/desktop/src/main/film/film.md`, `docs/tech/architecture.md`.

## 2026-11-23 — `oms player` and `oms preview` play a film in a browser without rendering it

- **What:** `oms player <folder> --out <new folder>` writes a folder any static web host plays: a player page with motionhub's reel controls, and the film drawn by the Studio's preview core in a sandboxed frame that loads nothing from the host (its document, with the film, its faces and its images, is in `frame.js`), so it plays on hosts that refuse cross-origin loads, such as artifacts, and opened from disk. Its sounds are one soundtrack mixed as its MP4's, which keeps the clock. A stalled soundtrack or an image still loading holds the picture, an image for at most five seconds. A browser that refuses sound plays the film muted with a "Tap for sound" button. `oms preview <folder>` plays the same at http://127.0.0.1:4173/ and reloads it at its time when a project file changes. The preview core's still page can now be moved by its parent (`oms:seek`), says whether an image it shows is loading, and takes a film and a narration carried in its page.
- **Why:** A film made with `oms` could only be watched once rendered; a web page lets it be shared and watched at once, as VisoTalk's works could.
- **Breaking:** None.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again, for the skill's note on the web player.
- **Refs:** `apps/cli/web.ts`, `apps/cli/player.ts`, `apps/cli/oms.mjs`, `apps/cli/worker.ts`, `apps/desktop/src/preview/core.tsx`, `apps/desktop/src/shared/preview.ts`, `docs/adr/0018-a-film-plays-on-the-web-from-a-static-folder.md`.

## 2026-11-23 — A check finds characters no loaded face draws, and `oms sound` says what it made

- **What:** The check before an export (and `oms check`) also warns when characters of a text fall past the faces the film loads to a face it never loaded (Chinese after a Latin face), naming them; it had looked only at the first face of each stack. `oms sound` refuses a cue in a role the motion's sound does not have, naming the roles it has, where it had rendered silence, and prints the track's peak and average level and each cue's peak, marking a cue that made no sound. The film format and the skill put a motion's own rules (its type sizes, how its components are placed) before their defaults, place a component drawn in the frame's coordinates in a layer the size of the frame, explain how loud to play a motion's effects track and its bed, and allow fonts under the SIL Open Font License.
- **Why:** A second trial of the skill heard nothing at a cue in a role its motion lacked, could check its effects only by measuring the WAV itself, got no warning for Chinese set past a loaded Latin face, and met film-format rules its motion contradicted.
- **Breaking:** None. A command that passed `oms sound` a role its motion lacks now fails instead of writing a track with a silence there.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/shared/preview.ts`, `apps/desktop/src/main/film/review.ts`, `apps/desktop/src/main/film/effects.ts`, `apps/desktop/src/main/film/film.md`, `apps/cli/oms.mjs`, `apps/cli/skills/oms/`.

## 2026-11-22 — A check finds text past the frame and faces never loaded, and `oms sound` makes effects

- **What:** The check before an export (and `oms check`) also draws each line 85 % of the way through and inspects every frame it draws: text running past the frame's edge, and text set in a face that neither the film nor its motion loads (so it draws in the machine's fallback), each said once as a warning. `oms sound <folder> --cues <at:role,…> --seconds <s> --out <new.wav>` renders the project's motion's sound (`react/sound.json`) for the film's cues into a WAV a `<Sound>` plays, with the synth motionhub.dev gives reels. The skill gains a sound step and sound craft for films without narration, and the film format `oms install` puts beside it leaves narration out.
- **Why:** A trial of the skill drew two figure cards outside the frame and set a whole Chinese film in a fallback face, and `oms check` said nothing of either; it also had no way to make the sound effects a motion describes.
- **Breaking:** None. A check takes a little longer: it draws a frame for each line.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/desktop/src/main/film/review.ts`, `apps/desktop/src/shared/preview.ts`, `apps/desktop/src/main/film/effects.ts`, `apps/cli/oms.mjs`, `apps/cli/skills/oms/`, `docs/adr/0016-terminal-agents-author-films-through-the-oms-command.md`.

## 2026-11-22 — A mono sound exports as loud as the preview plays it

- **What:** An export puts a mono sound in both channels at its own level, as the preview's Web Audio plays it. ffmpeg's conversion to stereo had taken 3 dB off each channel, so mono music, effects and narration were quieter in the MP4 than in the preview.
- **Why:** What the person hears in the preview is what the MP4 holds.
- **Breaking:** A film with mono sounds or a synthesized narration, exported again, is 3 dB louder in those parts than its earlier export.
- **Upgrade:** Export again to match the preview; lower a mono sound's `volume` by 3 dB to keep an earlier export's balance.
- **Refs:** `apps/desktop/src/main/film/mix.ts`, `docs/adr/0017-an-export-is-encoded-in-segments-and-mixed-in-blocks.md`.

## 2026-11-22 — `oms` draws on demand, renders resume, and sounds mix in blocks

- **What:** On Linux, `oms` drives its headless Chrome frame by frame (`HeadlessExperimental.beginFrame`): a plain 20-second film renders in 7.7 s with one Chrome instead of 21.6 s, with the same frames. Every export, the Studio's and `oms render`'s, now encodes its picture in segments of 3,000 frames joined as they are, and mixes its sounds in JavaScript, 30 seconds at a time, instead of one ffmpeg filter graph: five minutes with 151 sounds mix in 1.0 s instead of 7.8 s, to the same sound within the AAC's own error. `oms render` keeps its finished segments in `~/.cache/oms/renders` until the video is whole, so the same render started again after Ctrl-C or a crash draws only what is missing; Ctrl-C now stops a render cleanly.
- **Why:** VisoTalk's exporter, which oms takes over from, works this way; long renders on servers need to survive an interruption.
- **Breaking:** None. A sound under the narration is now ducked sample by sample, by the curve the preview plays, instead of once an audio frame.
- **Upgrade:** Nothing. `oms` may keep up to a week of an unfinished render's segments in `~/.cache/oms/renders`.
- **Refs:** `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/main/film/mix.ts`, `apps/cli/chrome.ts`, `apps/cli/worker.ts`, `apps/cli/oms.mjs`, `docs/adr/0017-an-export-is-encoded-in-segments-and-mixed-in-blocks.md`, `docs/adr/0010-a-films-sound-is-sound-elements-mixed-on-export.md`.

## 2026-11-22 — The OMS skill carries VisoTalk's craft, and both agents get three more rules

- **What:** `oms install` now puts five references beside the skill (`craft.md`, `look.md`, `drawing.md`, `review.md`, `assets.md`) and the example film, and the skill gives an order of work: facts and script, a board per scene, the look, one scene drawn and looked at before the rest, at most three review rounds, then the render. They carry VisoTalk's tuned guidance on scripting to length, motion that means something, pacing, the cover frame, type and colour, portrait films, honest figures, licences and an independent reviewer, rewritten for `film.tsx`. The film format, which the Studio's agent reads too, adds three rules: name layers for what they show; a scene's picture is there from its first frame, eased, entering over half a second and holding before its end; four or five type sizes, clear of the caption.
- **Why:** VisoTalk is retiring in favour of OMS; its skill text was tuned on many films.
- **Breaking:** None.
- **Upgrade:** Move the installed `skills/oms` folder aside and run `oms install claude` or `oms install codex` again.
- **Refs:** `apps/cli/skills/oms/`, `apps/cli/example/film.tsx`, `apps/cli/oms.mjs`, `apps/desktop/src/main/film/film.md`.

## 2026-11-22 — Exports are faster, and `oms render` draws with several Chromes

- **What:** Each exported frame costs one round trip to the page instead of four, is passed to ffmpeg as the PNG DevTools made instead of decoded and encoded again, and no longer waits two animation frames after a seek: a plain film exports about a quarter faster in the Studio and with `oms`. `oms render` also draws with several Chromes at once, one a core as memory allows: on four cores a plain 20-second film rendered in 9 s instead of 28 s, and a heavily blurred one in 19 s instead of 51 s (Linux, no GPU). The same film renders to the same frames however many Chromes draw it.
- **Why:** VisoTalk's exporter, which oms takes over from, renders in parallel; most of a frame's cost in a plain film was waiting, not drawing.
- **Breaking:** None. Frames from `oms` are rastered whole, so a film with fine anti-aliased motion may differ from an earlier render by invisible amounts (PSNR above 58 dB in the films measured).
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/main/film/stage.ts`, `apps/desktop/src/shared/preview.ts`, `apps/desktop/src/preview/core.tsx`, `apps/cli/chrome.ts`, `apps/cli/worker.ts`, `docs/adr/0016-terminal-agents-author-films-through-the-oms-command.md`.

## 2026-11-22 — Every still and exported frame is the frame at its time, and three.js films draw without a GPU

- **What:** Stills, the timeline's frames, checks and MP4 exports photograph each frame through DevTools' screenshot instead of the offscreen window's last painted frame. A film heavy to draw (large blurs, backdrop filters, many blended layers) was photographed a frame behind, or at the previous seek's time, and could fail with `UnknownVizError` on its first frame. The Studio and `oms` also let Chromium draw WebGL with SwiftShader where no GPU can, so a three.js film no longer fails to start on a virtual machine, in CI or over a remote desktop.
- **Why:** An export must show what the timeline shows at each time.
- **Breaking:** None. An export takes longer per frame: about 40 ms more for a plain 540×960 film and about 80 ms more for a 1080p three.js film in software rendering, measured on Linux without a GPU.
- **Upgrade:** Nothing. Export a heavy film again to replace one made before.
- **Refs:** `apps/desktop/src/main/film/stage.ts`, `apps/desktop/src/main/index.ts`, `apps/cli/worker.ts`, `apps/cli/scripts/test-installed.mjs`, `docs/tech/architecture.md`, `docs/tech/creator-workflow.md`.

## 2026-11-22 — Claude Code and Codex make films end to end with `oms`

- **What:** A new package, `apps/cli` (`@motionhub/oms`), holds the `oms` command and an OMS skill for Claude Code and Codex, which make a film end to end. `oms install claude` or `oms install codex` puts the skill in the host's user skills directory; `oms init`, `oms check [--json]`, `oms still --at <s> --out <new.png>` and `oms render --out <new.mp4>` start, check, draw and render a film (the MP4 with the person's own ffmpeg), and `oms motion search` and `oms motion use` take a motion from motionhub into it when a film asks for one with the Studio's own build and preview core, in the chrome-headless-shell build HyperFrames pins: one HyperFrames or Puppeteer already downloaded, else downloaded once into `~/.cache/puppeteer`. It needs no display, and runs Chrome without its sandbox, with a warning, as root or in a container. The folder opens in the Studio as it is. The package is built with `npm pack` and is not published yet.
- **Why:** People who already work in a terminal agent can make a film there, then refine and export it in the Studio.
- **Breaking:** None.
- **Upgrade:** Nothing. To use it, follow `apps/cli/README.md`.
- **Refs:** `apps/cli/`, `apps/desktop/scripts/build-cli.mjs`, `apps/desktop/src/main/film/stage.ts`, `apps/desktop/src/main/film/film.ts`, `docs/adr/0016-terminal-agents-author-films-through-the-oms-command.md`, `docs/tech/architecture.md`, `README.md`.

## 2026-11-22 — The website moves out of this repository

- **What:** openmotion.studio's pages, media, Worker and deploy, with the docs on its design and its examples, are now kept in the private `motionhubdev/openmotionstudio-web`, and their history is taken out of this one; this repository holds the Studio alone. `pnpm dev:site` is gone. Publishing a release here now sends it to the website (`.github/workflows/site.yml`), which points its downloads at it and deploys.
- **Why:** The open repository is for the Studio's code; the website's films made every clone hundreds of megabytes heavier.
- **Breaking:** The history was rewritten: every commit and tag has a new id, and a clone made before this has to be cloned again (or reset onto the new `main`). The releases and their downloads are unchanged.
- **Upgrade:** Clone again. A release needs the `WEBSITE_DISPATCH_TOKEN` secret to reach the website.
- **Refs:** `.github/workflows/site.yml`, `package.json`, `README.md`, `CLAUDE.md`, `docs/design.md`, `docs/tech/architecture.md`, `docs/README.md`.

## 2026-11-22 — The narrated explainers on /examples no longer name the tool they were made with

- **What:** The 23 narrated explainers on /examples show the films alone: their head ("More films"), cards, buttons ("Download source") and labels, in English and Chinese, no longer name the tool they were made with. Each card still links its original and credits others' media; the head says their source was made with another engine and does not open in the Studio, and links the licence and credits. Every file and address is unchanged.
- **Why:** The page shows the work, not the tool behind it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/examples.html`, `site/studio.css`, `docs/prd/examples.md`, `docs/design.md`.

## 2026-11-22 — /examples shows twenty-three narrated explainers made with VisoTalk

- **What:** Under "Made with VisoTalk", /examples shows 23 of VisoTalk's examples as visotalk.dev rendered them, each with its narration, a link to the original and its VisoTalk source to download (the document, its parts, media, voice and captions; it opens in VisoTalk): Liftoff, the Roadster's wind tunnel, UTMB, How a Chip Is Made, the Moon's phases, photosynthesis, the sky's colours, from URL to page, the HTTPS handshake, Fourier, the eight billion, uv, an incident review, Nook Notes, Quiet Hours, a clock's escapement, the North Wind and the Sun, 守株待兔, Sonnet 18, the Shinkansen, Japan's population, hiccups in Korean and seven probability distributions. Five made in Chinese as well play, show and offer the Chinese cut on the Chinese page. Media by others are credited on their cards and in each bundle's credits.md; the source's MIT notice is beside the files.
- **Why:** VisoTalk's examples were the best narrated films the team had made, and the examples page is where people look for what can be made.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/examples.html`, `site/studio.js`, `site/studio.css`, `site/media/visotalk/`, `docs/prd/examples.md`, `docs/design.md`.

## 2026-11-21 — Three new examples: a motion study, a data story and an explainer

- **What:** /examples shows three more films, each with its source to open in the Studio and the post on X that inspired it: Signal, a 15-second motion study of a radar sweep; Eight billion, 25 seconds of world population on the United Nations' figures; and Four steps, a 17-second explainer in kinetic type of describing, pointing, changing and exporting a film.
- **Why:** Two films with tutorials did not show the range of what the Studio makes; these are the first made the way the planned daily agent will make them.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/examples.html`, `site/studio.css`, `site/media/signal*`, `site/media/eight-billion*`, `site/media/four-steps*`, `docs/prd/examples.md`, `docs/design.md`.

## 2026-11-21 — openmotion.studio/tour becomes /examples, a wall of films made in the Studio

- **What:** The tutorials' list is now the examples: each card shows its finished film first, at a frame of the film itself, and plays it in place, with buttons for how it was made (the tutorial and its length) and its files (The Hollow Mountain's source; Ember's photos and prompts). The tutorials moved to /examples/launch-film and /examples/hollow-mountain, and the top bar, footer and README say Examples.
- **Why:** The site is to show many films made in the Studio, most of them without a recorded tutorial; a list of tutorials could not hold them. The plan for the rest, including a daily agent that makes new examples, is `docs/prd/examples.md`.
- **Breaking:** None. /tour and /tour/<name> are sent on to /examples and /examples/<name> for good (301), the query kept.
- **Upgrade:** Nothing.
- **Refs:** `site/examples.html`, `site/examples/`, `site/worker.js`, `site/studio.js`, `site/studio.css`, `site/index.html`, `site/media/launch-film.webp`, `site/media/crater-film.webp`, `README.md`, `docs/prd/examples.md`, `docs/README.md`, `docs/design.md`, `docs/tech/architecture.md`.

## 2026-11-21 — The Studio takes the website's colours, and cobalt shows where attention is

- **What:** The Studio's paper and ink are now the website's: a cleaner, less yellow ground in light (`#F3F1EC` under `#FCFCFA` panels) and a step deeper in dark (`#0F0D0B` under `#1A1714`). Buttons are raised as on the website, and Export MP4 has Download's vermilion edge and glow. Cobalt, until now only for marks and selection, also shows what is running or playing (the agent's current phase, a task's progress on Home, Pick and Region while on, a template's play button), the keyboard's focus as a 2 px ring, and the second phrase of Home's and the first run's headline, as on the website. Failures are a rose red, no longer the vermilion of the mark and Export.
- **Why:** The website and the app used the same two accents differently and sat on different papers, so the app looked unlike its own pictures on the site; focus was a 1 px grey ring that was hard to see; and a failed build read in the brand's colour.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/styles.css`, `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/shared/translations.ts`, `docs/design.md`, `site/studio.css`.

## 2026-11-21 — The front page names what the Studio is, and its demo plays with music

- **What:** Over the first screen's headline, the Studio is named for what it is: "The open-source motion studio for your own AI" (in Chinese too). The demo under it now opens and closes on the Studio's name and that line, and plays with music (Cat Walk by Arulo, under the Mixkit free licence), cut so the new version arrives on the track's drop; its four steps keep their places in the longer film.
- **Why:** The first screen said what the Studio does but not what it is, and the demo played in silence, which made it read as a recording rather than a film.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/index.html`, `site/studio.js`, `site/media/studio-loop.mp4`.

## 2026-11-21 — openmotion.studio/tour lists tutorials, starting with a launch film made start to finish

- **What:** /tour is now a list of tutorials, each a card with its poster, length, level and what it teaches. The first is new: a 4-minute recording of one real session, in which a paragraph, the Stage Light look from MotionHub and two product photos become a narrated 30-second launch film for a desk lamp. It shows describing the film at Home, adding a look, importing photos, connecting Claude Code, two regions marked on the picture and the change they make side by side, a voice from the person's own provider, trying a version and going back to before it, and the export. Every wait for the agent or the export is shown sped up with its real length. It is narrated in English and in Chinese (the page's language picks the voice and the captions), with the prompts to copy and a practice pack of the photos and prompts. The Hollow Mountain workshop moved to /tour/hollow-mountain, and the front page's link under the demo opens the new tutorial.
- **Why:** The only walkthrough was an advanced terrain project cut from fragments; it did not show most of what the Studio does, or a whole film being made.
- **Breaking:** None. /tour still answers, now with the list; the workshop's old address is the list's second card.
- **Upgrade:** Nothing.
- **Refs:** `site/tour.html`, `site/tour/launch-film.html`, `site/tour/hollow-mountain.html`, `site/studio.css`, `site/studio.js`, `site/index.html`, `README.md`, `docs/design.md`, `docs/tech/architecture.md`.

## 2026-11-21 — Export names the narration in a narrated film's sound

- **What:** The export dialog says a narrated film's MP4 carries its narration ("AAC sound: the narration", with any other sounds counted beside it) instead of "picture only". The export already mixed the voiced lines in; only the label was wrong.
- **Why:** A film whose every line was voiced was announced as picture only, which reads as the voice being lost.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/export-dialog.tsx`, `apps/desktop/src/shared/translations.ts`.

## 2026-11-20 — The website says what the Studio does, in plain words

- **What:** The front page and the walkthrough are rewritten for people who make video but not animation: each section answers one question a visitor has (what it is, will it look good, can I change one thing, what does it cost and where do my files go, how is it different, how do I start), in words they use (AI, video, style, circle, export) instead of the Studio's own (agent, film, look, reel, brief). The Chinese is written as Chinese, not translated line by line. The chapters on the transport bar are named the same way. The first screen asks for one thing, Download, with the full walkthrough linked under the demo at its right; the cost and privacy section sets its headline at the left beside the list. The top bar and the footer link the community on Discord, the footer with GitHub's and Discord's marks. On a desktop the walkthrough is one screen, its film as large as the screen allows and playable full screen, its steps beside it as tall as the film and scrolling within.
- **Why:** The page spoke in metaphors and the Studio's vocabulary; a visitor could finish it without knowing what the app does or whether it is free.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/index.html`, `site/tour.html`, `site/studio.css`, `docs/design.md`.

## 2026-11-20 — The Studio downloads its updates and installs them on restart

- **What:** A packaged Studio checks GitHub for a stable release after it starts and every six hours (the automatic-check preference and Check for updates stay in Settings → General), downloads an eligible update in the background, and offers Restart to update or Later. A restart waits until no project has an active task or an unsent draft. On a Mac the update is verified and staged by the system's own updater, from a Developer ID signed, notarized build only. Releases carry update manifests and block maps, assembled and checked against the draft's files before it is touched.
- **Why:** Updating meant downloading and installing each release by hand.
- **Breaking:** None.
- **Upgrade:** Install the first release with the updater once by hand from openmotion.studio; later releases arrive in the app. Updates install only on builds the updater can verify.
- **Refs:** `apps/desktop/src/main/updates.ts`, `apps/desktop/src/main/installer-update.ts`, `apps/desktop/src/main/index.ts`, `apps/desktop/src/renderer/src/updates.tsx`, `apps/desktop/scripts/assemble-updates.rb`, `.github/workflows/build.yml`, `apps/desktop/electron-builder.yml`, `docs/tech/desktop-updates.md`.

## 2026-11-20 — The website shows five MotionHub looks, under MotionHub's logo

- **What:** The front page's Looks section names its source with MotionHub's own logo and lists five looks by SuoSi: Clay World, Pixel Quest, Ink Scroll, Stage Light and Riso Pop, each to be shown in its own reel exported by the Studio, with a mark for each look down the reel's right side; until a reel is there, a slate names the look. The footer links MotionHub with its icon. The earlier films of one brief in three looks are gone, and the README shows the five looks' posters from MotionHub.
- **Why:** The section should show what looks can do at their most striking, and say plainly where they come from.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/index.html`, `site/studio.js`, `site/studio.css`, `site/media/`, `README.md`.

## 2026-11-20 — Looks drawn in real 3D build in the Studio

- **What:** A film that uses a look drawn with three.js (such as Clay World on MotionHub) builds, plays and exports: the Studio bundles its own three.js 0.187.0, the version motionhub's player uses, with its addons. The agent is told it is there, and a Remotion export pins the same version.
- **Why:** motionhub's spec lets a look's components import three.js, but the Studio provided only React and the runtime, and runs no package installer, so such a film could not build.
- **Breaking:** None. A project's own `node_modules/three` is no longer used for its film; the Studio's copy is.
- **Upgrade:** Nothing. It arrives with the next release.
- **Refs:** `apps/desktop/src/main/film/film.ts`, `apps/desktop/src/main/film/film.md`, `apps/desktop/src/main/film/remotion-export.ts`, `apps/desktop/electron-builder.yml`, `apps/desktop/package.json`, `docs/tech/architecture.md`.

## 2026-11-20 — The website's controls are one family

- **What:** The website's buttons, toggles, links and selects follow one set of components, after the Studio's own: raised buttons in three sizes with Download alone in vermilion; the language as on the Studio's Home, its icon and short name opening the languages by their own names, so more can follow; the theme (light, dark) as a segmented control that shows both choices; selects drawn by the page, their lists included, instead of the system; the pages in the top bar marked by an ink bar under the current one; a frosted top bar that takes an edge once the page scrolls; and a transport bar at the foot whose progress is a tinted band and whose chapters are named in the page's language. The first screen's demo no longer plays by itself or loops: it waits at its first frame with a play button, a click on it plays or pauses it, and it returns to its first frame when it ends; a click on the walkthrough's picture plays it too. The downloads, the first screen and the tour use the same buttons.
- **Why:** The top bar's controls read as generic framework widgets; a studio for visual work should look made by one.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/studio.css`, `site/studio.js`, `site/index.html`, `site/tour.html`, `docs/design.md`.

## 2026-11-20 — The website reads in Chinese, and the tour has its own page

- **What:** openmotion.studio reads in English or Chinese: the language menu in the top bar switches every word on the page, kept in the browser; a browser set to Chinese opens in Chinese, and `?lang=zh` or `?lang=en` picks one for a link. The 90-second tour moved from the front page to its own page, openmotion.studio/tour, with each of its six steps written out beside the film, lit as it plays and jumping to its place; its captions follow the page's language. The first screen links to it under the app's loop.
- **Why:** Many of the Studio's people read Chinese first; and a tour is easier to follow with its steps written down than as one more section of the front page.
- **Breaking:** None. A link to `/#tour` is sent on to `/tour`.
- **Upgrade:** Nothing.
- **Refs:** `site/index.html`, `site/tour.html`, `site/studio.js`, `site/studio.css`, `README.md`, `docs/tech/architecture.md`.

## 2026-11-19 — OpenMotionStudio v0.1.3

- **What:** A release that looks for updates at the repository's new address, `motionhubdev/openmotionstudio`, sends a failed update to openmotion.studio, and sets the name on Home in two weights. Installers for macOS (Apple silicon and Intel), Windows (x64) and Linux (x64 and ARM64 AppImages) are on GitHub Releases.
- **Why:** v0.1.0 to v0.1.2 find updates only through GitHub's redirect from the old address, which ends if anyone registers `motionhub-dev`; v0.1.2 announces this release to them while it still works.
- **Breaking:** None.
- **Upgrade:** Install v0.1.3 over v0.1.2. The Windows installer stays unsigned until SignPath is set up.
- **Refs:** `apps/desktop/package.json`, `apps/desktop/src/main/updates.ts`.

## 2026-11-19 — The repository is motionhubdev/openmotionstudio

- **What:** The repository moved from `motionhub-dev/open-motion-studio` to `motionhubdev/openmotionstudio`, and motionhub's from `motionhub-dev/motionhub` to `motionhubdev/motionhub`. The app now looks for updates at the new address, and the website, the README and the documents link there. Installers keep their file names.
- **Why:** The organisation was renamed to `motionhubdev` and the repository to the product's one-word name.
- **Breaking:** None while GitHub redirects the old addresses. v0.1.0 to v0.1.2 look for updates at the old address, which works only through that redirect; it ends if anyone registers `motionhub-dev`.
- **Upgrade:** Point a clone at the new address: `git remote set-url origin https://github.com/motionhubdev/openmotionstudio`. Install the next release to look for updates at the new address.
- **Refs:** `apps/desktop/src/main/updates.ts`, `site/index.html`, `README.md`.

## 2026-11-19 — The name is set in two weights

- **What:** Beside the mark, on the website's top bar and footer and on Home in the app, the name reads **OpenMotion** in weight and Studio in a regular, muted weight, as the address openmotion.studio splits it. In running text the name stays OpenMotionStudio.
- **Why:** To tie the name to its address and make it easier to read at a glance.
- **Breaking:** None.
- **Upgrade:** Nothing. The app shows it from its next release.
- **Refs:** `apps/desktop/src/renderer/src/logo.tsx`, `site/index.html`, `docs/design.md`.

## 2026-11-19 — The website moves to openmotion.studio

- **What:** The introduction page is served at openmotion.studio. studio.motionhub.dev and www.openmotion.studio answer with a permanent redirect to the same page there, path, query and `#` kept. The Studio's update notice now sends people to openmotion.studio to download an update.
- **Why:** The Studio has its own name and now its own address.
- **Breaking:** None. Links to studio.motionhub.dev, including the update notice in v0.1.0 to v0.1.2, keep working through the redirect.
- **Upgrade:** Nothing.
- **Refs:** `site/wrangler.jsonc`, `site/worker.js`, `apps/desktop/src/main/updates.ts`, `README.md`.

## 2026-11-19 — OpenMotionStudio v0.1.2

- **What:** A release with the Studio's own mark, the eased square, as the app's icon, window and tray icon and Home's logo, and with Windows releases set up to be signed through SignPath Foundation. Installers for macOS (Apple silicon and Intel), Windows (x64) and Linux (x64 and ARM64 AppImages) are on GitHub Releases.
- **Why:** To bring the Studio's new face to the people who use it; v0.1.1 announces it to them as an update.
- **Breaking:** None.
- **Upgrade:** Install v0.1.2 over v0.1.1. A pinned shortcut may keep the old icon until the system refreshes its icon cache. The Windows installer stays unsigned until SignPath is set up.
- **Refs:** `apps/desktop/package.json`, `README.md`.

## 2026-11-19 — The website's first film is re-shot, its films can be seeked, and it is light by default

- **What:** The first screen's loop is a new take of the real Studio: the bars of the "A story in numbers" template are marked with a note, Claude Code makes the tallest one vermilion and the bars rise one after another, its steps shown sped up, and the new cut is pushed in on. Its four steps jump to their place, as the tour's chapters do: a small Worker script (`site/worker.js`) answers byte ranges of the films, which static assets alone did not, so a browser played them from the start. The page is light by default, with a theme toggle in the top bar kept in the browser; GitHub has its mark there. The first screen's Download gives the installer for the visitor's system straight away and names it, with the way to the others; each system has its icon there and in the downloads, and the agents named on the first screen have their makers' marks. The shoot is scripted in `apps/desktop/scripts/shoot/` (Xvfb, ffmpeg, the real pointer through XTest, and `cut.py`).
- **Why:** The first screen has to show a change one can see at a glance; a step or a chapter that played from the start was a broken promise; an open studio reads better in daylight; a download should not need a scroll.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/`, `apps/desktop/scripts/shoot/`, `docs/tech/architecture.md`.

## 2026-11-19 — Windows releases are signed through SignPath Foundation

- **What:** A Windows release built by CI (a `v*` tag, or a run that prepares a draft release) sends its program and then its installer to SignPath, which signs both with SignPath Foundation's certificate once an approver accepts; CI stops unless both carry a valid signature. The `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` secrets are gone, replaced by the `SIGNPATH_API_TOKEN` secret and the `SIGNPATH_ORGANIZATION_ID` variable. The code signing policy, team roles and privacy statement are in `docs/ops/code-signing.md`, linked from the README and from the download section of studio.motionhub.dev.
- **Why:** A code-signing certificate's key now has to live in hardware, so a `.pfx` in a secret can no longer be had; SignPath Foundation signs open-source releases for free, from CI only.
- **Breaking:** None.
- **Upgrade:** Nothing. Builds stay unsigned until the SignPath settings are set; pushes and pull requests are never signed.
- **Refs:** `.github/workflows/build.yml`, `apps/desktop/scripts/check-signing.mjs`, `docs/ops/code-signing.md`, `site/index.html`.

## 2026-11-18 — The Studio has its own mark

- **What:** The app's icon, its window and tray icon and Home's logo are the Studio's own mark, the eased square: a rounded square split by an ease-in-out curve into deep and mid vermilion, in place of motionhub's two balls. Export stays vermilion, in the mark's colour, and marks on the picture stay cobalt.
- **Why:** The Studio needs a face of its own beside the catalogue's.
- **Breaking:** None.
- **Upgrade:** Nothing. A new install shows the new icon; a pinned shortcut may keep the old one until the system refreshes its icon cache.
- **Refs:** `apps/desktop/resources/icon.svg`, `icon.png`, `icon.ico`, `docs/design.md`.

## 2026-11-18 — The website shows the real Studio

- **What:** studio.motionhub.dev is rebuilt as one film in a dark screening room, with a transport bar at the foot carrying the timecode and the scenes. Its first screen says what the Studio is beside a 24-second loop of the real app (brief, build, mark the frame, edit, compare) whose five steps light as it plays. Then a 93-second tour of one real project with chapters and English and Chinese captions; one brief made in the Studio with three MotionHub looks (Riso Pop, Stage Light, Night Diagram, by SuoSi); the real first and revised cuts at the same instant; what the person owns, told as end credits; and the Studio beside generative video, Remotion and HyperFrames in three sentences. The page wears the Studio's eased-square mark.
- **Why:** Creators decide on what they see: the first screen has to show the app doing the work.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `site/index.html`, `site/studio.css`, `site/studio.js`, `site/favicon.svg`, `site/media/`.

## 2026-11-18 — Check for Studio updates (v0.1.1)

- **What:** General settings shows the installed version and checks GitHub for newer stable releases. Installed apps also check in the background unless the preference is switched off. A dismissible notice opens the official download page.
- **Why:** Creators can find a new desktop release while their project continues running.
- **Breaking:** None.
- **Upgrade:** Install a desktop build containing this change to see the new controls.
- **Refs:** `apps/desktop/src/main/updates.ts`, `apps/desktop/src/renderer/src/updates.tsx`.

## 2026-11-18 — First desktop release (v0.1.0)

- **What:** OpenMotionStudio packages the editor for macOS (Apple silicon and Intel), Windows (x64) and Linux (x64 and arm64).
- **Why:** People can start from a sample film, use a motion from motionhub, direct edits on the preview and export an MP4 from the installed app.
- **Breaking:** None.
- **Upgrade:** First install. Choose the download for your operating system and processor.
- **Refs:** `apps/desktop/package.json`, `apps/desktop/electron-builder.yml`, `.github/workflows/build.yml`.

## 2026-11-18 — The timeline folds while code is read

- **What:** Opening a file in the code view folds the timeline to its head, and leaving the code view opens it again,
  unless it was folded before.
- **Why:** Code is read line by line down the page; the timeline took a third of its height and showed nothing of it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-18 — Past conversations are kept; History is Versions

- **What:** New conversation keeps the one before in the project's `.motion-studio/conversations/` (as it was shown,
  without stills), and the assistant's clock opens Past conversations: those kept, newest first, each read as it was.
  The turns' checkpoints the clock used to open are now Versions, opened from the project's title menu.
- **Why:** The clock beside New conversation read as the conversation's history but showed the film's checkpoints, and
  New conversation threw the conversation away with no way back to it.
- **Breaking:** None. A conversation cleared before this is not recovered.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/conversations.ts`, `apps/desktop/src/renderer/src/past-conversations.tsx`,
  `apps/desktop/src/renderer/src/project-view.tsx` (`ProjectMenu`).

## 2026-11-18 — The film's voice is chosen and heard in the voice view

- **What:** The voice view lists the voices of each provider set up, searched by name, language or id; each is heard
  saying the film's own first line, and Use this voice has the agent give the film that voice and speak its lines
  again. Only keys and new providers are left to Settings. Every line voiced shows once, not as a disabled button too.
- **Why:** Choosing a voice meant leaving the film for Settings and back, and hearing it say a sentence the film never
  says.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/voice-view.tsx` (`VoicePicker`).

## 2026-11-18 — Voice is a view of its own

- **What:** Voice (配音) opens across the workspace beside the assistant, as the motion library does, instead of in
  the side panel: the script read straight through, a card for each scene with Play this scene and a row for each
  line in large type, played in place, added to the message with @, and lit while it is said; at the right, what the
  voice still needs, or the voice and voicing the lines waiting. The script shows while the voice is being set up.
- **Why:** In the side panel the script was a narrow list, and it was hidden until a voice could speak.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/voice-view.tsx` (replacing `voice-panel.tsx`), `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-18 — The motion library is a view of its own

- **What:** Motions (动效库) opens across the workspace beside the assistant, in place of the stage, the timeline and
  the project tools, instead of in the side panel: a search and tag chips over a grid of large posters (a poster
  pointed at plays its reel), the project's motions first, and a drawer for the motion opened, with its reel, what it
  is for, its colours, components and MOTION.md and its actions. Picture or Esc go back; applying a motion goes back
  to the picture to show the restyle.
- **Why:** In the side panel a motion could only be seen one poster and one dialog at a time.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/motion-library.tsx` (replacing `motion-panel.tsx`),
  `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-17 — Settings are in Home's sidebar

- **What:** Home's sidebar lists Settings' sections (General, Model Providers, Coding Agents, Voice Services,
  Diagnostics) at its foot, apart from the pages of work above, and each opens as one of Home's pages instead of a
  page over Home. The workspace folder is part of General, in the editor's Settings too. Home's header gear and the workspace row at the sidebar's foot are gone. Settings opened from a
  setup step or Ctrl/⌘ , has a back arrow to where the person was; leaving with unsaved edits asks first. In the
  editor Settings is still a page of its own.
- **Why:** Home's sidebar held three rows and a wide gap, and Settings covered Home with a second sidebar of its own.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/renderer/src/settings.tsx` (`embedded`),
  `apps/desktop/src/renderer/src/app.tsx`.

## 2026-11-17 — The motion library opens from the top bar

- **What:** Motions (动效库) is a button in the editor's top bar beside Voice, with how many motions the project holds,
  and opens its panel in the project tools as Voice does, with a back arrow and its title. Its tab is gone: the
  project tools are Outline, Assets and Code.
- **Why:** Applying a motion restyles the whole video, as voicing it speaks the whole video; it was the third of four
  tabs, where few found it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-17 — A read-only code view

- **What:** A Code tab lists the project's files; a code file opens across the stage in place of the picture,
  read-only, with line numbers and its syntax coloured, Copy and Open in your editor. A scene, layer or line of the
  outline shows the lines of film.tsx that write it, and lines selected go with the next message as a reference
  (`film.tsx:3-5`, with their text). The assistant stays beside it.
- **Why:** The film is code the agent writes, and there was no way to read it, or point at a part of it, without
  leaving the Studio.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/code-view.tsx`, `apps/desktop/src/main/files.ts`, `apps/desktop/src/shared/spans.ts`;
  `sugar-high` 2.6.0 (a dev dependency, bundled into the renderer).

## 2026-11-17 — Assets are renamed, trashed and kept current

- **What:** A file the video does not use is renamed (its extension kept) or moved to the system's trash from its
  dialog in Assets; one it uses says why it cannot be. Assets say how many files the video leaves out, with Show only
  these. The list is read again when the window comes back into focus or the film is rebuilt, and its refresh button
  is gone.
- **Why:** A file once imported could only be renamed or cleared away in the file manager, and the list showed what
  was there only after a press of refresh.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/assets.ts` (`renameAsset`, `trashAsset`), `apps/desktop/src/renderer/src/assets-panel.tsx`.

## 2026-11-17 — Assets and motions are reached from the composer and by dropping files

- **What:** The composer's + opens Import files…, From the assets and From the motion library. Files from the
  computer dropped anywhere on the workspace are imported into `media/` and go with the next message. The Assets and
  Motions tabs say how many they hold, and Start from a look opens the motion library.
- **Why:** Both panels sat behind the Outline with nothing in the way of making a film leading to them.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/renderer/src/project-view.tsx`,
  `apps/desktop/src/preload/index.ts` (`importDroppedAssets`).

## 2026-11-17 — Motions are applied to the video, and assets dragged where they go

- **What:** The Motions panel (动效库 in Chinese) opens on motionhub's whole catalogue instead of an empty search, and
  a motion is applied to the video: it is taken into the project if needed and the agent is asked, after a
  confirmation, to restyle the film with it, keeping the film's words, scenes and timing. The project's motions are
  marked in use or not, preview their reel, and one from the hub the film does not use can be removed (its folder
  and its line in `motions.lock.json`). Assets are dragged onto the picture (a mark there asking for the file) or
  onto the composer; a sound plays in place with its length, a typeface shows itself, and a file the film uses is
  marked In use. The Chinese tray now says 一个区域 for a region.
- **Why:** Use and Import only copied files into the project, so nothing on screen changed, and the catalogue showed
  nothing until someone guessed a word to search for.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/motion-panel.tsx`, `apps/desktop/src/renderer/src/assets-panel.tsx`,
  `apps/desktop/src/main/motions.ts` (`removeMotion`), `apps/desktop/src/main/project.ts` (`projectSource`).

## 2026-11-17 — Home's covers are sharp and whole

- **What:** A project's cover is kept with its long side at 1280 px (it was 640 px wide) and drawn whole on the stage's
  dark: a portrait or square film shows its full frame instead of a cropped, enlarged middle. A cover taken smaller
  before is taken again the next time the project is opened.
- **Why:** On a high-density screen Home's large card enlarged a 640 px cover about twice, and a portrait film's
  cover was cropped to its middle third and enlarged again, so it looked blurred.
- **Breaking:** None.
- **Upgrade:** Nothing: a project opened once has its new cover.
- **Refs:** `apps/desktop/src/main/film/capture.ts` (`COVER_SIDE`, `jpegSize`), `apps/desktop/src/renderer/src/styles.css`
  (`.project-art`).

## 2026-11-17 — Home's header switches the theme and the language

- **What:** Home's header has the language as 中文 or EN and the theme as one icon (a moon in light, a sun in dark),
  each switching to the other at a click and saved as the preference Settings holds; Follow system stays in Settings.
  Its New video button is removed: the prompt below it, a template and Ctrl/⌘ N make one. Open project moves into the
  prompt, beside Start creating.
- **Why:** The look and the language were three clicks away, and New video said twice what Home's prompt is for.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx` (`Home`).

## 2026-11-17 — The Chinese interface says 视频, not 影片

- **What:** Every Chinese label, message and hint that named the film (`film.tsx`) as 影片 names it 视频, counted with
  个 (这个视频, 第一个视频): 新建视频, 导出视频, 视频预览 and the rest. The English is unchanged.
- **Why:** 影片 reads as a cinema film; what people make here are videos, and 视频 is the word they use for them.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/shared/translations.ts`, `docs/design.md`.

## 2026-11-17 — A film made without a name is film-<id>

- **What:** New film, and a film whose brief leaves no usable name, makes its folder `film-` and six random letters and
  digits (`film-k3x9q2`) instead of `Untitled film`, `Untitled film 2`, …; a taken one is drawn again. Names given
  (a brief's first line, a template's name, a copy) are kept as they were, numbered when taken.
- **Why:** A folder name with a space has to be quoted in a shell and escaped in a URL, and numbered untitled films
  said nothing a random ID does not.
- **Breaking:** None. Existing projects keep their folders.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/main/project.ts` (`newFilmName`, `createInWorkspace`).

## 2026-11-17 — The outline's row actions say what they do

- **What:** A row's actions in the outline sit on the row in its colour, muted until pointed at, instead of in a
  floating box with a shadow. Adding a row to the message is @, as in the composer, instead of a speech bubble; playing
  a layer alone is ▷ in a square instead of stacked squares. They show on hover or keyboard focus, and no longer stay over a row's
  end after it is clicked, nor cover a selected row's outline.
- **Why:** The stacked squares read as copy and the bubble as a comment, and the box covered the row it acted on.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/outline.tsx`, `apps/desktop/src/renderer/src/styles.css` (`.row-actions`).

## 2026-11-17 — The film's size and frame rate are chosen on the stage

- **What:** The film's size and rate at the stage's foot open a menu of the usual sizes — landscape 16:9 (1920×1080,
  3840×2160, 1280×720), portrait 9:16 (1080×1920), portrait 4:5 (1080×1350) and square (1080×1080), each with where it
  is used — and the rates 24, 25, 30 and 60. A size and a rate chosen there change nothing until Change the film
  confirms them, under a line saying what will change and what the agent will do; then they go to the agent as one
  exact request: it changes
  `export const film` in film.tsx, keeps the scenes' lengths in seconds, scales a frame of the same shape and lays every
  scene out again for a new one. The menu waits while the agent is not ready or is working.
- **Why:** A film made for one platform often needs another's frame; the size was shown but could only be changed by
  describing it. The Studio still does not write film.tsx: a new shape needs the scenes laid out again,
  which is the agent's work.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/preview.tsx` (`SpecMenu`, `specRequest`).

## 2026-11-17 — The agent is chosen at the composer's foot

- **What:** The chip that chooses the project's agent and model moves from the assistant's head to the composer's foot,
  left of Send. Its menu opens upward, as wide as the composer. The project's tokens stay in the head, before History
  and New conversation.
- **Why:** Which agent a message goes to belongs beside the button that sends it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx` (`AgentChip`), `apps/desktop/src/renderer/src/styles.css`.

## 2026-11-17 — The editor's bar has no Settings button

- **What:** The gear at the end of the editor's top bar is removed. OpenMotionStudio's settings open from Ctrl/⌘ , or
  from the Open Settings row of the keyboard shortcuts dialog, which is now a button; Home keeps its gear, and a model
  or a voice is still set up from the assistant's model menu and the Voice panel.
- **Why:** The settings it opened are the app's (theme, language, launch at login), not the film's; in the editor's bar
  it competed with Voice and Export MP4 for what the bar is about.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx` (`Shortcuts`).

## 2026-11-17 — A picked element's properties are changed on the picture; the Inspector is gone

- **What:** Picking an element on the picture opens its properties in the mark's sheet: its words (when it holds
  nothing else), size, weight, colour, fill and opacity. Each change shows on the picture at once; Apply sends it to the
  agent as exact changes to make in film.tsx (Add to message keeps it for the next message, Cancel puts the picture
  back). A mark carries the changes (`Mark.changes`), checked in the main process against the properties a mark can
  change. The Inspector tab, which only showed the element last picked, is removed; the project tools are Outline,
  Assets and Motions.
- **Why:** The Inspector showed what an element was but changed nothing, away from the picture. Trying a size or a
  colour where it is seen, then having the agent write it at its source, is the shorter way to the change.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/preview/pick.ts` (`oms:tweak`), `apps/desktop/src/renderer/src/preview.tsx` (`Stage`),
  `apps/desktop/src/main/agent/marks.ts`, `apps/desktop/src/shared/preview.ts` (`TWEAKABLE`).

## 2026-11-17 — Export MP4 is one split button

- **What:** The top bar's Export reads Export MP4 and is joined with the chevron beside it into one split button: the
  MP4 on its left, the other ways to export (a Remotion project) behind the chevron on its right.
- **Why:** The chevron sat apart in another style, so it did not read as part of exporting, and Export did not say what
  it makes.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`, `apps/desktop/src/renderer/src/styles.css` (`.export`).

## 2026-11-17 — Keyboard shortcuts open from a question mark, in a wide dialog

- **What:** The top bar's keyboard shortcuts button is a question mark, the key that opens them, and the dialog is wide
  with its groups side by side in up to three columns instead of one tall list.
- **Why:** The keyboard icon did not say what it opened, and the tall list scrolled on a short window.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx` (`Shortcuts`), `apps/desktop/src/renderer/src/styles.css`.

## 2026-11-17 — Voice is a panel with every line

- **What:** Voice opens a panel in the project tools instead of a dialog. It shows the film's voice, its provider and
  how its captions show, with Voice settings and, when another voice is selected, a way to have the agent use it; every
  line by scene, voiced (with its length) or waiting, each played in place in the film; and, at its foot, voicing the
  lines waiting with how many characters that speaks, its progress and what it did. The setup steps (a provider, the
  film's voice) are the same, and the panel stays open while Settings sets a provider up.
- **Why:** The dialog said how many lines were spoken but not which, and could not play one; a modal dialog also hid
  the film while voicing it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/voice-panel.tsx`, `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-17 — The title menu is about the project alone

- **What:** The editor's title menu no longer lists other projects, Home or the film's size, rate and length; Show in
  folder moves to its foot with the folder's path written out, and every row has its icon (rename, duplicate, the
  window move, the folder).
- **Why:** Switching projects and going Home already have their place (the Home icon beside the title, and Home's
  library); in the project's own menu they made it long and mixed what is this project's with what is not.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx` (`ProjectMenu`), `apps/desktop/src/renderer/src/styles.css`.

## 2026-11-17 — The project's title menu holds what can be done to the project

- **What:** The editor's title menu now renames the project (also a double-click on the title), shows its folder,
  duplicates it as a new project beside it, and moves it to a window of its own or back to the main window, whichever
  applies; it shows the film's size, rate and length, the projects with a task running, the five opened last, and
  Home. The top bar's separate "Open in editor window" button is gone into that menu. The gear says it is
  OpenMotionStudio's settings and sits apart at the bar's end.
- **Why:** The pop-out icon read as a browser window, the menu offered both window moves at once, and a gear in a
  project's bar read as that project's settings.
- **Breaking:** Renaming a project renames its folder on disk.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx` (`ProjectMenu`), `apps/desktop/src/main/project.ts`
  (`renameProject`, `duplicateProject`, `folderName`), `apps/desktop/src/main/index.ts` (`renameKnown`).

## 2026-11-17 — Every timeline lane is drawn

- **What:** A film with more layers than the timeline is tall now draws every lane when the timeline is scrolled down.
  The tracks and the names column take the height of their lanes, at least the timeline's.
- **Why:** The tracks were as tall as the timeline's visible part, so scrolling down showed the names of the lower layers
  beside empty space.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/styles.css` (`.timeline .tracks`, `.timeline .names`).

## 2026-11-17 — A hidden panel leaves a rail

- **What:** Hiding the assistant or the project tools leaves a narrow rail in its place, its icon and name written down
  it, as the folded timeline leaves its head; clicking anywhere on the rail brings the panel back, and the whole folded
  timeline head unfolds it too. The assistant's rail shows a pulsing dot while the agent works. The top bar's buttons
  for hidden panels are gone; [ and ] still toggle them.
- **Why:** A hidden panel was only findable from two small icons in the top bar, far from where it had been.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`, `apps/desktop/src/renderer/src/styles.css`.

## 2026-11-17 — A step's long command wraps inside the assistant

- **What:** A step of the agent's work that names a long path or command (a coding agent running
  `"C:\WINDOWS\System32\…\powershell.exe" -Command …`, say) wraps inside the assistant instead of running past its
  edge, and its icon stays by the first line. A step's output, the agent's words between its steps and its Markdown
  replies wrap an unbroken token the same way.
- **Why:** A path with no break in it set the step's width, and the assistant cut it off.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/styles.css` (`.tool summary`, `.markdown`).

## 2026-11-17 — Long names stay inside the workspace's panels

- **What:** Names that are longer than their place no longer run out of it or break badly. The chips under a finished
  turn end in an ellipsis inside the assistant, with the whole name on hover. A timeline lane named by a long layer
  id ends in an ellipsis instead of being cut mid-word. The stage's Pick, Region and Guides keep their words on one
  line instead of breaking a Chinese word per character. A reference card shows its scene's id as written rather than
  in capitals, and wraps a long path. The inspector's note flows as one sentence around its key.
- **Why:** A scene named by a long line pushed the turn's card past the assistant's edge, and the other panels had the
  same kind of break with long names or in Chinese.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/styles.css`, `apps/desktop/src/renderer/src/assistant.tsx`,
  `apps/desktop/src/renderer/src/inspector.tsx`.

## 2026-11-17 — A motion taken during a coding agent's turn is kept

- **What:** When Codex or Claude Code took a motion from motionhub through the Studio's tools during a turn, the end of
  the turn treated the new motion as the agent's edit and "put it back" to absent, deleting its files while the film
  still imported them (`Could not resolve "../motions/@…"`). The motion is now kept as taken; an agent's edits to any
  motion still go back.
- **Why:** It deleted a motion's files from the person's project and broke the film's build.
- **Breaking:** None.
- **Upgrade:** A project hit by it keeps the motion's empty folders and its `motions.lock.json` entry: delete the empty
  `motions/@<scope>/<slug>/` folder and take the motion again from the Motions panel, or ask the agent to.
- **Refs:** `apps/desktop/src/main/workspace.ts` (`outsideTurn`), `apps/desktop/src/main/__tests__/outside-turn.test.ts`.

## 2026-11-17 — Templates draw in their own face

- **What:** The templates set their type in Inter instead of the system's face: a template copy gets `media/Inter.woff2`
  and its licence (`media/Inter-OFL.txt`), and its film imports and declares the face. The preview and the export
  now load the faces a film declares itself before drawing any frame, not only its motions'. Home's template videos
  were rendered again in Inter.
- **Why:** A template looked different on every computer, and its preview video showed the face of the computer that
  rendered it.
- **Breaking:** None.
- **Upgrade:** Nothing. Template copies made before keep the system's face.
- **Refs:** `apps/desktop/src/main/examples.ts`, `apps/desktop/resources/fonts/`, `apps/desktop/src/preview/core.tsx`.

## 2026-11-16 — Templates play as the Studio renders them

- **What:** Home's template cards and template preview play a video of each template exported by the Studio itself,
  with its poster frame, instead of an HTML redrawing of it. `pnpm templates` renders them again after a template
  changes; a test fails until it has. The renderer's content policy allows media from the app itself.
- **Why:** The redrawing could drift from what the engine draws, so the preview could promise a film the template does
  not make.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/scripts/render-templates.mjs`, `apps/desktop/src/renderer/src/templates/`,
  `apps/desktop/src/main/__tests__/examples.test.ts`.

## 2026-11-16 — Home moves, and shows the tasks that need you

- **What:** Home's pages, an opened template, Settings and the editor come in with a short rise; cards lift and their
  covers lean in under the pointer; Home draws its shape while the library loads. A task over a project's cover shows
  a progress ring and a progress line while it runs, and a pulsing dot when it needs the person. The tray says how
  many tasks need the person and run, lists each project that needs them, and shows the count on the dock and beside
  the tray icon on a Mac; the tray is now in the interface's language. Reduced motion turns all of it off.
- **Why:** A visual tool should feel alive without moving the film, and a task waiting on the person in the
  background was easy to miss.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/renderer/src/styles.css`,
  `apps/desktop/src/main/index.ts` (`showTasksInTray`).

## 2026-11-16 — Home starts a film from a description

- **What:** Home opens on a prompt: describe the film, and Start creating makes a project named from the description
  and sends it to the agent as the first message once the agent and the film are ready (it waits in the composer
  without an assistant). The project opened last is a large card with Continue editing, the next four beside it.
  The rail has icons and lists the shortcuts under Help: Ctrl/⌘+N a new film, Ctrl/⌘+O open a project, Ctrl/⌘+,
  Settings, and / to the prompt or the project search. Launch at login is a switch, and every settings section's
  heading sits at the same place.
- **Why:** Starting a film took a blank project, the editor and the assistant before the person could say what they
  wanted; a creative tool should start from the idea.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/main/project.ts` (`filmName`),
  `apps/desktop/src/main/index.ts` (`takeBrief`).

## 2026-11-16 — Settings is a page, with General preferences and launch at login

- **What:** Settings opens as a page over Home or the editor (its film paused) with sections for General, Model
  Providers, Coding Agents, Voice Services, Workspace and Diagnostics. General holds the theme (system, light, dark),
  the language and launch at login (installed Windows and macOS builds). Leaving a provider form with edits asks to
  save or discard; a change made in another window is announced instead of overwriting the form. Every pick list is
  one shared select. Open logs folder moved from Workspace to Diagnostics.
- **Why:** The models dialog had grown into the place for every app setting, and preferences had nowhere to live.
- **Breaking:** `settings.json` gains a `preferences` object (`theme`, `language`, `onboardingComplete`,
  `backgroundNoticeSeen`).
- **Upgrade:** Nothing: a settings file without it uses the system's theme and language.
- **Refs:** `apps/desktop/src/renderer/src/settings.tsx`, `apps/desktop/src/renderer/src/select.tsx`,
  `apps/desktop/src/main/providers.ts`.

## 2026-11-16 — The interface is in English or Chinese

- **What:** Every label, message and native dialog the Studio writes is translated to Chinese when the system's
  language is Chinese or Chinese is chosen in Settings → General; the switch is live in every window. A film's words,
  project and motion names, model replies and identifiers are never translated. In Chinese, an English error the
  Studio has no translation for is summarized, with its exact text one click away.
- **Why:** Many of the creators the Studio is for work in Chinese.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/shared/i18n.ts`, `apps/desktop/src/shared/translations.ts`,
  `apps/desktop/src/renderer/src/preferences.tsx`.

## 2026-11-16 — Home replaces the launcher, with a project library

- **What:** Home has Home, My projects and Templates. The project library keeps every project opened, with its cover
  (a still of its film), when it was last opened and modified, search, sort and a grid or list; a project can be
  removed from the list (its files stay) or, when its folder is gone, located again. A template card shows its
  film and plays it on hover; opened, it plays on the stage as the editor does before a copy is made. A first run walks through appearance, the workspace and an assistant. The first close of the main window
  explains that tasks keep running in the tray. Home refreshes when the person returns from an editor, and reopening
  a project moves it to the top.
- **Why:** The launcher showed ten recent paths and no picture of the work; a visual tool's home should show the films.
- **Breaking:** The recent list (`recent-projects.json` in userData) is replaced by the library (`projects.json`); the
  `recentProjects` IPC call is gone. A project's cover is `.motion-studio/cover.jpg` inside it.
- **Upgrade:** Projects opened before do not carry over: open each once (Open project) to add it to the library.
  `recent-projects.json` can be deleted.
- **Refs:** `apps/desktop/src/renderer/src/home.tsx`, `apps/desktop/src/main/project.ts`, `apps/desktop/src/main/index.ts`,
  `docs/design.md`.

## 2026-11-15 — Runtime diagnostics stay in a fixed local log folder

- **What:** Write structured startup, task, build, IPC failure and process-crash diagnostics to main.log in the
  operating system's app log directory. Settings → Workspace offers Open logs folder. Keep one rotated previous
  log, with each file capped at 5 MiB. Record technical context without IPC arguments or conversation payloads,
  and redact credential fields and common secret patterns. Logging failures do not block normal app work.
- **Why:** Packaged applications otherwise lose the terminal output needed to diagnose startup and spawn failures.
- **Breaking:** None.
- **Upgrade:** Nothing. On macOS the folder is ~/Library/Logs/OpenMotionStudio; Windows and Linux use logs/ under
  Electron's userData folder. Logs stay on the computer and are not uploaded.
- **Refs:** `apps/desktop/src/main/log.ts`, `apps/desktop/src/main/logging-startup.ts`.

## 2026-11-15 — Packaged apps can start the film bundler

- **What:** Load esbuild's JavaScript API from app.asar.unpacked so its native executable resolves beside it.
  The desktop driver can now target an installed executable with OMS_EXECUTABLE, using an isolated profile.
- **Why:** Installed builds tried to spawn esbuild inside the virtual app.asar archive when opening a new film or
  template, despite the executable already being unpacked: ENOENT on Windows and ENOTDIR on macOS.
- **Breaking:** None.
- **Upgrade:** Reinstall the rebuilt app; project files and settings need no changes.
- **Refs:** `apps/desktop/src/main/film/film.ts`, `.claude/skills/run-desktop/drive.mjs`.

## 2026-11-15 — The app name is consistently OpenMotionStudio

- **What:** Use OpenMotionStudio in application and installer metadata, UI, notifications, template branding,
  agent prompts and client titles, exported project text, the website and documentation.
- **Why:** The installer and several other surfaces still displayed the spaced form of the product name.
- **Breaking:** The packaged product name changes, including its executable, application bundle, shortcuts and
  Electron's default userData directory. Package identifiers, appId and repository URLs stay the same.
- **Upgrade:** Existing project folders are unchanged. Development profiles under the previous product name can be
  moved to the new userData location while the app is closed to keep their settings and recents.
- **Refs:** `apps/desktop/package.json`, `apps/desktop/electron-builder.yml`, `site/index.html`.

## 2026-11-15 — New films and template copies use a configurable workspace

- **What:** New film creates a fresh project directory without a folder picker. Every template click makes a new
  copy. Both use Documents/OpenMotionStudio by default; Home shows the workspace path and opens Settings → Workspace
  to change it. Existing names get numeric suffixes, including simultaneous creations.
- **Why:** Starting a film should not require choosing an empty folder, and template clicks should preserve prior work.
- **Breaking:** Clicking a template creates a new project instead of reopening its userData/Examples copy.
- **Upgrade:** Existing projects stay in place and can be reopened from Recent or Open folder. A chosen workspace is
  saved in settings.json's optional `workspace` field and applies to future projects only.
- **Refs:** ADR 0015, `apps/desktop/src/main/project.ts`, `apps/desktop/src/main/examples.ts`,
  `apps/desktop/src/renderer/src/settings.tsx`.

## 2026-11-15 — Projects keep working behind Home and dedicated editor windows

- **What:** One main window switches between Home and retained project sessions; closing it hides it to the tray.
  Home shows tasks, waits and progress, with Open here and Open in editor window. A project's existing editor view
  moves into a dedicated window with Ctrl/Cmd+Shift+N, or back to the main window. Closing an editor or switching
  projects keeps its agent and export running, while hidden previews pause playback. Explicit Quit ends background
  tasks. Projects have isolated preview/render sessions; shared settings and recents use serialized atomic saves.
- **Why:** The person should be able to leave an agent working, close its editor and return to its progress from Home.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** ADR 0014, `apps/desktop/src/main/workspace.ts`, `apps/desktop/src/main/index.ts`,
  `apps/desktop/src/main/film/capture.ts`.

## 2026-11-15 — The home screen uses the Studio icon and OpenMotionStudio name

- **What:** The launcher shows the same icon as the packaged app and writes its heading as OpenMotionStudio.
- **Why:** The home screen should identify the Studio with its own icon and joined name.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/app.tsx`, `apps/desktop/src/renderer/src/logo.tsx`.

## 2026-11-15 — The editor has a Home button beside the project's name

- **What:** The editor's top bar starts with a Home icon, a chevron and the project's name. Home returns to the launcher.
- **Why:** The brand mark did not make the way back to the home screen clear.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-15 — Saving a voice returns to narration, and local agent tools bypass proxies

- **What:** Save in voice settings keeps the selected voice id and closes Models, returning to Voice when opened
  there. Generation uses that selection. External agents bypass proxies for the Studio's loopback MCP server;
  Codex must discover the Studio tools before a turn starts, with connection failures reported before a model call.
- **Why:** The selected voice was only used for a sample, saving left the dialog open, and a system proxy could
  send local tool discovery through a proxy that returned HTTP 502, leaving the agent without film or voice tools.
- **Breaking:** None.
- **Upgrade:** Select and save the voice once; earlier selections were not stored. Reopen the app for existing agent
  processes to pick up the local proxy bypass.
- **Refs:** `apps/desktop/src/renderer/src/settings.tsx`, `apps/desktop/src/main/agent/harness.ts`,
  `apps/desktop/src/main/agent/codex.ts`.

## 2026-11-15 — A film without a voice offers settings and generation with the agent

- **What:** Voice offers Voice settings and Generate with agent when the film has no voice selected. Settings opens
  the configured voice provider in Models; generation opens the assistant and asks the current agent to choose a
  suitable voice, generate the narration and check it. Generation is available when the agent is connected and idle.
- **Why:** The dialog explained how to ask for a voice but offered no way to act on it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/voice-dialog.tsx`, `apps/desktop/src/renderer/src/project-view.tsx`,
  `apps/desktop/src/renderer/src/assistant.tsx`.

## 2026-11-15 — MiniMax's group id is optional

- **What:** MiniMax's voice settings can be saved and sampled without a group id. The form labels it optional, and
  speech requests include `GroupId` only when it is set; clearing it also clears it for a sample using a stored key.
- **Why:** Requiring a group id blocked accounts that authenticate with their API key alone.
- **Breaking:** None.
- **Upgrade:** Nothing; an existing group id is still used when set.
- **Refs:** `apps/desktop/src/main/providers.ts`, `apps/desktop/src/main/voice.ts`,
  `apps/desktop/src/renderer/src/settings.tsx`.

## 2026-11-14 — A Remotion project exported from the Studio speaks the film's narration

- **What:** The Remotion export writes `@motionhub/remotion` 0.6 and `@motionhub/runtime` 0.8, gives a narrated film's
  speech to the binding as `src/voice.json`, and copies its clips into `public/voice/`; Remotion times the lines, plays
  the narration and ducks the sounds under it as the Studio's own export does.
- **Why:** A narrated film exported to Remotion lost its voice and its lines' timing.
- **Breaking:** None.
- **Upgrade:** Nothing; a project exported before keeps its versions.
- **Refs:** `apps/desktop/src/main/film/remotion-export.ts`, motionhub-dev/motionhub#109.

## 2026-11-14 — A film's lines are spoken in a voice the person chooses

- **What:** Models has Voices: Azure, ElevenLabs, MiniMax and OpenAI, each with how to get its key, its voices and a
  sentence to hear; there is no default voice. A film names its voice (`<Film voice="azure:zh-CN-XiaoxiaoNeural">`,
  `@motionhub/runtime` 0.8.0), and Voice in the top bar, or the agent's `voice_lines`, speaks its lines into the
  project's `voice/`, only those whose words changed. A voiced line lasts as long as its speech; the preview plays the
  narration, the export mixes it, and a `<Sound duck>` sinks under it; `captions="words"` lights each word as it is
  said. The agent lists voices with `list_voices`, and `check` names lines not yet spoken and speech cut short.
- **Why:** A film's script had no voice, and its captions no timing from speech.
- **Breaking:** None.
- **Upgrade:** Nothing; `@motionhub/runtime` moves from 0.7.0 to 0.8.0. A voice provider's key is sealed in
  `keys.json` like a model's.
- **Refs:** ADR 0011, ADR 0012, `docs/tech/sound-and-captions.md`, `apps/desktop/src/main/voice.ts`,
  `apps/desktop/src/main/narration.ts`, `apps/desktop/src/renderer/src/voice-dialog.tsx`.

## 2026-11-14 — A Remotion project exported from the Studio plays the film's sounds

- **What:** The Remotion export writes `@motionhub/remotion` 0.5 and `@motionhub/runtime` 0.7, plays the film's sounds
  with `<FilmAudio>` in `src/Root.tsx`, and copies each sound file into the project's `public/`. A film with `<Sound>`
  rendered by Remotion now carries them; before, it did not render there.
- **Why:** The Studio's films gained sounds, and an exported project should play what the film does.
- **Breaking:** None.
- **Upgrade:** Nothing; a project exported before keeps its versions.
- **Refs:** `apps/desktop/src/main/film/remotion-export.ts`, motionhub-dev/motionhub#107.

## 2026-11-14 — A film's lines are timed, shown as captions and exported as subtitles

- **What:** A `<Line>` can say when it is said (`at`, `dur`); lines that do not share their scene evenly.
  `<Film captions>` shows the line being said at the foot of the picture, in the preview and the export alike. Every
  MP4 export carries the lines as a subtitle track and writes them beside it as an `.srt` file. The timeline shows the
  lines on a Lines row.
- **Why:** A film's script had no timing and could not be read with the sound off.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/sound-and-captions.md`, `apps/desktop/src/main/film/captions.ts`, `apps/desktop/src/renderer/src/timeline.tsx`.

## 2026-11-14 — A film plays music and sound effects, and exports with sound

- **What:** A film's `<Sound>` elements (`@motionhub/runtime` 0.7.0; ADR 0010) play in the preview, in step with the
  picture, and are mixed into the exported MP4 as AAC; a film with none exports picture only, as before. Assets take
  MP3, WAV, M4A and OGG files and play them; the timeline shows each sound on a Sound row with its waveform; the stage
  bar turns the preview's sound off; the export dialog says what is mixed; the agent learns `<Sound>`, and its `check`
  lists the sounds and fails on a missing file. Each file's waveform is kept in `.motion-studio/peaks/`.
- **Why:** A film had no way to carry sound.
- **Breaking:** None.
- **Upgrade:** Nothing; `@motionhub/runtime` moves from 0.5.0 to 0.7.0.
- **Refs:** ADR 0010, `docs/tech/sound-and-captions.md`, `apps/desktop/src/main/film/mix.ts`, `apps/desktop/src/preview/sound.ts`.

## 2026-11-14 — Questions take the composer's place, failures say what to do, a new start

- **What:** A question the agent asks with answers now stands where the composer was, the conversation dimmed behind
  it, with its recommended answer marked and "Something else…" back to the box; answered, it stays as a dashed card
  with the answer. A failed turn is a card that offers what to do: Open Models (or Sign in, or Change the cap), Use
  another agent, and Try again with the message that is back in the box. An empty conversation offers four ways to
  start, the brief among them, and how to point at the picture.
- **Why:** A question was easy to miss in the conversation, a failure left the person to work out the next step, and
  the empty conversation said little.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/main/agent/claude.ts`,
  `apps/desktop/src/shared/api.ts`, `docs/design.md`, `docs/tech/assistant-panel.md`.

## 2026-11-14 — Point at anything with @, import with +, one tray for the next message

- **What:** Typing @ in the composer (or its @ button) opens a picker over the film's scenes, layers and lines and the
  project's assets and motions, narrowed as you type; a pick joins the next message. + imports images or fonts into
  the project and adds them too. References and marks now sit in one tray over the composer with their count, and
  Send reads "Send 3". A motion in the project can be a reference.
- **Why:** Pointing the agent at a part of the film or the project took a trip to another panel.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/reference-picker.tsx`, `apps/desktop/src/renderer/src/assistant.tsx`,
  `apps/desktop/src/main/agent/references.ts`, `docs/design.md`.

## 2026-11-14 — Choose your coding agent's model and effort; the agent sits at the assistant's top

- **What:** Claude Code's model (an alias or a full name), effort, fallback model and cap per turn, and Codex's model
  (from its own list) and effort, are set in Models under Your coding agents and kept in the app's `settings.json`
  (`agents`). The project's agent is now a chip at the top of the assistant, with a dot for whether it can take a
  message; its menu changes the agent and, for Claude Code or Codex, its model and effort. The composer's picker is
  gone, and New conversation is an icon. A Claude Code turn stopped at its cap says so, and counts its tokens.
- **Why:** The person picks how their own agent runs, as they would in its own app, and sees which agent and model a
  project talks to before sending.
- **Breaking:** None.
- **Upgrade:** Nothing; unset settings leave each agent on its own defaults.
- **Refs:** `apps/desktop/src/main/providers.ts`, `apps/desktop/src/main/agent/claude.ts`,
  `apps/desktop/src/main/agent/codex.ts`, `apps/desktop/src/renderer/src/assistant.tsx`, `docs/tech/architecture.md`.

## 2026-11-14 — A turn reads as one block and ends with its outcome

- **What:** A turn's tool calls are one framed block ("How it got there · read 2 files · edited 1 file · checked
  twice"), open while it runs and folded after, with what the agent said between calls inside it and its answer
  under it; files are named in the project, never by their whole path. The turn's card says how it ended (Done,
  Stopped, Failed), its time and tokens, the files it changed, its last check, the film's new length and what changed,
  with Go back to before this and Copy. The last three turns are drawn whole, earlier ones behind "Show N earlier
  turns". While a turn runs, its phases show as a row of steps, and Send is a red Stop. A long answer no longer clips
  in a full conversation.
- **Why:** The work split a turn into many lines and buried its answer, outside agents' paths named the person's
  folders, and the end said little of what the turn did.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/renderer/src/activity.ts`, `docs/design.md`.

## 2026-11-14 — Every turn says its tokens and time, and is logged

- **What:** Each turn of every agent ends with its time and tokens (input, cached, cache written, output, reasoning,
  model calls), shown on the turn's card ("Worked for 1m 12s · 18.4k tokens", the parts on hover), with the project's
  total beside the assistant's title. Each turn is also appended as one JSON line to the project's
  `.motion-studio/usage.jsonl` (ADR 0009), with Claude Code's reported cost there, never shown. Chat Completions
  providers' cached prompt and reasoning tokens are now read too.
- **Why:** To track and tune the agents' turns, and so the person sees what a turn took.
- **Breaking:** None.
- **Upgrade:** Nothing; a project's log starts with its next turn, and git already leaves `.motion-studio/` out.
- **Refs:** ADR 0009, `apps/desktop/src/main/usage.ts`, `docs/tech/assistant-panel.md`.

## 2026-11-14 — The outline follows the playhead and shows the film

- **What:** The outline is one row a scene (a frame of it, its first line, number, start and length) on a rail that
  marks the scenes played, the one playing and how far into it the playhead is. The scene playing opens and the one
  left closes, unless the person folded it; Collapse all / Expand all sits at the top, the film's own layers in a group
  of their own. Layers are listed by name, topmost first; a scene's first line is its title and no longer repeated, and
  the "Script · read only" and size labels are gone. A layer hovered in the outline or on the timeline is lit in both
  and drawn on the picture.
- **Why:** The outline listed each title twice and every layer's size, showed no picture, and barely said where the
  playhead was.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/outline.tsx`, `docs/design.md`.

## 2026-11-14 — Words sent to Claude Code while it works go into its turn

- **What:** On a project that talks to the person's own Claude Code, Enter during a turn sends the words into that
  turn at once, shown where they were sent, instead of keeping them for the turn's end; Ctrl+Enter still stops the turn
  and sends. A message with marks or references, and every message to Codex or the built-in agent, still waits. The
  Studio starts Claude Code with `--replay-user-messages`, to tell a message taken into the turn from one Claude Code
  runs after it.
- **Why:** Claude Code takes a message mid-turn, so a correction reaches it before it goes further the wrong way.
- **Breaking:** None.
- **Upgrade:** Nothing; a running Claude Code session gets the new flag when it is next started.
- **Refs:** `apps/desktop/src/main/agent/claude.ts`, `docs/tech/architecture.md`, ADR 0008.

## 2026-11-14 — A film is set in its motions' own faces

- **What:** The faces a motion carries (`react/fonts/fonts.json` and its WOFF2 files) are loaded in the preview before
  the film draws, and a still or an export waits for them, so type set with a motion's `var(--font-<name>)` is in that
  face rather than the system's. Each build writes them as `.motion-studio/build/fonts.css`; an entry that is not a
  WOFF2 beside its list is left out and logged. The agent is told the faces are there.
- **Why:** Every film made in a motion with its own type fell back to the system's faces.
- **Breaking:** None.
- **Upgrade:** Nothing; the next build of a project writes its faces.
- **Refs:** `apps/desktop/src/main/motions.ts`, `apps/desktop/src/preview/core.tsx`, `docs/tech/architecture.md`.

## 2026-11-13 — Each scene on the timeline shows its frames, and the stage goes full screen

- **What:** A scene's block on the timeline is its title over a strip of its frames. They are photographed once a
  build has stood for a moment and kept in the project's `.motion-studio/thumbs/`, one file named by the build's hash,
  replaced when the film changes. The stage's controls end with full screen, which Esc leaves.
- **Why:** A film's shape reads at a glance from its pictures, not from scene names; and a film is judged at its size.
- **Breaking:** None.
- **Upgrade:** Nothing. A project gains `.motion-studio/thumbs/`, which git already leaves out with the rest of
  `.motion-studio/`.
- **Refs:** `apps/desktop/src/main/film/capture.ts`, `apps/desktop/src/renderer/src/timeline.tsx`, `docs/tech/architecture.md`.

## 2026-11-13 — The timeline shows what is selected and what changed

- **What:** A selected scene has a heavier cobalt ring, and the scene of a selected layer a thin one; a selected layer
  span is solid cobalt on a cobalt tint, and a span the last turn changed is tinted green as well as ringed. The empty
  Marks lane says that dragging along it marks a stretch.
- **Why:** Selection and change were faint on the timeline, and marking a stretch was found only by trying.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/timeline.tsx`, `docs/design.md`.

## 2026-11-13 — A turn says how long it took, and the agent's steps step back

- **What:** The card where a turn ends opens with how long it took (`Worked for 1m 12s`). The line for a run of the
  agent's tool calls is a size smaller than its words.
- **Why:** The agent's answer is what a person reads; its steps are there to open when wanted.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `apps/desktop/src/renderer/src/activity.ts`.

## 2026-11-13 — What is typed while a project opens is kept

- **What:** The assistant is no longer drawn again once the project's agent is found, a few seconds after the project
  opens; only a switch of agent starts it afresh.
- **Why:** Words typed into the composer in those first seconds, and stills opened, were dropped.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/project-view.tsx`.

## 2026-11-13 — The stills an agent looked at take one row

- **What:** The stills under a run of the agent's tools are one row of four small thumbnails; past four, the row shows
  three and a count of the rest, which opens them all.
- **Why:** A turn that checked many frames filled the assistant with pictures and pushed its answer out of view.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `apps/desktop/src/renderer/src/assistant.tsx`, `docs/design.md`.

## 2026-11-13 — The workspace gives the film and the timeline the room

- **What:** The stage is no taller than its film where there is room, and its foot carries play, the time, loop and the
  pointing tools as labelled buttons (Pick, Region, Guides); the timeline takes the height the stage leaves, with its
  own head (zoom, fit, follow, fold). The project tools are four labelled tabs (Outline, Inspector, Assets, Motions);
  History opens from the assistant's head and Checks from the status in the top bar, which counts the last check's
  issues. Each panel hides from its own head and comes back from the top bar; the top bar's focus button is gone (F
  stays). The right panel is at least 280 px wide.
- **Why:** The picture sat in a tall dark box with its controls in another panel, and the side panel's rail and
  headings pushed its content down; the space now goes to the film and the timeline.
- **Breaking:** None.
- **Upgrade:** Nothing. A stored right-panel width under 280 px opens at 280 px.
- **Refs:** `docs/design.md`, `apps/desktop/src/renderer/src/project-view.tsx`, `apps/desktop/src/renderer/src/preview.tsx`.

## 2026-11-13 — A project can talk to the person's own Claude Code

- **What:** The agent picker and Models also offer the person's own Claude Code, when it is installed where
  Anthropic's installer puts it (`~/.local/bin`), new enough and signed in. The Studio drives it through `claude -p`
  with stream-json, with the film's skill appended to its system prompt, the Studio's tools as its only MCP server,
  none of the person's settings, hooks or other servers, and only Read, Glob, Grep, Edit and Write of its own tools;
  its turns are checkpointed from the files that changed as Codex's are. It signs in only with `claude auth login`.
- **Why:** So a person who already uses Claude Code makes films with it, on their own sign-in (ADR 0008).
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0008-the-persons-own-coding-agent.md`, `apps/desktop/src/main/agent/claude.ts`.

## 2026-11-13 — A project can talk to the person's own Codex

- **What:** The composer's agent picker offers the person's own Codex, when it is installed (where OpenAI's installer
  puts it), new enough and signed in. The Studio drives it through `codex app-server` with the film's skill as its
  instructions and the Studio's tools (check, still, the motions, a question card) as its only MCP server, the
  person's other Codex servers, apps and plugins switched off for the session; its words, commands, file changes and
  stills show in the panel, its turns are checkpointed from the files that changed, and Stop interrupts it. The
  project's choice, Codex's thread and the panel's conversation are kept in `.motion-studio/agent.json`. What Codex
  asks to do outside its sandbox (a command, files elsewhere, the network) is a card the person answers: allow once,
  for the session, or deny. A motion from motionhub that it changes is put back after the turn. Models lists Codex
  under Your coding agents with where it stands, links to OpenAI's page to install or update it, and signs in to it
  through Codex itself.
- **Why:** So a person who already uses Codex makes films with it, on their own plan and sign-in (ADR 0008).
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0008-the-persons-own-coding-agent.md`, `docs/tech/architecture.md` ("External agents"),
  `apps/desktop/src/main/agent/codex.ts`.

## 2026-11-13 — A timeline to move about in, keys for the workspace, and aids for looking

- **What:** The timeline zooms about the pointer (Ctrl and the wheel, + and −, Shift+Z fits), follows the playhead
  while the film plays, brings back a playhead out of view, names the moment and scene under the pointer, and shows the
  last check's issues on its ruler, each one click from the assistant. New keys: K plays, ↑ ↓ go between scenes, Home
  and End to the ends, `[` `]` `\` show or hide the panels, G the safe-area guides; Esc does one thing at a time; the
  shortcuts dialog groups them. The outline follows the scene that plays, and a scene's layer can play alone.
- **Why:** So a longer film can be read and moved about in, and looked at closely, without the mouse.
- **Breaking:** Esc no longer puts the tool down and clears the selection at once: it does the first, then the second.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`, `docs/tech/creator-workflow.md`, `apps/desktop/src/renderer/src/timeline.tsx`.

## 2026-11-13 — The agent's work reads as it happens, and a turn can be taken back

- **What:** Each run of the agent's tool calls reads as one line of plain words with its stills beside it, and the
  progress card warns when the same tool keeps failing. A turn's end says what it changed in the film and lights those
  scenes, layers and lines in the outline and the timeline; the last turn can be undone, files and conversation, with
  its message back in the composer. The agent can ask a question with answers to click (`ask_person`). While it works,
  a message waits for the turn or, with Ctrl+Enter, stops it; the stage says it is working, and Export waits. An error
  on the stage can go to the agent as an issue, and a turn that ends while the window is behind others notifies.
- **Why:** So the person can follow, steer and take back the agent's work without reading every tool call.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/creator-workflow.md`, `docs/tech/architecture.md` ("The agent"), `apps/desktop/src/renderer/src/activity.ts`.

## 2026-11-13 — The app has motionhub's icon and mark, and no menu bar in its window

- **What:** The window, the taskbar and the installers show motionhub's app icon instead of Electron's
  (`apps/desktop/resources/icon.png` and, for Windows, `icon.ico`, set in `electron-builder.yml` and on the window).
  The mark in the app and on the introduction page, and the page's favicon, are the brand's current ones, the mark
  in its own colour (`--mark`).
  The window has no File, Edit, View, Window menu bar on Windows and Linux; a Mac's menu bar keeps only the app's
  menu, Edit and Window.
- **Why:** The Studio was not recognisable in the taskbar, the dock or a window's title bar, and the default menu
  offered nothing the Studio's own controls do not, but reload and developer tools.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md` ("Identity").

## 2026-11-13 — Marks say what should change, and point at time and source

- **What:** Picking an element or dragging a region on the picture opens a box beside it that asks what should change
  there, and a pick can step out to the element around it and back in. Dragging along the timeline's Marks lane marks
  a stretch of the film. Marks wait above the composer with their notes, lit on the picture and the timeline while in
  hand; a sent message shows each with the frame the model saw. What was last selected in the outline or timeline goes
  with the next message unless put aside, and every marked or referenced scene, layer and line tells the agent where
  film.tsx writes it.
- **Why:** Several precise changes in one message, each said where it applies, are what pointing at the film is for.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/creator-workflow.md`, `docs/tech/architecture.md` ("The agent"), `apps/desktop/src/main/agent/marks.ts`.

## 2026-11-11 — An introduction page at studio.motionhub.dev

- **What:** `site/` is the Studio's introduction: what it is, the path from a folder to an MP4, what makes it different,
  the film's format and how to get it, with screenshots of the app. A static-assets Worker serves it at
  `studio.motionhub.dev` (`site/wrangler.jsonc`), deployed by `.github/workflows/site.yml` on a push to main that
  changes it. It was first published on GitHub Pages, whose `motionhub-dev.github.io` address Chrome flags as a lookalike
  of `motionhub.dev`; that workflow is gone.
- **Why:** So the Studio has a page to point people at, under motionhub's own domain.
- **Breaking:** None.
- **Upgrade:** Add the `CLOUDFLARE_DEPLOY_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets (the account that holds
  `motionhub.dev`), then run the Site workflow; turn GitHub Pages off in Settings → Pages.
- **Refs:** `site/index.html`, `site/wrangler.jsonc`, `docs/tech/architecture.md`.

## 2026-11-11 — An exported Remotion project takes @motionhub/remotion 0.4.0

- **What:** A film exported as a Remotion project pins `@motionhub/remotion` 0.4.0 instead of 0.3.0. Its film's scenes
  play as before, and a component of a motion at `motion/0.6` can be given a composition whose props Remotion Studio
  edits (`paramsSchema`, `paramDefaults`).
- **Why:** 0.4.0 is the binding that reads a component's parameters (motionhub `motion/0.6`).
- **Breaking:** None.
- **Upgrade:** Nothing; a project exported before keeps 0.3.0 until its `package.json` is changed.
- **Refs:** `apps/desktop/src/main/film/remotion-export.ts`.

## 2026-11-10 — Model selection moves into the composer

- **What:** The active model and Models entry point now sit in the assistant composer, below the message and beside Send.
  Long model names truncate with their full model/provider name on hover; the top bar keeps project-level controls.
- **Why:** Model choice belongs to the conversation it controls.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`.

## 2026-11-10 — A more recoverable creator workspace

- **What:** Local source checkpoints and conflict-aware restore; a scene/layer/script outline connected to the preview,
  scoped scene playback, structural message references, a zoomable read-only layer timeline and focus mode. Added
  activity feedback, sampled checks and export preflight, bundled films, a prompt brief, local image/font import and
  cached Motion reels. Compile errors keep the last compiled preview with a visible notice. New dialogs contain focus.
- **Why:** Creators need to understand a film, point at precise changes and safely explore alternatives.
- **Breaking:** The internal preload API now carries references and build ids when sending a message. Numbered preview
  bundles and local checkpoint state are maintained by the app; the film format is unchanged.
- **Upgrade:** Nothing. Checkpoints start with future agent source writes; existing work is not reconstructed.
- **Refs:** `docs/tech/creator-workflow.md`, `docs/adr/0007-local-checkpoints-track-agent-source-writes.md`, `docs/design.md`.

## 2026-11-10 — Export a film as a Remotion project

- **What:** The menu beside Export writes the film as a Remotion project into an empty folder: the project's files as
  they are, and a Remotion entry whose one composition draws each scene in a `Series.Sequence` of its own, named by its
  id, so the scenes are clips on Remotion Studio's timeline. Their lengths, and the composition's, come from `film.tsx`
  (`@motionhub/remotion` 0.3.0's `sceneFrames` and `filmMetadata`, `@motionhub/runtime` 0.6.0's `<FilmScene>`); a
  scene added, taken out or moved in `film.tsx` afterwards is named in Remotion's error until `src/Root.tsx` places it.
- **Why:** So a film can go on, or be rendered, in Remotion without being rewritten.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/architecture.md` ("Export"), `apps/desktop/src/main/film/remotion-export.ts`.

## 2026-11-10 — A film is scenes of layers and lines

- **What:** A film draws a `<Film>` of `<Scene id duration>`s, each holding `<Layer id x y w h z>`s (boxes of the frame)
  and `<Line id>`s (what it says), from `@motionhub/runtime` 0.5.0; the scenes' durations are its length, so `film`
  keeps only its size and rate. A new film starts as two scenes. The timeline shows the scenes, a pick names the scene
  and layer it is in (in the Inspector and to the agent), and `check` draws each scene and outlines them. There is no
  declared animation: a layer's content moves itself. Every film draws a `<Film>`: one drawn as one component, or one
  that gives `film.seconds`, is refused with a message saying how to write it. `film.width`, `height` and `fps` are
  checked.
- **Why:** The Studio and the agent knew nothing of what a film was made of (ADR 0006).
- **Breaking:** A film written before this, one component with `film.seconds`, no longer plays; wrap it in
  `<Film><Scene id="main" duration={…}>…</Scene></Film>` and take `seconds` out of `film`, or ask the agent to.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0006-a-film-is-scenes-of-layers-and-lines.md`, `docs/tech/architecture.md` ("The film").

## 2026-11-10 — The Studio keeps one engine, its own

- **What:** Remotion and HyperFrames projects are no longer made or opened, and the engine contract is gone: a film is
  `film.tsx` drawn by `@motionhub/runtime`, bundled, played and exported by the Studio (`src/main/film/`). The launcher
  has Open folder and New film, with no engine to choose; the top bar and recent projects show no engine; the timeline
  shows the ruler, the marks and the playhead (the clips lanes were HyperFrames'). `Project.engine` is `Project.film`,
  `createProject()` takes nothing, `onCreateProgress` and `FilmInfo.clips` are gone, and the preview page's policy no
  longer allows inline scripts.
- **Why:** The benefits of three engines were a developer's (bringing an existing project), and their cost was every
  picture feature built three times, the skill tuned three ways and two upstreams to follow (ADR 0005).
- **Breaking:** A Remotion or HyperFrames project made with an earlier build is opened as a folder with no film, and is
  offered a `film.tsx`; its own files are untouched. Open it with Remotion's or HyperFrames' own tools.
- **Upgrade:** Nothing.
- **Refs:** `docs/adr/0005-the-studio-has-one-engine-its-own.md`, `docs/prd/positioning.md`, `docs/tech/architecture.md`.

## 2026-11-10 — An inspector, keyboard shortcuts, tooltips, and a Mac window without a title bar

- **What:** The right panel has Motions and Inspector tabs; an element picked on the picture opens in the inspector
  with its path, moment, position and size in the film's pixels, words, look and attributes. A pick now reports the
  element's computed font, size, weight, colour, and background, opacity and transform where set
  (`PickedElement.styles`), and the agent reads them with the mark. ? (or the keyboard button) lists the shortcuts.
  Controls show their tips, with their keys, in one layer no panel clips. On macOS the window has no title bar: its
  buttons sit over the top bar, which moves the window.
- **Why:** P3 of the visual direction.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`, `apps/desktop/src/renderer/src/{inspector,tooltip}.tsx`, `apps/desktop/src/preview/pick.ts`.

## 2026-11-10 — The assistant reads as Markdown, motions open as pages, Models tests a connection

- **What:** The assistant draws the agent's replies as Markdown, and a still clicked seeks the film to its moment and
  opens large; the composer grows with its text. The Motions panel shows posters, and a motion opened is its page: its
  colours, its components with their previews, its MOTION.md (`motionDetail`). Models is two panes, providers and the
  selected one's form, starting a new one from a service card, with **Test connection** (`testProvider`), which makes one
  call as the form stands and says whether the model answered and called a tool.
- **Why:** P2 of the visual direction.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`, `apps/desktop/src/renderer/src/`, `apps/desktop/src/main/agent/test-connection.ts`.

## 2026-11-10 — The Studio wears motionhub's paper and ink

- **What:** A visual layer from one set of tokens, light and dark (`docs/design.md`): motionhub's colours, Inter and
  JetBrains Mono shipped with the app, Lucide icons. The launcher has a card per engine and recent projects with their
  engine and path. The workspace has a top bar (the project, its engine, whether it builds, the model, Export with its
  progress), panels whose sizes are dragged and remembered, the film on ink with the marking tools over it, a transport
  with frame steps, a mm:ss.cc clock and looping, and the timeline along the bottom with a ruler, the clips, the marks and
  the playhead. Keys: Space, ← →, C, Esc. An export ends in a toast with Show in folder (`showExported`).
- **Why:** P1 of the visual direction: the Studio looked like a prototype.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/design.md`, `apps/desktop/src/renderer/src/`.

## 2026-11-10 — A HyperFrames film has a read-only timeline

- **What:** Under the preview of a HyperFrames film, its clips as its runtime lists them, a lane per track, with the
  playhead; clicking a clip seeks to its start. The bridge reports the clips and the frame rate with the film
  (`FilmInfo.clips`). Native and Remotion films show no timeline.
- **Why:** Step 6's timeline, where an engine already knows its clips.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/architecture.md` ("The UI").

## 2026-11-10 — Point at the picture for the agent

- **What:** Two tools on the preview, Pick and Region, mark an element or a region of the picture at the moment shown,
  up to five for the next message. The marks are flagged on the scrubber and listed above the message box. The agent
  receives each described (its moment, its box, the element's path, words and `data-*` attributes) and, where the model
  reads images, the frame at that moment with the mark outlined in red. One script on every preview page
  (`studio/pick.js`) answers for all three engines. `sendMessage` takes the marks.
- **Why:** Step 6 of the order of work: a person who cannot say which thing is wrong points at it.
- **Breaking:** None.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/architecture.md` ("The agent", "The engine contract").

## 2026-11-10 — A film can be a HyperFrames project

- **What:** The home screen makes a HyperFrames project too: scaffolded with GSAP loaded from `node_modules`, installed
  with npm, previewed as its own `index.html` under HyperFrames' runtime with the Studio's bridge, written by the agent
  with a HyperFrames skill, and exported with the project's own `hyperframes render` and the Studio's ffmpeg. Taking a
  motion runs `motionhub-hyperframes`, which writes `assets/motion/`. The preview scheme now serves the project's own
  files (`/project/`) and the Studio's scripts (`/studio/`), allows inline scripts and fetches within itself, and is
  CORS-enabled, so a motion's fonts load in every engine. HyperFrames' usage telemetry is off for the commands the
  Studio runs.
- **Why:** Step 5 of the order of work: every engine in ADR 0001.
- **Breaking:** None.
- **Upgrade:** Nothing. A HyperFrames project needs Node.js and npm.
- **Refs:** `docs/tech/architecture.md` ("The engine contract"), ADR 0001, ADR 0004.

## 2026-11-10 — A film can be a Remotion project

- **What:** The home screen makes a native film or a Remotion project. A Remotion project is scaffolded (its
  compositions listed in `src/compositions.ts`, which `src/Root.tsx` registers) and installed with the person's npm; it
  previews in `@remotion/player` on the Studio's preview page, the agent writes it with a Remotion skill, and it exports
  with the project's own `remotion render`. Motions reach it through `@motionhub/remotion`. A folder holding a Remotion
  project opens as one. The engine contract is now code (`engines/engine.ts`).
- **Why:** Step 4 of the order of work: the person keeps the engine they know.
- **Breaking:** None.
- **Upgrade:** Nothing. A Remotion project needs Node.js and npm on the person's machine, and its first export downloads
  Remotion's headless Chrome.
- **Refs:** `docs/tech/architecture.md` ("The engine contract"), ADR 0001, ADR 0004.

## 2026-11-10 — The agent runs on any OpenAI Chat Completions server too

- **What:** A provider now names its protocol: Anthropic Messages or OpenAI Chat Completions. The Chat Completions
  translation keeps the agent's conversation in the Messages shape, so a project's conversation can move between
  providers. Presets for OpenRouter, OpenAI, DeepSeek, Gemini, Ollama and LM Studio join Anthropic and MiniMax; a provider
  says whether its model reads images, and a server on this computer needs no key.
- **Why:** Step 3 of the order of work: any model the person chooses.
- **Breaking:** A provider saved before this has no protocol and is treated as Messages; re-save it to set one.
- **Upgrade:** Nothing.
- **Refs:** `docs/tech/architecture.md` ("Providers"), ADR 0003.

## 2026-11-10 — Make a native film with an agent, a motion from motionhub, and export it

- **What:** A new project is a native film: `film.tsx`, a React component drawn by `useTime()` from `@motionhub/runtime`,
  bundled with esbuild on every change, played in a sandboxed frame on the `oms-preview:` scheme and exported to an H.264
  MP4 by photographing each frame offscreen and piping it to ffmpeg. The motion panel searches motionhub.dev and takes a
  motion into `motions/@<scope>/<slug>/` with `motions.lock.json`, as `@motionhub/cli` does. The assistant runs the
  Studio's own agent on a provider the person sets up (any server speaking the Anthropic Messages protocol; presets for
  Anthropic and MiniMax): it writes and edits the film, checks it, looks at stills and takes motions. Providers are kept
  in the app's `settings.json`, keys sealed with `safeStorage` in `keys.json`; a project's conversation in
  `.motion-studio/session.json`.
- **Why:** Step 2 of the order of work: the whole product on one engine.
- **Breaking:** None.
- **Upgrade:** Nothing. The app now ships esbuild and ffmpeg (`ffmpeg-static`, a GPL build: see the architecture's open
  questions).
- **Refs:** `docs/tech/architecture.md`, ADR 0004.

## 2026-11-10 — The desktop app opens and creates projects

- **What:** The Electron app (`apps/desktop`) opens a folder as a project, makes an empty folder a new project (its
  `.motion-studio/` state directory, added to `.gitignore`), and lists the ten most recent projects (kept in the app's
  `userData` as `recent-projects.json`). CI builds installers for macOS (DMG, zip), Windows (NSIS) and Linux (AppImage,
  tarball) on every push to `main`, tag and pull request.
- **Why:** Step 1 of the order of work: packaging and signing settled before the product is built on them.
- **Breaking:** None.
- **Upgrade:** Nothing. Signed builds need the secrets listed in `CLAUDE.md` ("Commands").
- **Refs:** `docs/tech/architecture.md` ("Order of work"), ADR 0002.

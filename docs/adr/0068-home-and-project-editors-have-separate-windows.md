# 68. Home and project editors have separate windows

> **Status:** Accepted · **Date:** 2026-12-20

Where a project opens, which work survives closing its window, and when the Studio can release the editor.

## Decision

This supersedes [ADR 0014](0014-project-sessions-outlive-editor-windows.md). Keep its separation between work and
windows, but remove movable editors and the requirement to retain every editor for the lifetime of the app.

- **One Home.** The library, playbooks, help and app settings live in Home. Going there from an editor raises Home
  without replacing the editor. Closing Home hides it; launching the app again without a file or choosing Home in
  the tray brings it back.
- **One editor per project.** Opening a project by any route creates, restores or focuses its own window. Identify
  the project by its resolved folder, not the title. Multiple requests for the same folder must not create competing
  writers or replay a brief. Importing a film archive creates a new project, not a second editor for the source.
- **Work belongs to the project.** Closing an editor stops playback, not a running turn, voice job or export. A
  question or approval stays pending; neither closing nor reopening answers it. Keep the workspace and pending
  requests while needed. Check for unsaved work before releasing an idle editor.
- **Status does not require a window.** Home lists open editors, work in progress, requests for input and unseen
  background completions or failures. A result can remain visible until the project is opened again without keeping
  the whole editor alive. These reminders belong to the current app run, not to the film format.
- **Quit is distinct from Close.** Ask before stopping active work to quit. Settle writes before exit. Updating must
  not silently interrupt work or discard a draft. There is no background service or automatic resumption after exit.

## Why and cost

Moving the same editor between Home and another window made a click on a project change the meaning of the main
window. A stable Home lets the person keep a search or playbook open while several films run, and always gives a
background task a way back, even when the system suppresses notifications.

Every visible project needs a native window. The main process must distinguish a closed window from an ended
session, route an action to the right project even while it has no visible window, and keep shared settings in sync.
Keeping every past editor would simplify reopening but leave a growing number of renderers and agents in memory.

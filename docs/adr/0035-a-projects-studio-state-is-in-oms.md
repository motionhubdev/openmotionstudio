# 35. A project's Studio state is in .oms/

> **Status:** Accepted · **Date:** 2026-12-05

Where the Studio keeps its own state inside a project folder, and what happens to a project from a release that kept it
elsewhere.

## Context

Releases up to 0.3 keep the Studio's state for a project (the film's build, the conversation, History, usage, covers,
references) in `.motion-studio/` inside the folder, ignored by git. Everything else the person meets is named `oms`:
the `oms` command, the `.oms` film file, the `oms-preview:` scheme. People already have projects holding
`.motion-studio/`, and the `oms` command and Home act on projects the Studio has not opened since.

## Decision

- **The state folder is `.oms/`** (`STATE_DIR` in `main/project.ts`), and a new project's `.gitignore` leaves it out.
- **A project from 0.3 or before is moved when the Studio opens it**: before the film is watched, `.motion-studio/` is
  renamed to `.oms/` in one rename and `.oms/` is added to the project's `.gitignore`. The old `.gitignore` line stays.
  A rename that fails stops the opening with its reason; nothing is copied or deleted.
- **A project that already has `.oms/` keeps both folders as they are**: the Studio uses `.oms/` and never merges or
  removes the old one. A symbolic link named `.motion-studio` is not followed.
- **Until a project is moved, both names are the Studio's state**: a `.oms` file, a copy, a Remotion export, a web
  player, History's notes, the agent's writes, the film's imports and the preview's files leave out `.motion-studio/`
  as they leave out `.oms/` (`STATE_DIRS`), and Home reads a cover from either.

## Reason

- One name for everything of the Studio's makes a folder's contents readable at a glance.
- A rename on open moves the state in one step on the same disk, without reading or rewriting a file, and keeps the
  folder the truth: the person's history and conversations come along whole.
- Leaving out both names until the move means a project not opened since 0.3 never puts its conversations or history
  into a `.oms` file, an export or the agent's reach.

## Cost

- The folder `.oms/` and the file `<name>.oms` share a name, so what tells a film file by its name asks first whether
  the path is a folder (Import project opens a picked folder as a project, never as a film file).
- `.motion-studio` stays in the exclusion lists for as long as people may hold projects from 0.3 or before.
- A release up to 0.3 opening a moved project sees no state and starts a new one in `.motion-studio/`; the next open in
  a later release keeps both, using `.oms/`.

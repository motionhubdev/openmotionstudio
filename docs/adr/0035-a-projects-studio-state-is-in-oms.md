# 35. A project's Studio state is in .oms/

> **Status:** Accepted · **Date:** 2026-12-07

Where the Studio keeps its own state inside a project folder, and what becomes of the folder earlier releases kept it in.

## Context

Releases up to 0.3 keep the Studio's state for a project (the film's build, the conversation, History, usage, covers,
references) in `.motion-studio/` inside the folder, ignored by git. Everything else the person meets is named `oms`:
the `oms` command, the `.oms` film file, the `oms-preview:` scheme. The Studio is early, and a format it keeps may
change without carrying what an earlier release wrote.

## Decision

- **The state folder is `.oms/`** (`STATE_DIR` in `main/project.ts`), and a new project's `.gitignore` leaves it out.
- **`.motion-studio/` is not read, moved or deleted.** A project from 0.3 or before opens with a new conversation,
  History, usage log and cover; the old folder stays where it is, and a person who wants it back renames it to `.oms/`
  before opening the project.
- **`.oms/` is never a project or a film file.** Import project takes a picked folder as a folder before it looks at
  its name, and refuses a folder named `.oms`.

## Reason

- One name for everything of the Studio's makes a folder's contents readable at a glance.
- Moving or reading the old folder would keep a second name in every list that leaves the state out, for as long as
  anyone holds an old project. Leaving it in place loses nothing of the person's: their own files never lived there.

## Cost

- People's projects from 0.3 or before start their conversation and History afresh unless they rename the folder.
- The folder `.oms/` and the file `<name>.oms` share a name, so whatever tells a film file by its name asks first
  whether the path is a folder.
- A release up to 0.3, and `@motionhub/oms` up to 0.3.2, know only `.motion-studio/`: in a project this release has
  opened, they treat `.oms/` as the person's files (their History notes it, their agent may write it). Their `.oms`
  packing already leaves out every folder whose name starts with a dot, so it never carries the state.

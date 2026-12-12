# 53. Every film reads its playbook where it lives

> **Status:** Superseded by [0054](0054-a-playbook-changes-at-the-moment-a-version-a-day.md) for carrying a film back · **Date:** 2026-12-12

Where a film made from a playbook reads it, what its agent is given of it and when, and what goes back from a film. It
supersedes the copy of the playbook in every project and the carrying back of its chapters and lessons in
[0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md) and
[0050](0050-a-template-keeps-one-handbook-in-chapters.md); how a change to a playbook is written and kept is
[the playbooks plan](../tech/playbooks.md)'s slice 3.

## Decision

- **A project made from a playbook keeps no copy of its `PLAYBOOK.md`.** The playbook is read from its folder in My
  playbooks, which the project's `.oms/playbook.json` names. A new film copies only `files/`; saving a film as a
  playbook writes the scaffold into the playbook, not the project. A `PLAYBOOK.md` an agent writes into a project is
  one of the project's files, and goes nowhere.
- **An agent is given the playbook once a session, and what changed since with each message.** The session's
  instructions hold the playbook's chapters but Lessons (`playbookSection`), its needs met or missing, the films made
  from it (each with the first lines of its `film.md`, as data) and what the project has, as they were when the session
  started, so Claude Code, which restarts when its instructions change, never restarts for an edit. The person's next
  message after a change carries the chapters that changed, whole, in `<playbook-changes>`, and says whether its files
  did.
- **Lessons are the person's notes and go to no agent.** A rule from one reaches the agent once the person promotes it
  into a chapter.
- **An agent reads the playbook and its earlier films only through `read_playbook`**, read-only: `PLAYBOOK.md` without
  its lessons and `files/…`, or earlier film `n`'s files, by a relative path in no dot-folder and through no link, at
  most 256 KB of text. Neither folder is a path the agent is given.
- **`start_from_film` writes an earlier film's files over the project,** through History, each one recorded: never its
  motions (taken from the hub), its `film.md`, what the playbook leaves to each film or its footage over 20 MB. It
  deletes nothing, and writes nothing when a project file it would change is over History's 2 MB.
- **Carrying a film back carries files and the cover only.** The playbook's chapters change on its page.

## Reason

A copy in every project meant every film read the playbook as it was when the film started, and carrying it back
merged one film's copy into a playbook others had changed meanwhile: a chapter the person wrote on the page after the
film began was written over, and a rule another film added never reached a film already open. One place to read, and a
change told the moment it is made, makes the playbook the same for every film. Giving it once a session keeps an
agent's instructions stable, which a restarted Claude Code session or a prompt cache would otherwise pay for every turn.
Lessons are unchecked notes; a rule promoted from one says the same thing once the person has agreed to it.

## Cost

- Until slice 3, no agent writes the playbook: it suggests the words and the person writes them on its page.
- A project made by an earlier build keeps its `PLAYBOOK.md`, unread, and its lessons are not carried back from it: the
  person copies one into the playbook's page to keep it.
- An agent's snapshot is as old as its session: a change it has not been told of is in the next message, not the
  current turn.

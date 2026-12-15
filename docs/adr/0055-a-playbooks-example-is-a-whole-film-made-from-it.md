# 55. A playbook's example is a whole film made from it

> **Status:** Accepted · **Date:** 2026-12-12

What a playbook in My playbooks plays as its example, and what sharing one carries. It supersedes the example of
[0049](0049-a-templates-example-is-its-own-film.md); 0049's covers and its builds outside the playbook stand.

## Decision

- **A playbook with films plays a whole film made from it.** Its page plays the film the person set as its example
  (**Set as the example** on its Films tab, kept as `example` in its `playbook.json`, a path on this computer), while
  that film is still in the library and has every media file its code names; else the newest such film. A playbook
  with none, a built-in one and one just downloaded play their own `files/`, without the media they leave to each film,
  as 0049 said.
- **Choosing the example is no change to the playbook.** It is written under the playbook's lock but starts no version
  ([0054](0054-a-playbook-changes-at-the-moment-a-version-a-day.md)), and `example` never travels.
- **A shared playbook plays whole for whoever gets it.** Sharing refuses a playbook whose `files/` name media they do
  not keep, outside the folders it leaves to each film, unless the person fills them into the pack from the film its
  example plays; the playbook's own folder is never changed by sharing. Its House rules and lessons, the person's, go
  only when they tick them; its versions never go.

## Why

A playbook saved from a film keeps that film's code but not its footage, so its own files rarely play whole; the person
knows which of their films shows the playbook best. Whoever a playbook is shared with has none of the person's films,
so the pack has to play by itself, and the rules and lessons the person gathered are theirs to give, not a default.

## What it costs

- An example is a film on this computer: the same playbook plays differently on another, and a film moved or deleted
  falls back to the newest whole one without a word.
- Filling the pack carries one film's footage, which may be large (the pack is still refused over 24 MiB).
- The check is that every named media file is there, not that the pack builds: a playbook whose code is broken still
  shares, as it plays broken here.

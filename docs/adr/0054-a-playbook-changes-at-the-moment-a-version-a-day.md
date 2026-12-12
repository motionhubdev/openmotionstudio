# 54. A playbook changes at the moment, a version a day

> **Status:** Accepted · **Date:** 2026-12-12

How a playbook in My playbooks is written once it exists, by whom, and what of its past it keeps. It supersedes the
carrying back of files from a film in [0053](0053-every-film-reads-its-playbook-where-it-lives.md) and
`PLAYBOOK.previous.md` as the one earlier text a playbook kept.

## Decision

- **A playbook has one writer at a time.** Every change, from a film's agent, the playbook's page, a maker's update or
  `oms`, goes through `changePlaybook` in `playbooks.ts`, which holds `.<playbook>.lock` beside its folder: made
  exclusively, with the writer's process id and host. Another writer waits up to 3 seconds and is then refused with what to do; a lock whose
  holder is a process on this computer that has ended is taken over. Each file is written whole, through a partial
  file renamed into place.
- **A correction for every film becomes a rule when it is made.** A film's agent judges each correction, and for a
  standing one calls `add_rule`: the person answers a card, **Every film** or **This film only**. Every film writes
  the rule into House rules at once, and the answered card keeps an **Undo** that removes that line while it is still
  there; This film only writes nothing. Any other chapter changes by `propose_change`, the chapter's whole new text
  shown as lines removed and added, written on the person's yes and only if the chapter is as it was when they were
  asked. What an agent learned that is not a rule yet goes to `add_lesson`, asking nothing: the person's note, read by
  no agent until they promote it.
- **A playbook keeps a version a day.** The first change of a day keeps the playbook's `PLAYBOOK.md` and
  `playbook.json` as they were in `versions/<n>/` and raises `version`; a change that replaces `files/` (a maker's
  update, going back) keeps the old `files/` there too. Twenty versions are kept. Going back to one is a change of
  today like any other. `version` counts the person's versions; `origin.version` is the maker's, which an update
  compares. A maker's update is a version of its own.
- **A film no longer carries files back.** `update_playbook`, `oms playbook update` and the page's **Carry back…** are
  gone; a film becomes a playbook's form by saving it as one ([the playbooks plan](../tech/playbooks.md)'s slice 4).

## Reason

A rule carried back at the end of a film reached no film made meanwhile, and one that never got carried back was lost:
the moment the person corrects the agent is the moment they know whether it is for every film. Asking then, on a card
with an Undo, costs a tap. Writing at once means two windows, or a window and `oms`, can change one playbook together,
which one writer with a lock makes safe. A version a day, not a version a change, keeps the history readable and the
folder small while still letting the person go back.

## Cost

- A playbook written by an earlier build keeps its `PLAYBOOK.previous.md`, unread; its page compares with the last kept
  version instead, and has none until the first change on a new day.
- A lock whose holder is on another computer (a playbook folder shared over a network drive) is never taken over: the
  refusal names the file to delete.
- Files no longer flow from a film to its playbook until slice 4, and going back to a version waits for the page's
  Versions in slice 5.
- `oms` has `oms playbook rule` for `add_rule`; an agent in a terminal changes another chapter only when the person
  asks it to, by editing `PLAYBOOK.md`, which bypasses the lock and the version.

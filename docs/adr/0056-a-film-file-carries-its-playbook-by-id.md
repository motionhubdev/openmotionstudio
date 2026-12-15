# 56. A film file carries its playbook by id

> **Status:** Accepted · **Date:** 2026-12-12

How a film made from a playbook, and the playbook itself, reach another computer. It supersedes
[0019](0019-a-film-travels-as-one-oms-file.md) on the Studio's state (a film file held none of `.oms/`), and
[0052](0052-templates-become-playbooks-each-with-an-id-of-its-own.md) on importing a `.omp` of the person's own (always
a new playbook with a new id).

## Decision

- **A film file names its playbook.** A film made from a playbook packs `.oms/playbook.json` as `{ from, id, name,
  version }`, without the folder that is this computer's. Importing writes back only those fields, checked; one that
  does not read is dropped with anything it carries.
- **It may carry the playbook, only one of the person's own.** A playbook from the Studio or openmotion.studio is
  never carried: another computer takes it from its maker, and a maker's id, being public, must not let a film file
  replace it. For one of the person's own, *Save the film file* in the Studio asks *Include the playbook*, with *Include my House
  rules and lessons* off by default (`oms pack --with-playbook [--rules] [--lessons]`); the playbook goes in as its own
  `.omp`, `packPlaybook`'s bytes, at `.oms/playbook.omp`, its missing media filled from the film. A film file holds no
  other path under `.oms/`, and an earlier Studio refuses one that holds these. A carried file that is not a plain file
  of a playbook file's size is refused, not skipped.
- **A playbook is found by its id.** To link a film, the Studio offers the playbook in My playbooks whose `id` is the one it names,
  whatever its folder: a folder of that name holding another id is not it. Opening or importing a film settles it:
  - none of its id here, and it carries one: the person is asked, as for any playbook file, and on their yes it is
    installed keeping its id; on a no the film waits, and is asked again at its next opening;
  - one here: ask before linking the film and giving its agent the local playbook, earlier films’ summaries and access to their files; a newer one carried (a higher `version`) asks to update it, warning as for an
    install, and an older one never downgrades it;
  - none here and nothing carried: the film keeps its playbook named, without a folder, and opens on its own; it is
    offered a link at the first opening after a playbook of that id arrives.
  The carried `.omp` is deleted once the film is attached or the playbook installed, and kept while the film waits.
- **A `.omp` of the person's own keeps its id.** Their ids are UUIDs; a file with any other id is a copy of a maker's
  playbook and takes a new UUID, so no file claims the Studio's or the catalog's id. Imported where no playbook has its
  id, it keeps it; where one has, the person chooses: update it, only to a newer `version` (the file's playbook becomes its next version, the one it had kept among its versions, its
  House rules and lessons staying where the file has none, its `version` the higher of the two) or keep both (the
  incoming one under a new UUID). `oms playbook import` refuses a known id without `--update` or `--keep-both`.

## Why

A film and its playbook made on one computer could not find each other on another: a film named a folder of this
computer's, and every imported playbook took a new id. The person moving their own work needs both to arrive whole and
joined, with their rules and lessons when they choose; a person receiving someone else's film needs to be asked before a
`PLAYBOOK.md` starts directing their agents.

## What it costs

- A film imported before its playbook can be linked only with consent when it is opened again, not when the playbook arrives; until
  then it is not among that playbook's earlier films.
- `version` counts a person's versions on one computer: two computers changing the same playbook each count on, and
  the higher number wins the comparison whether or not it holds the other's changes. Updating keeps the replaced one
  among the versions, so nothing is lost, but it is not merged.
- A carried playbook installed from someone else's film keeps their id, so a later film of theirs finds it, and a
  second playbook of the same id from elsewhere asks to update it.

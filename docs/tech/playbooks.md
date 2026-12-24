# Playbooks: the technical plan

> **Status:** Plan · **Updated:** 2026-12-24

How the [playbooks plan](../prd/playbooks.md) is built on today's playbook files ([playbook files](playbook-files.md), slice 1's rename of templates): what changes on
disk, in the main process, for the agent, in the windows, in `oms` and on openmotion.studio, in what order, and what
each step pins with tests. When it lands this document replaces `playbook-files.md`.

## Shape

One idea carries the plan: **a playbook is one folder that every film reads as it is now and writes as things are
agreed.** A project held a copy of the handbook and carried it back at the end; slice 2 removed that copy, the
two-way merge (`carriedBack`) and the turn-end offer ([ADR 0053](../adr/0053-every-film-reads-its-playbook-where-it-lives.md)),
and slice 3 removes what is left of carrying back. Everything else is an extension of code that exists:

| Today | Becomes |
|---|---|
| `main/templates.ts` | `main/playbooks.ts`: the library, a playbook's folder, new film, save, install, pack, versions |
| `main/handbook.ts` | `main/playbook-md.ts`: `PLAYBOOK.md`'s chapters, plus Inputs, rules and lessons as edits |
| `main/template-catalog.ts` | `main/playbook-catalog.ts`, reading `openmotion.studio/playbooks/index.json` |
| `main/film/series.ts` | `main/film/series.ts` keeps the inventory and gains the earlier films |
| `seriesSection` in `film/film.ts` | `playbookSection`: the playbook read from its folder when a session starts, and what changed since, each turn |
| `update_template` (tool) | `add_rule`, `add_lesson`, `propose_change`, `read_playbook`, `start_from_film`, `draft_playbook`, `checklist` |
| `template-page.tsx` | `playbook-page.tsx` |
| the template chip in `project-view.tsx` | the Playbook workspace (`playbook-tab.tsx`) |

No new package or dependency. The IPC surface is renamed (`templates:*` → `playbooks:*`) and gains the methods below;
every one is validated in the main process, and the renderer names a playbook only by an id or a folder the main
process gave it.

## On disk

### A playbook: `~/.oms/playbooks/<folder>/` (`OMS_PLAYBOOKS_DIR`)

```
playbook.json     { id, name, name_zh, summary, summary_zh, version, origin, minStudio, needs, cover, coverChosen,
                    example, updated, history }
PLAYBOOK.md       Brief, Inputs, Structure, Craft, Checklist, House rules, Lessons
PLAYBOOK.maker.md the maker's text of the version a copy of a built-in or catalog playbook has
cover.jpg
files/            film.tsx, parts/, the playbook's own media (logo, type, music bed) and their licences
versions/<n>/     PLAYBOOK.md and playbook.json as they were before version n; files/ where n replaced them
```

- **`id`**: a UUID for a playbook of the person's own, made when it is saved or imported as a new one; a built-in or
  catalog playbook's is its origin's id (lower case, digits and hyphens), one namespace kept by the project as today.
  A folder name is only where it sits on this computer.
- **`version`** counts the person's versions, a day each ([Versions](#versions)); **`origin.version`** is the maker's,
  compared with the catalog's and the built-in one's for an update. Today one number does both.
- **`needs`**: `[{ kind: 'voice' | 'mcp' | 'app', provider?, id?, why }]`; `mcp`'s `id` is the Studio's catalogue id,
  or `{ url }` / `{ package }` for a server of the person's own; never a key or an account.
- **`example`**: the library path of the film shown as the example, this computer's only (never packed).
- `leave` goes: the media are sorted file by file when a film becomes a playbook, so `files/` holds only what every
  film keeps.
- `HANDBOOK.previous.md` goes, replaced by `versions/`.

### A project made from a playbook

- `.oms/playbook.json`: `{ id, name, version, folder? }`, the version it started at; `folder` is this
  computer's and is never packed. It replaces `.oms/template.json`.
- **No `PLAYBOOK.md` in the project.** A project of an earlier release keeps its `HANDBOOK.md`, unread.
- `film.md`, the brief the agent writes before a film (creator-workflow.md), is what the earlier films list shows as
  what each film settled: its first lines.
- `.oms/scratch/`: the agent's working files, writable by every agent ([Fixes](#fixes)).
- `.oms/checklist.json`: the agent's last item-by-item findings for a specific film revision (see
  [Playbook files](playbook-files.md)). An older or missing revision leaves the checklist unchecked.

### Built-in playbooks: `apps/desktop/resources/playbooks/<id>/`

The six templates, each `HANDBOOK.md` renamed `PLAYBOOK.md` and given an `## Inputs` chapter, `template.json` renamed
`playbook.json` with `needs` in the new form (explainer: `{ kind: 'voice', why: … }`). `pnpm playbooks` takes the
covers again, as `pnpm templates` does.

## The main process

### One writer per playbook

Every change goes through `changePlaybook(folder, note, change)` in `playbooks.ts`:

1. takes the folder's lock (`withPlaybookLock`, built in slice 3): `.<folder>.lock` beside it in My playbooks (so an
   update that swaps the folder keeps it), made with `O_EXCL`, holding the writer's pid, host and a token; one process's own writers queue before it. Another writer is waited for up to 3 s,
   then refused with what to do; the lock is taken over only when its holder is on this computer and its process is
   gone (or it never wrote itself in, after 10 s), by one taker at a time holding `.<folder>.lock.break`, so a crashed writer cannot hold it and a slow one is never overrun.
   This serialises the Studio's windows and `oms`. A maker's update builds the new folder beside the playbook and only
   renames it under the lock;
2. reads `PLAYBOOK.md` and `playbook.json` and applies `change` (null: nothing is written);
3. starts today's version if the last change was on an earlier day ([Versions](#versions));
4. writes each file to a temporary file and renames it into place, then adds `note` to today's history line (one line
   a version, its notes joined) and releases the lock.

`playbook-md.ts` provides the changes as pure functions on the text, each tested alone: `ruleBullet`, `addRule`,
`removeRule` (the exact bullet, for Undo), `addLesson` (a line that reads as a heading, a fence or a lesson's state is
quoted, so a lesson cannot become a chapter an agent reads), `chapterTextProblem` (a chapter's text cannot start
another chapter or leave a fence open), `lineChanges` (the card's lines), `decideLesson`, `writeChapter` and
`withInputs`.

### Versions

- `startVersion` (built in slice 3): when `updated` is not today, copies `PLAYBOOK.md` and `playbook.json` into
  `versions/<version>/`, raises `version`, sets `updated`; a maker's update starts one even on the same day. A change
  that replaces `files/` (taking a film's form, a maker's update, going back) copies the old `files/` into the same
  `versions/<n>/` first, once.
- `versions/` keeps 20; the oldest goes when a 21st is made.
- `revertTo(folder, n)` (slice 5, with the page's Versions) is a change like any other: it writes version n's text,
  names, summary, needs and `leave`, and its files where a later version kept them, as today's; for a maker's copy it
  keeps `origin.version` and `PLAYBOOK.maker.md`.
- `compareWith(folder, n)` gives the page's chapters with their text at version n, replacing `handbookPage`'s single
  previous text.

### New film (`newFilm`, was `newFromTemplate`)

- Makes the project in the workspace, copies `files/`, writes `.oms/playbook.json`. A built-in playbook is copied into
  My playbooks first, as today (`materialise`).
- Starting from an earlier film instead is the agent's choice in the conversation (`start_from_film`), so the folder
  always starts from the playbook.
- Writes the opening ([In the editor](#in-the-editor)).

### The film becomes a playbook (`savePlaybook`) (built)

As [playbook files](playbook-files.md) describes: `draft_playbook` puts `draftFor(dir, draft)` on a card, its panel
saves through `savePlaybook(dir, draft, library, stay)`, and `takeForm(dir)` is offered after an export where
`formChanges(dir)` finds the film's files differ from its playbook's. What changed from the plan:

- The draft has no `questions`: the agent asks in the conversation first, as it asks anything.
- `inferNeeds` reads voices and Blender only. A file an MCP server gave is named by the agent, not by the Studio:
  `save_media` keeps no server's name.
- A film already from a playbook moves to the new one unless the person ticks *Keep this film with …* (`stay`).
- **Several films** (Home's library taking more than one film to **Make a playbook**, and `others` marked as its films)
  is left for later: a draft is of the open film.

### Earlier films

`earlierFilms(id)`: the library's projects whose `.oms/playbook.json` names the id, newest first, each
`{ n, name, date, settled }` (`settled` from `film.md`). `readPlaybook(id, { film?, path })` reads one text file,
read-only: of the playbook's folder (`PLAYBOOK.md`, `files/…`) without `film`, of earlier film `n` with it; the path
checked as `projectPath` checks a project's (relative, no `..`, no dot-folder, no link), up to 256 KB, text only; a
media file answers with its kind and size, and no path lists what there is. Neither folder is ever given to the agent as
a path: the playbook lives outside the project, where no agent's own file tools reach.

### Install, pack and the catalog

- `installPlaybook(bytes, from)` matches by `id`: none here installs it; one here returns `{ known, here, incoming }`
  for the person to choose (update it, or keep both, the incoming one taking a new UUID). A catalog or built-in update
  still merges chapter by chapter against `PLAYBOOK.maker.md` (`makerUpdated`, unchanged), as a version of its own.
- `packPlaybook(folder, { rules, lessons })`: `.omp`, a gzipped ustar as today, with `playbook.json` without `example`,
  `history`, `updated` and `coverChosen`, and `PLAYBOOK.md` without `## Lessons` unless `lessons`, without
  House rules content unless `rules`. Local lesson source labels never travel, even with `lessons` enabled.
  It refuses a playbook whose `files/` name media they lack (`missingMedia`, outside
  `leave`); the page first offers to fill them from the example film, into the pack only. Built without the
  `buildFilmOnce` check: a playbook whose code is broken shares as it plays here ([ADR 0055](../adr/0055-a-playbooks-example-is-a-whole-film-made-from-it.md)).
- The catalog moves to `https://openmotion.studio/playbooks/index.json`, `{ playbooks: [...] }`
  with the entry fields of today and `needs` in the new form; read and checked as today.

## The agent

### What a session and each turn are given (`playbookSection`)

`film/film.ts` replaces `seriesSection`. For a project whose `.oms/playbook.json` names a playbook in the library:

- `PLAYBOOK.md` **read from the playbook's folder when the agent's session starts**, shared within 6 KB by
  `playbookMdShare` in chapter order, with headings for chapters that do not fit. Use `read_playbook` for the rest.
- **Each turn, what changed since**: a first link or a different playbook ID sends a fresh `playbookSection` in
  the next message without restarting the conversation. For the same ID, the message carries changed chapters whole
  and notes changes to starting files. The snapshot advances only after a successful turn.
- Lessons are the person's notes, not instructions: a lesson is given to no agent until the person promotes it into a
  chapter, so what one film's agent read on a web page cannot reach every later film unseen.
- What the playbook needs, each `met` or `missing` on this computer.
- The earlier films: the newest ten as `n. name (date): settled`, quoted as data (the agent wrote `film.md`), and
  how to read them.
- The inventory of the project, as today.
- The instructions: open from the last film and settle `## Inputs` in conversation, asking only what the person has
  not said; judge each correction, and for a standing one call `add_rule`; ask (`ask_person`) before a request that
  goes against a rule, *this film only or change the rule*; propose any other chapter's change with `propose_change`;
  record what it found on its own with `add_lesson`; run the checklist with `checklist` before saying the film is done.

A project whose playbook is not in the library (imported, the playbook still to come) is told only its name.

### Tools (`agent/tools.ts`, and `STUDIO_TOOLS` for Claude Code, Codex and ACP agents)

| Tool | Does | Asks the person |
|---|---|---|
| `read_playbook` `{ film?, path? }` | one text file of the playbook or of an earlier film, read-only; without `path`, what there is | no |
| `start_from_film` `{ film }` | writes an earlier film's files over the project's (its own `.oms/` aside), each write recorded in History; it never deletes a file, and refuses one the project has that is too large for History to keep | no: the agent says so |
| `add_rule` `{ rule, because }` | appends the rule to House rules | yes: a card, *Every film from now on?*, labelled **Every film** / **This film only** (`Approval.labels`) |
| `propose_change` `{ chapter, text, note }` | writes a chapter other than Lessons and House rules | yes: a card with its lines removed and added |
| `add_lesson` `{ title, text, rule? }` | adds a lesson under `## Lessons`, given to no agent until promoted | no |
| `checklist` `{ items: [{ item, ok, note }] }` | writes `.oms/checklist.json` | no |
| `draft_playbook` `{ name, summary, markdown, keep?, leave?, needs? }` | puts the draft on a card whose panel saves it | the panel is the person's |

`update_playbook` went in slice 3. Each writing tool calls `changePlaybook` (`playbookWriters` in `playbooks.ts`, for
the built-in agent and the outside agents' MCP tools alike); with no playbook it answers that the film has none.
`propose_change` writes only if the chapter is as it was when the person was asked. A card answered **Every film**
keeps an **Undo** button (`Approval.undo`), whose IPC call (`undoRule(folder, rule)`) removes the exact bullet if it
is still there. `oms playbook rule <folder> --rule … --because …` is `add_rule` for an agent in a terminal, which asks
in its conversation.

### Later: the page's agent and sample films

An assistant on the playbook's page, and sample films started from it, are left out of this plan. The page's agent
needs a session on a folder that is not a project (the harness, History and the build all assume a film), the costliest
part of the plan for the least: a chapter is edited by hand on the page, and a film proposes a change with
`propose_change`. A form is changed through the next film (*Start every film from this one's form*).

## The windows

### On Home

- The library groups films by playbook (`origin` becomes `playbook`), and takes several films to
  **Make a playbook** (opens the first, with the others given to the draft).
- The playbook's page (`playbook-page.tsx`, from `template-page.tsx`): the example (`example`, else the newest whole
  film, else its own files for a shared one), **New film**, tabs Method (chapters with dots against a chosen version,
  each editable by hand), Films (each with **Set as the example**, opening it), Versions (each with **Go back to
  this**), Files; **Share…** with *Include my house rules*, *Include my lessons*.

### In the editor

- **The opening.** A new film's empty conversation shows a Studio notice built without a model call: the playbook's
  name, the last film's `settled`, what `## Inputs` asks each film to settle (as sentences, not fields), and each
  missing need with its way to set it up. The person answers in their own words or drops files; the agent takes it
  from there.
- **Tools → Playbook** lets an unlinked film with a working preview request a draft. The assistant offers one after
  a successful turn that verifies the film. Showing the offer, showing the export offer or receiving a draft sets
  the same per-project `oms.playbook-offered` record, so neither offer repeats.
- **The Playbook workspace** (`playbook-tab.tsx`) is pinned second once linked. Its tooltip gives the name and
  version; a dot marks changes since the last visit. Overview shows the example, preparation and film notes.
  Production method and Lessons reuse Home's chapter edits and lesson decisions. The continuous reader keeps
  drafts across workspace switches, quotes passages into chat and checks the current cut without editing. Related films
  previews on an [isolated host](playbook-files.md#the-example) or opens the film in its own editor. Version history
  compares and restores retained versions. **Update the playbook** asks for a `playbook-update` review of reusable
  changes, not a new copy of this film's files.
- **The cards** in the conversation: `add_rule` and `propose_change` approvals, Undo notices, and the conflict question,
  which is `ask_person`.
- **Export** (`export-dialog.tsx`): each item shows the agent's result for this cut (unchecked, failed or passed).
  The person can request a recheck without edits, or select items to ask for fixes in one message. Selection does
  not change the findings. The agent should fix only those items and neither request starts an export. Technical
  errors still block export; checklist results do not. After an export: for a film of no playbook, *Save it as a
  playbook* (once); for a film whose kept files differ from the playbook's `files/`, *Start every film from this one's form*.
- **The project's menu**: *Save as a playbook*.
- **The draft panel** (`playbook-draft.tsx`): the agent's draft in plain words, *each film settles / every film keeps /
  your rules / it needs / files kept and left*, name and cover; editable; **Save** calls `savePlaybook`.
- Gone: the turn-end offer, `templateStatus`'s carry-back menu, `updateTemplate`, `filmChanges`, `carryFilmBack`.

## `oms`

`oms playbook list | new <playbook> <folder> | save <folder> --name <name> | pack <playbook> [--out <file.omp>]
[--rules] [--lessons] | import <file.omp> --yes [--keep-both]`; `oms pack <folder> [--with-playbook [--rules]
[--lessons]]`. `save` without the Studio takes no draft from an agent: it keeps every file but renders, writes the
scaffold with `## Inputs`, and says to fill it, as today. `template update` goes with carrying back.

## A film file (`.oms`)

`packedFiles` keeps skipping `.oms/` but adds, for a film of a playbook, `.oms/playbook.json` reduced to
`{ id, name, version }`, and with `--with-playbook` `.oms/playbook.omp` as `packPlaybook` makes it. `unpackedFiles`
accepts exactly those two paths under `.oms/` (the JSON's fields checked, the `.omp` within its own bounds) and refuses
any other, as today. Importing: the confirmation names a carried playbook; `installPlaybook` runs first (its choice
asked); the film keeps the travelling id without a folder until the person authorizes linking this film to the local
series. The same consent is required if the playbook only becomes available at a later opening (ADR 0056).

## openmotion.studio (`openmotionstudio-web`)

`site/playbooks/` with `index.json` and the `.omp` files, `scripts/publish-playbook.mjs` (from `publish-template.mjs`:
reads `PLAYBOOK.md`, checks the playbook builds whole), `docs/playbooks.md`, and its tests. `site/templates/` goes: no
released Studio reads it (templates came after v0.3.0), and its `index.json` is empty.

## Fixes

- **Scratch, for every agent.** `agent/tools.ts`'s `projectPath` lets a write under `.oms/scratch/` through (`.oms/`
  stays refused elsewhere), and so do Codex's and ACP agents' checks of a path (`placeIn`, `acp.ts`). `agent/shell.ts`
  keeps `.oms/` read-only through `protectedPaths` (`keep`); the Studio makes `.oms/scratch/` itself and opens it again
  after them, only when neither `.oms` nor `scratch` is a symbolic link (a bind follows a link, and a planted one would
  open its target): Seatbelt an `allow file-write*` for its `subpath` after the `keep` deny (a later rule wins),
  bubblewrap a `--bind` after the `keep` `--ro-bind`s. Claude Code's sandbox denies writes by path, so it is given
  `.oms/`'s other entries instead of `.oms/` whole. History skips `.oms/` (`history.ts`), including research notes in
  `.oms/scratch/` and read-only GitHub repositories in `.oms/repos/` (ADR 0060). The film skill distinguishes them.
- **Sharing** leaves out Lessons and House rules unless asked, and always removes local lesson source labels (`packPlaybook`).

## Order of work

The plan's slices, in the order that keeps each one's code from being written twice:

| # | Slice | What lands | Decided by |
|---|---|---|---|
| 0 | **Scratch** (built) | the scratch fix, for every agent | small and independent; first |
| 1 | **The rename and the format** (built) | `playbooks.ts`, `playbook-md.ts`, `playbook-catalog.ts`; `~/.oms/playbooks/`, `PLAYBOOK.md` with Inputs, `playbook.json` with `id`, `needs`, two versions; `.oms/playbook.json`; `.omp`; `oms playbook`; every IPC name and word in the app; built-ins rewritten; the site's `playbooks/` | everything after it writes these files: renaming last would rewrite every slice. A rename and formats only: no behaviour changes in it |
| 2 | **The next film** (built) | `playbookSection` from the playbook's folder (a session's snapshot and each turn's changes), no project copy, the opening notice, `read_playbook`, `start_from_film`, needs met or missing | the loop's first half |
| 3 | **Rules at the moment** (built) | `changePlaybook` with its lock, versions by day, `add_rule` and Undo, `propose_change`, `add_lesson`; carry-back removed | the loop's second half, and the first writers that run at once |
| 4 | **A film becomes a playbook** (built; several films later) | `draftFor`, `inferNeeds`, `draft_playbook`, the draft panel, `savePlaybook`, several films, `takeForm`, the export offers | needs slice 3's writers |
| 5 | **The editor and the page** (built) | the Playbook workspace, `checklist` in the reader and at export, examples, versions, sharing without lessons by default | needs slice 3's versions |
| 6 | **Another computer** (built) | the film file's two `.oms/` entries, install by id, attaching later | needs slice 1's id |

Each is one branch and pull request, passes the gate on three platforms, and carries its CHANGELOG entry and its
documents: slice 1 [ADR 0052](../adr/0052-templates-become-playbooks-each-with-an-id-of-its-own.md) (the names, the
id, `needs` and Inputs) and `templates.md` renamed `playbook-files.md`, to be rewritten as this document's Current
half; slices 2 and 3 an ADR (*every film reads its playbook live, with a version a day*, superseding 0047's and
0050's carrying back and copies); slice 5 [ADR 0055](../adr/0055-a-playbooks-example-is-a-whole-film-made-from-it.md) in place of 0049's example; slice
6 [ADR 0056](../adr/0056-a-film-file-carries-its-playbook-by-id.md) in place of 0019's rule on `.oms/` (what a film file carries there). openmotionstudio-web's change goes with
slice 1, published only when the person says so.

## Tests

What would be expensive to get wrong silently, per slice:

- **0**: a write under `.oms/scratch/` succeeds through `write_file`, the sandboxed shell (the Seatbelt profile and
  bubblewrap's arguments, as `shell.test.ts` checks them now), Codex's and ACP's checks and Claude Code's settings; one
  anywhere else in `.oms/` is still refused; a `scratch` or `.oms` that is a link is not opened.
- **1**: `playbook.json` read and written (unknown fields dropped, `needs` checked, no credential field kept); `.omp`
  packed twice gives the same bytes; install by id (new, same, keep both); the built-ins' covers hashed as today.
- **2**: the section reads the playbook's folder, not the project; a rule written between two turns is in the second
  turn's changes and leaves the session's prompt as it was; `read_playbook` refuses `..`, absolute paths, dot-folders,
  links and another playbook's films; `start_from_film` leaves `.oms/` alone, records History and deletes nothing; the
  opening notice holds no model output.
- **3**: `changePlaybook` under two writers at once (both changes land, in order), with a lock whose holder is gone
  and one whose holder lives; a day's changes make one version, the 21st drops the oldest, going back restores text
  and files and is itself a version; `add_rule` writes nothing on **This film only**; Undo removes only its own
  bullet; `propose_change` cannot write House rules or Lessons; a lesson is given to no agent until promoted; no tool
  writes outside the playbook's folder.
- **4**: `savePlaybook` refuses a `keep` path outside the project or in a dot-folder, leaves no folder on a refusal,
  changes no film file, gives a new UUID; `inferNeeds` on fixtures with a voice, an MCP file and a Blender scene.
- **5**: sharing without lessons has no `## Lessons` and never `versions/`; packing refuses a playbook that does not
  build whole.
- **6**: a film file with any `.oms/` path but the two is refused; `playbook.json`'s extra fields are dropped; a film
  imported before its playbook is offered a link on reopening after the playbook arrives; an older carried playbook never downgrades.

## Risks

- **Slice 1's size**: the rename reaches some thirty files and every word for "template" in both languages. It is
  kept mechanical, so it can be read as a rename.
- **Writers outside the Studio.** `oms` takes the same lock; a person editing `PLAYBOOK.md` by hand while a film writes
  a rule can lose the edit to the rename; the page reads the file again before writing a chapter.
- **Earlier builds**: templates never shipped in a release (they came after v0.3.0), so a development build's
  `~/.oms/templates/` and projects' `HANDBOOK.md` are left as they are and no longer read; the changelog says so.

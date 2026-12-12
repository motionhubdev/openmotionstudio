# Playbooks: the technical plan

> **Status:** Plan · **Updated:** 2026-12-12

How the [playbooks plan](../prd/playbooks.md) is built on today's templates ([templates](templates.md)): what changes on
disk, in the main process, for the agent, in the windows, in `oms` and on openmotion.studio, in what order, and what
each step pins with tests. When it lands this document replaces `templates.md`.

## Shape

One idea carries the plan: **a playbook is one folder that every film reads as it is now and writes as things are
agreed.** Today a project holds a copy of the handbook and carries it back at the end; that copy, the carry-back, the
two-way merge (`carriedBack`) and the turn-end offer go. Everything else is an extension of code that exists:

| Today | Becomes |
|---|---|
| `main/templates.ts` | `main/playbooks.ts`: the library, a playbook's folder, new film, save, install, pack, versions |
| `main/handbook.ts` | `main/playbook-md.ts`: `PLAYBOOK.md`'s chapters, plus Inputs, rules and lessons as edits |
| `main/template-catalog.ts` | `main/playbook-catalog.ts`, reading `openmotion.studio/playbooks/index.json` |
| `main/film/series.ts` | `main/film/series.ts` keeps the inventory and gains the earlier films |
| `seriesSection` in `film/film.ts` | `playbookSection`: the playbook read from its folder each turn |
| `update_template` (tool) | `add_rule`, `add_lesson`, `propose_change`, `earlier_films`, `read_earlier_film`, `start_from_film`, `draft_playbook`, `checklist` |
| `template-page.tsx` | `playbook-page.tsx`, with an assistant |
| the template chip in `project-view.tsx` | the chip and a Playbook tab (`playbook-tab.tsx`) |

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

- `.oms/playbook.json`: `{ id, name, version, folder?, sample? }`, the version it started at; `folder` is this
  computer's and is never packed. It replaces `.oms/template.json`.
- **No `PLAYBOOK.md` in the project.** A project of an earlier release keeps its `HANDBOOK.md`, unread.
- `film.md`, the brief the agent writes before a film (creator-workflow.md), is what the earlier films list shows as
  what each film settled: its first lines.
- `.oms/scratch/`: the agent's working files, writable by every agent ([Fixes](#fixes)).
- `.oms/checklist.json`: the agent's last check of the playbook's checklist, `{ at, items: [{ item, ok, note }] }`.

### Built-in playbooks: `apps/desktop/resources/playbooks/<id>/`

The six templates, each `HANDBOOK.md` renamed `PLAYBOOK.md` and given an `## Inputs` chapter, `template.json` renamed
`playbook.json` with `needs` in the new form (explainer: `{ kind: 'voice', why: … }`). `pnpm playbooks` takes the
covers again, as `pnpm templates` does.

## The main process

### One writer per playbook

Every change goes through `changePlaybook(folder, note, change)` in `playbooks.ts`:

1. takes the folder's lock: `mkdir <folder>/.lock` (refused while another holds it; taken over after 30 s, so a
   crashed writer cannot hold it), which serialises the Studio's windows and `oms`;
2. starts today's version if the last one is older than today ([Versions](#versions));
3. reads `PLAYBOOK.md` and `playbook.json`, applies `change`, writes each to a temporary file, flushes and renames it
   into place;
4. adds `note` to today's history line; releases the lock.

`playbook-md.ts` provides the changes as pure functions on the text, each tested alone: `addRule`, `removeRule` (the
exact bullet, for Undo), `addLesson`, `decideLesson` (today's), `writeChapter` (today's), and `withInputs`.

### Versions

- `startVersion(folder)`: when `updated` is not today, copies `PLAYBOOK.md` and `playbook.json` into
  `versions/<version>/`, raises `version`, sets `updated`. A change that replaces `files/` (taking a film's form, a
  maker's update) copies the old `files/` into the same `versions/<n>/` first.
- `versions/` keeps 20; the oldest goes when a 21st is made.
- `revertTo(folder, n)` is a change like any other: it writes version n's text (and files, where kept) as today's.
- `compareWith(folder, n)` gives the page's chapters with their text at version n, replacing `handbookPage`'s single
  previous text.

### New film (`newFilm`, was `newFromTemplate`)

- Makes the project in the workspace, copies `files/`, writes `.oms/playbook.json`. A built-in playbook is copied into
  My playbooks first, as today (`materialise`).
- Starting from an earlier film instead is the agent's choice in the conversation (`start_from_film`), so the folder
  always starts from the playbook.
- Writes the opening ([In the editor](#in-the-editor)).

### The film becomes a playbook (`savePlaybook`)

- `draftFor(dirs)`: what the Studio reads from one or more films: `inferNeeds(dir)` (the film's voice and its
  provider, `media/<server>-<tool>.*` and `media/credits.json` for MCP servers, a Blender scene for `app: blender`),
  the media files with their size and which source names them, and whether the film has a conversation.
- The draft itself is the agent's, through `draft_playbook` (below); the person's edits come back as a `PlaybookDraft`
  (`{ name, summary, markdown, needs, keep: string[], leave: string[] }`), checked: every path in `keep` is a file of
  the project, outside any dot-folder; `markdown` within `PLAYBOOK_BYTES`.
- `savePlaybook(dir, draft, others)` writes the folder under a temporary name and renames it (nothing left on a
  refusal), gives it a UUID, marks `dir` and every film in `others` as its films (`.oms/playbook.json`), and changes no
  film's own files. For a film already from a playbook, the film moves unless the person keeps it.
- `takeForm(dir)` (*Start every film from this one's form*): replaces `files/` with the film's, its kept files only
  (the media this film alone uses stay with it, judged as `draftFor` sorts them, and listed for the person first).

### Earlier films

`earlierFilms(id)`: the library's projects whose `.oms/playbook.json` names the id, not samples, newest first, each
`{ n, name, date, settled }` (`settled` from `film.md`). `readEarlier(id, n, path)` reads one text file of film `n`,
read-only: the path checked as `projectPath` checks a project's (relative, no `..`, no dot-folder, no link), up to
256 KB, text only; a media file answers with its kind and size. A film's folder is never given to the agent as a path.

### Install, pack and the catalog

- `installPlaybook(bytes, from)` matches by `id`: none here installs it; one here returns `{ known, here, incoming }`
  for the person to choose (update it, or keep both, the incoming one taking a new UUID). A catalog or built-in update
  still merges chapter by chapter against `PLAYBOOK.maker.md` (`makerUpdated`, unchanged), as a version of its own.
- `packPlaybook(folder, { rules, lessons })`: `.omp`, a gzipped ustar as today, with `playbook.json` without `example`,
  `history`, `updated` and `coverChosen`, and `PLAYBOOK.md` without `## Lessons` unless `lessons`, without
  `## House rules` unless `rules`. It refuses a playbook whose `files/` do not build whole: `buildFilmOnce` into a
  temporary folder and `missingMedia` empty; the page first offers to fill `files/` from the example film.
- The catalog moves to `https://openmotion.studio/playbooks/index.json` (`OMS_PLAYBOOKS_INDEX`), `{ playbooks: [...] }`
  with the entry fields of today and `needs` in the new form; read and checked as today.

## The agent

### What every turn is given (`playbookSection`)

`film/film.ts` replaces `seriesSection`. For a project whose `.oms/playbook.json` names a playbook in the library:

- `PLAYBOOK.md` **read from the playbook's folder at the start of the turn**, shared within 6 KB by `handbookShare` as
  today, its chapter order Brief, Inputs, Structure, Craft, Checklist, House rules, then the new lessons.
- What the playbook needs, each `met` or `missing` on this computer.
- The earlier films: the newest ten as `n. name (date): settled`, and how to read them.
- The inventory of the project, as today.
- The instructions: open from the last film and settle `## Inputs` in conversation, asking only what the person has
  not said; judge each correction, and for a standing one call `add_rule`; ask (`ask_person`) before a request that
  goes against a rule, *this film only or change the rule*; propose any other chapter's change with `propose_change`;
  record what it found on its own with `add_lesson`; run the checklist with `checklist` before saying the film is done;
  put working files in `.oms/scratch/`.

A project whose playbook is not in the library (imported, the playbook still to come) is told only its name.

### Tools (`agent/tools.ts`, and `STUDIO_TOOLS` for Claude Code, Codex and ACP agents)

| Tool | Does | Asks the person |
|---|---|---|
| `earlier_films` | lists the earlier films | no |
| `read_earlier_film` `{ film, path }` | one text file of an earlier film, read-only | no |
| `start_from_film` `{ film }` | replaces the project's files with an earlier film's (its own `.oms/` aside), each write recorded in History | no: the agent says so |
| `add_rule` `{ rule, because }` | appends the rule to House rules | yes: a card, *Every film from now on?*, labelled **Every film** / **This film only** (`Approval.labels`) |
| `propose_change` `{ chapter, text, note }` | writes a chapter other than Lessons and House rules | yes: a card with its lines removed and added |
| `add_lesson` `{ title, text, rule? }` | adds a lesson under `## Lessons` | no |
| `checklist` `{ items: [{ item, ok, note }] }` | writes `.oms/checklist.json` | no |
| `draft_playbook` `{ name, summary, markdown, keep, leave, questions? }` | hands the draft to the panel | the panel is the person's |

`update_template` goes. Each writing tool calls `changePlaybook`; with no playbook it answers that the film has none.
A card answered **Every film** emits a notice with **Undo**, whose IPC call (`undoRule(id, rule)`) removes the exact
bullet if it is still there.

### The page's agent

The playbook's page runs a session on a **working copy**: the playbook's folder copied into a temporary `oms-playbook-*`
folder (as an example is built in `oms-example-*`), `PLAYBOOK.md` and `playbook.json` at its root and `files/` beside
them. Any agent the person uses runs there, with the film tools off and `earlier_films`/`read_earlier_film` on. When its
turn ends the Studio compares the copy's `PLAYBOOK.md` (by chapter) and `playbook.json` (name, summaries, needs only)
with the playbook's and shows them; **Accept** applies them through `changePlaybook` (and refuses if the playbook
changed under it, asking to look again); **Discard** drops the copy. Changes to `files/` are never applied. This needs
the harness to start a session on a folder that is not a project, without the film's build and preview: the first
thing slice 4 settles.

## The windows

### On Home

- The library groups films by playbook (`origin` becomes `playbook`), marks samples, and takes several films to
  **Make a playbook** (opens the first, with the others given to the draft).
- The playbook's page (`playbook-page.tsx`, from `template-page.tsx`): the example (`example`, else the newest whole
  film, else its own files for a shared one), **New film**, **Sample film**, tabs Method (chapters with dots against a
  chosen version), Films (each with **Set as the example**, opening it), Versions (each with **Go back to this**),
  Files; the assistant at the right; **Share…** with *Include my house rules*, *Include my lessons*.

### In the editor

- **The opening.** A new film's empty conversation shows a Studio notice built without a model call: the playbook's
  name, the last film's `settled`, what `## Inputs` asks each film to settle (as sentences, not fields), and each
  missing need with its way to set it up. The person answers in their own words or drops files; the agent takes it
  from there.
- **The chip** beside the project's name opens the Playbook tab; its dot says the playbook changed since the project
  last read it (`version` or `updated` newer), checked when the window gains focus and after each turn.
- **The Playbook tab** (`playbook-tab.tsx`) in the project tools: this film's `film.md` (read-only), House rules (those
  added since the film's start version lit; edit, remove, **Add a rule**, each through `changePlaybook`), needs and
  their state, earlier films (open read-only in a new window), lessons waiting.
- **The cards** in the conversation: `add_rule` and `propose_change` approvals, Undo notices, and the conflict question,
  which is `ask_person`.
- **Export** (`export-dialog.tsx`): the checklist's items with `.oms/checklist.json`'s results, ticked by the person;
  **Export** never waits on them. After an export: for a film of no playbook, *Save it as a playbook* (once); for a
  film whose kept files differ from the playbook's `files/`, *Start every film from this one's form*.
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
asked); the film is attached by id, or keeps `{ id, name, version }` without a folder until a playbook of that id is
installed, when `settlePlaybook` attaches every such film in the library.

## openmotion.studio (`openmotionstudio-web`)

`site/playbooks/` with `index.json` and the `.omp` files, `scripts/publish-playbook.mjs` (from `publish-template.mjs`:
reads `PLAYBOOK.md`, checks the playbook builds whole), `docs/playbooks.md`, and its tests. `site/templates/` stays where
it is and keeps serving the Studio 0.1.0, which reads it; nothing is deleted.

## Fixes

- **Scratch.** `agent/tools.ts`'s `projectPath` lets a write under `.oms/scratch/` through (`.oms/` stays refused
  elsewhere). `agent/shell.ts` keeps `.oms/` read-only through `protectedPaths` (`keep`); it makes `.oms/scratch/` and
  opens it again after them: Seatbelt an `allow file-write*` for its `subpath` after the `keep` deny (a later rule
  wins), bubblewrap a `--bind` after the `keep` `--ro-bind`s. History already skips `.oms/` (`history.ts`), so a clone
  in scratch does not fill `.oms/history/`. The agent is told of scratch in the film skill, not only in the export
  check.
- **Sharing** leaves out Lessons, and House rules unless asked (`packPlaybook`).

## Order of work

The plan's slices, in the order that keeps each one's code from being written twice:

| # | Slice | What lands | Decided by |
|---|---|---|---|
| 0 | **Scratch** | the scratch fix | small and independent; first |
| 1 | **The rename and the format** | `playbooks.ts`, `playbook-md.ts`, `playbook-catalog.ts`; `~/.oms/playbooks/`, `PLAYBOOK.md` with Inputs, `playbook.json` with `id`, `needs`, two versions; `.oms/playbook.json`; `.omp`; `oms playbook`; every IPC name and word in the app; built-ins rewritten; the site's `playbooks/`; versions by day; `changePlaybook` with its lock | everything after it writes these files: renaming last would rewrite every slice |
| 2 | **The next film** | `playbookSection` read live, no project copy, the opening notice, `earlier_films`, `read_earlier_film`, `start_from_film`, needs met or missing | the loop's first half |
| 3 | **Rules at the moment** | `add_rule` and Undo, `propose_change`, `add_lesson`; carry-back removed | the loop's second half |
| 4 | **A film becomes a playbook** | `draftFor`, `inferNeeds`, `draft_playbook`, the draft panel, `savePlaybook`, several films, `takeForm`, the export offers | needs slice 3's writers |
| 5 | **The editor and the page** | the chip and tab, `checklist` at export, the page's agent on a copy, sample films, the example, versions on the page, sharing without lessons | needs the harness question settled first |
| 6 | **Another computer** | the film file's two `.oms/` entries, install by id, attaching later | needs slice 1's id |

Each is one branch and pull request, passes the gate on three platforms, and carries its CHANGELOG entry and its
documents: slice 1 an ADR (*a playbook is one folder every film reads live, with an id and a version a day*,
superseding 0047's and 0050's carrying back and copies, and 0048's names) and `templates.md` rewritten as this
document's Current half; slice 5 an amendment of ADR 0049 (the example); slice 6 an ADR amending 0019 (what a film file
carries under `.oms/`). openmotionstudio-web's change goes with slice 1, published only when the person says so.

## Tests

What would be expensive to get wrong silently, per slice:

- **0**: a write under `.oms/scratch/` succeeds through `write_file` and the sandboxed shell (the Seatbelt profile and
  bubblewrap's arguments, as `shell.test.ts` checks them now); one anywhere else in `.oms/` is still refused.
- **1**: `playbook.json` read and written (unknown fields dropped, `needs` checked, no credential field kept);
  `changePlaybook` under two writers at once (both changes land, in order) and with a stale lock; a day's changes make
  one version, the 21st drops the oldest, going back restores text and files and is itself a version; `.omp` packed
  twice gives the same bytes; install by id (new, same, newer, older, keep both); the built-ins' covers hashed as today.
- **2**: the section reads the playbook's folder, not the project (a rule written between two turns is in the second);
  `read_earlier_film` refuses `..`, absolute paths, dot-folders, links and another playbook's films; `start_from_film`
  leaves `.oms/` alone and records History; the opening notice holds no model output.
- **3**: `add_rule` writes nothing on **This film only**; Undo removes only its own bullet; `propose_change` cannot
  write House rules or Lessons; no tool writes outside the playbook's folder.
- **4**: `savePlaybook` refuses a `keep` path outside the project or in a dot-folder, leaves no folder on a refusal,
  changes no film file, gives a new UUID; `inferNeeds` on fixtures with a voice, an MCP file and a Blender scene.
- **5**: the page's agent never writes the playbook before Accept, and Accept on a changed playbook refuses; `files/`
  changes are dropped; sharing without lessons has no `## Lessons`; packing refuses a playbook that does not build whole.
- **6**: a film file with any `.oms/` path but the two is refused; `playbook.json`'s extra fields are dropped; a film
  imported before its playbook is attached when the playbook arrives; an older carried playbook never downgrades.

## Risks

- **A session on a folder that is not a project** (slice 5): the harness, History and the build all assume a film. If
  that costs more than the page is worth, the page's agent runs in a sample film instead, and only its `PLAYBOOK.md`
  changes are offered back.
- **Writers outside the Studio.** `oms` takes the same lock; a person editing `PLAYBOOK.md` by hand while a film writes
  a rule can lose the edit to the rename; the page reads the file again before writing a chapter.
- **The first release's people**: their `~/.oms/templates/` and projects' `HANDBOOK.md` are left as they are and no
  longer read; the changelog says how to bring a template over by hand (copy its folder into `~/.oms/playbooks/`,
  rename `template.json` and `HANDBOOK.md`, add an `id`).

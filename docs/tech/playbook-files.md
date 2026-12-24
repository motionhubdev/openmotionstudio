# Playbook files

> **Status:** Current · **Updated:** 2026-12-24

How playbooks are built ([ADR 0047](../adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md),
[ADR 0048](../adr/0048-templates-travel-as-omt-from-openmotion-studios-catalog.md),
[ADR 0049](../adr/0049-a-templates-example-is-its-own-film.md),
[ADR 0055](../adr/0055-a-playbooks-example-is-a-whole-film-made-from-it.md),
[ADR 0056](../adr/0056-a-film-file-carries-its-playbook-by-id.md),
[ADR 0050](../adr/0050-a-template-keeps-one-handbook-in-chapters.md),
[ADR 0052](../adr/0052-templates-become-playbooks-each-with-an-id-of-its-own.md),
[ADR 0053](../adr/0053-every-film-reads-its-playbook-where-it-lives.md)): where they live, the playbook,
what an agent is given and reads, what goes back from a film, how a playbook's example plays, what the editor's Playbook tab shows, how a playbook travels as a `.omp`, and how openmotion.studio's catalog is
read.

## On disk

A built-in playbook, `apps/desktop/resources/playbooks/<id>/`, read only:

```
playbook.json   { id, name, name_zh, summary, summary_zh, version, minStudio, needs, seconds, cover, leave }
PLAYBOOK.md     its method: Brief, Inputs, Structure, Craft, Checklist
cover.jpg       its cover, named by `cover` (a frame of its film, which `pnpm playbooks` takes)
files/          film.tsx, parts/, media/ (a licence beside each face and track), as a project starts
```

Every playbook carries its cover, `cover.jpg` beside its `playbook.json`, a JPEG, which travels in its `.omp`. One
saved from a project takes the project's `.oms/cover.jpg` (the Studio takes it first when the film has none yet). On
its page the person sets the cover of one of My playbooks from a frame of its example (drawn by the export's headless
Chrome, its long side 1280 px), from a film made from it, or from a picture they pick; **Use this film's cover for the playbook** in the editor
takes the film's (`coverFromFilm`). A cover set by the person on a copy of a built-in or
catalog playbook is marked `coverChosen: true` in its `playbook.json`: its maker's update keeps it, and a `.omp` never
carries the mark. `pnpm playbooks` exports each built-in playbook and takes its cover from the film at 1.5 s;
`scripts/playbook-covers.json` holds the hash of its `files/`, and `builtin-playbooks.test.ts` fails when they changed
without its cover being taken again. A change to `PLAYBOOK.md` alone needs no new cover.

## The example

Home and the editor's Overview play the example `exampleSource` picks below. Related films can request a particular
film with `playbookExample(source, path)`: the main process checks it is a library film made from this playbook.
If the requested film fails to build, the preview reports the failure rather than silently showing another film.

Each workspace builds with `buildFilmOnce` into a numbered folder under its own temporary `oms-example-*` root.
A built-in playbook builds from a copy because the bundler cannot read the app archive. No build writes the playbook.
`servePreview` serves the project on `oms-preview://film` and the latest example on `oms-preview://example-<key>`
in the same session. Sandboxed frames may not fetch across these hosts. A new example gets a new host, so a stale
frame cannot read the next film's assets. Superseded builds are discarded and the workspace removes its temporary
root when disposed.

`exampleSource` decides what plays (ADR 0055): for a playbook in My playbooks with films, the film set as its example
(`example` in its `playbook.json`, a path on this computer, set by `setPlaybookExample` under the playbook's lock and
starting no version) while it is in the library and has every media file its code names, else the newest such film;
with none, and for a built-in or just-downloaded playbook, its own `files/`, which play without the media they lack or
leave to each film (`missingMedia`, `leave`), and the page names what it lacks; a film that does not build gives way to
the playbook's own files. Choose the example on Home or in the editor.

**My playbooks**, `~/.oms/playbooks/<folder>/` (`OMS_PLAYBOOKS_DIR`): the same, plus `origin` (`{ from: builtin |
catalog | mine, id, version }`), `updated` and `history` in `playbook.json`; in `PLAYBOOK.md` whatever the person
wrote; `versions/<n>/`, its `PLAYBOOK.md` and `playbook.json` as they were at the end of version n, and `files/` where a
later version replaced them (at most 20 kept); `example`, the film its page plays (above); and, for a copy of a built-in or catalog playbook, `PLAYBOOK.maker.md`, its maker's text of the
version it has. A `playbook.json` with no `origin` is the person's own.

A playbook's `id` is a UUID for one of the person's own, made when it is saved or imported; a built-in or catalog playbook's is its maker's, lower case, digits and hyphens. The folder is named for the
playbook's name (`playbookSlug`) and is only where it sits on this computer. `needs` (`playbookNeeds`) is at most 20
`{ kind: 'voice' | 'mcp' | 'app', provider?, id?, why }`, any other field dropped; the playbooks page lists a voice
service (of `provider`, where it names one) or an MCP server (by catalogue id or name) that is not set up as missing,
and never looks for an app.

## The playbook (`main/playbook-md.ts`)

`PLAYBOOK.md` sits at the root of a playbook's folder; a project made from it has none (ADR 0053), and one an agent
writes there is the project's file and goes nowhere. Its chapters are `## `
headings with fixed English names, shown translated: **Brief** (作品要求), **Inputs** (每个视频的素材: what each
film brings of its own and where it goes), **Structure** (结构), **Craft** (制作技巧),
**Checklist** (检查清单), **House rules** (我的规则) and **Lessons** (经验记录), the person's notes, given to no
agent. Each lesson has a unique `### ` heading and may end with `Suggested rule: …`. The main process records the
film's display title at the time of writing (folder name if untitled) in an optional `OMS-Source: ` line immediately
under that heading. The reader returns it as `PlaybookMdLesson.source`, not body text. It never infers a source from
old prose or accepts an absolute path as the label. Deciding a lesson in the editor or on Home adds a line
`Status: promoted to <chapter>` or `Status: dismissed` after that metadata, preserving the source. Promotion appends
a bullet to the selected chapter. Other `## ` chapters sit after Craft. A heading in fenced code is not a chapter.

`parsePlaybookMd` and `writtenPlaybookMd` read and write it, and the rest are what each step does with it:
`playbookMdPage` (the page's chapters, each with its text at the last version, and its lessons, with which changed
since), `writeChapter` and `decideLesson` (the page's edits), `changedChapters` and `makerUpdated` (an update from the
maker, chapter by chapter against `PLAYBOOK.maker.md`: a chapter the person left is the new version's, one they changed
stays theirs, every lesson stays), `playbookMdShare` and `withoutLessons` (an agent's), `chaptersSince` (what changed
since an agent read it) and `chapterOf` (one chapter's text, as the editor's opening shows Inputs). `playbookMdIn(dir)` reads a folder's `PLAYBOOK.md`. An earlier
Studio's `SERIES.md`, `LESSONS.md` and `HANDBOOK.md` are not read (ADR 0052), and stay where they are.

A project's `.oms/playbook.json` is `{ from, id, name, version, folder }`: a film only ever uses a playbook in My
playbooks, the one at `folder` whose `id` is its own (ADR 0056); `folder` is this computer's, absent while the
playbook is not here; `name` is the playbook's when the project was made from it, to name one that is gone.

## `main/playbooks.ts`

- `builtinPlaybooks()` and `listPlaybooks()` read both places; `playbookSource` checks what the renderer names
  (`{ from: "builtin", id }` or `{ folder }`).
- `newFromPlaybook(source, dir)` copies `files/` and writes the project's origin; `playbookInWorkspace` makes the
  project in the default workspace. A built-in playbook is copied into My playbooks for its first film (keeping its
  version, with a line of history), and every film reads that copy.
- `settlePlaybook(dir, ask)` runs when a project is imported or opened from the library (`main/index.ts`, which asks
  and says what it did in a message box), and finds the project's playbook by its id
  ([ADR 0056](../adr/0056-a-film-file-carries-its-playbook-by-id.md)): a folder here holding another id is not it.
  A freshly imported folder's folder hint is discarded too. The film opens separately unless the person agrees to
  share the local playbook, earlier films' summaries and access to their files with this film's agent. With no local
  match, installing a carried playbook or taking a built-in one asks for the link too. Updating a linked playbook
  to a newer carried copy asks separately; it is never downgraded. No link means no local folder, even if the same id
  appears later. The carried `.omp` goes once linked, and stays while the film waits.
- `changePlaybook(at, note, change)` is the one way a playbook in My playbooks is changed once it exists
  ([ADR 0054](../adr/0054-a-playbook-changes-at-the-moment-a-version-a-day.md)): under its lock (`withPlaybookLock`:
  `.<folder>.lock` beside the folder, made exclusively with the writer's pid and host; a live holder elsewhere is
  waited for 3 s, then refused with what to do; a gone one on this computer is taken over, one taker at a time), it reads the playbook, applies the change, starts
  today's version if the last change was on an earlier day, writes each file whole and adds the note to today's line
  of history. `version` counts the person's versions, a day each; `origin.version` is the maker's, which an update
  compares. A maker's update is a version of its own and keeps the old `files/` in it. Rules (`addPlaybookRule`, `undoPlaybookRule`), lessons (`addPlaybookLesson`),
  a proposed chapter (`proposedChapter`, `writeProposedChapter`), the page's chapters and lessons and the cover
  (`writePlaybookCover`, `coverFromFilm` for a film's still) all go through it.
- `filmPlaybook(dir)` reads the playbook a film was made from in My playbooks now; `earlierFilms` lists the library's
  other films of it, the newest first, numbered from 1, each with the first lines of its `film.md`; `readPlaybookFile`
  and `startFromFilm` are `read_playbook` and `start_from_film` (below).
- `playbookTexts(source, library, against?)`, `writePlaybookChapter` and `decidePlaybookLesson` read and write a
  playbook for the page; for one of My playbooks, `playbookTexts` lists its kept versions and compares the chapters
  with `against` (a kept version the person picks, else the last). **Go back to this** on a version's line of history
  (`revertPlaybook`, after a confirm box) is a change of its own: the chapters, name, summary, needs and what it leaves
  are that version's, its lessons stay as they are now, and its `files/` are those of the first kept version from it
  on that has any, else unchanged.
- `playbookStatus(dir)` and `editFilmRule(dir, was, now)` are the editor's Playbook tab (below).
- `writeChecklist` and `filmChecklist` store and read the agent's findings in `.oms/checklist.json`, tied to the
  film revision checked. Results for a different revision or with no revision count as unchecked. Entries
  (`{ item, ok, note? }`, at most 50 items of 500 characters) match the Checklist chapter's bullets by their words.
  The tool names unknown items and leaves them out. A bullet without a matching result is unchecked.
- A film becomes a playbook through the agent: `draft_playbook` (below) puts `draftFor(dir, draft)` on a card in the
  conversation (`ChatItem` `playbook-draft`): the agent's name, summary, `PLAYBOOK.md`, files kept, folders left and
  needs, checked against the film (a path to keep must be one of the project's files, outside dot-folders, renders,
  builds and the folders left; `film.tsx` is always kept; `PLAYBOOK.md` at most 64 KB), with the needs `inferNeeds`
  reads from the film added (each voice provider its code names, but a recording, and no voice's own id; Blender for a
  `.blend`; an MCP server leaves nothing that names it, so the agent names it), and every file film.tsx's build reaches
  through its imports kept too, a folder left to each film that holds one kept rather than left (a film started from
  it builds with them, and replaces them as its Inputs say; what the build does not reach, as a series' folder each
  episode fills, keeps its choice). The
  card (`playbook-draft.tsx`) is the draft's name, as a field, its summary and one line of what it holds (its rules,
  checks, needs and files kept), with **Save the playbook**, which saves it as drafted under that name, and **Read it
  first…**, a panel of the name, summary, each chapter folded to its first words and drawn as Markdown, Edit turning
  one into a field, needs and files, its Save held at its foot. Either saves through `savePlaybookDraft(id, draft,
  stay)`, which checks it all again in `savePlaybook`, marks the card saved and keeps the conversation. *Save as a
  playbook* in the project menu, drafting from the Playbook workspace and accepting the one-time offer in the
  assistant or after export all send *Make this film a playbook.* or put it in the composer while the agent is busy.
- `savePlaybook(dir, { name, summary, markdown, needs, keep, leave }, library, stay)` writes the playbook under a hidden
  name and renames it into place, so a refusal leaves nothing; gives it a new UUID; changes no file of the film's but
  `.oms/playbook.json`, which then names the new playbook, unless `stay` keeps a film of another playbook with it. A
  name is one line of at most 80 characters, a summary at most 300. What film.tsx's build reaches is kept however the
  draft left it out (`withImports`, as in the draft); the files the person left out, but pictures, clips and sounds, are
  added to `leave`, so a later form does not bring them back. Before the playbook is renamed into place, its files
  are built once as the film a new project starts from (`buildFilmOnce`, into a temporary folder): one that does not
  build is refused with the bundler's errors. For omitted clips and sounds named under media/ that exist in the
  project, save and form updates generate a small grid clip or silence at the same path. A comment tag marks them for
  replacement in the next episode. Sharing carries the placeholders, never the original footage.
  It is refused while the agent's turn runs.
- `takeForm(dir)` (*Start every film from this one's form*, offered after an export where `formChanges(dir)` finds the
  film's files differ from its playbook's `files/`): the film's kept files become `files/`, but pictures, clips and
  sounds new to the playbook, which are the film's own and stay with it (fonts are form). The person is shown what is
  changed, added, removed and left first, Cancel the default, and refused while a turn or an export runs; a film
  changed since then is shown again. It goes through `changePlaybook`, so the `files/` it replaces stay in the
  version that ends (and stay in place where the swap fails); the film's files are not changed.

## What an agent is given (`film/film.ts`, `workspace.ts`)

`playbookSection` is built when a session starts. If the film first links a playbook or switches to another ID,
the next message carries the new section and refreshes the available tools and earlier films without restarting
the conversation. The section contains: "# The playbook" with its name and version; within 6 KB (`playbookMdShare`), its title and
chapters but Lessons, in its order, each whole where it fits in what is left and otherwise by its headings, so a long
Craft leaves the House rules after it whole; how to work from it (settle Inputs in conversation, `start_from_film`,
judge each correction and make a standing one a rule with `add_rule`, ask before acting against a House rule,
`propose_change` for any other chapter, `add_lesson` for what is not a rule yet); its needs, each set up or
missing here (an app is not looked for); the films made from it, as data in `<earlier-films>`; and what the project
already has. A playbook the project names that is not in My playbooks is named, and nothing more. Lessons go to no
agent.

The person's next message after the playbook changes carries `playbookNotice`: the chapters that changed, whole (one
with no text was removed), and whether its files did; a turn that fails tells them again. The earlier films are
numbered as the session was told them, for `read_playbook` and `start_from_film`. A new film's conversation opens with a
notice built with no model call: the playbook's name, what the last film settled, its Inputs chapter and what it needs
that is missing here.

The tools (`agent/tools.ts`, offered to the built-in agent only for a film of a playbook in My playbooks, and in
`STUDIO_TOOLS` and `PROJECT_TOOLS` to the others):

- `read_playbook { path?, film? }`: one text file, read-only, of the playbook's folder (`PLAYBOOK.md` without its
  lessons, or `files/…`) or of earlier film `film` (never a film's own old `PLAYBOOK.md`); the path relative, in no dot-folder and through no link, checked
  before the playbook's own `PLAYBOOK.md`/`files/` test; at most 256 KB; a picture or a sound answers with its kind and
  size, and no path lists what there is.
- `start_from_film { film }`: writes that film's files over the project through History, but its motions (named, to
  take from the hub), `film.md`, what the playbook leaves to each film and footage over 20 MB; deletes nothing, and
  writes nothing when a project file it would change is over History's 2 MB; a write that fails partway says what was
  written before it.
- `add_rule { rule, because }`: asks the person on a card, *Every film from now on?* (**Every film** / **This film
  only**); on **Every film** the rule is added to House rules at once, and the answered card keeps an **Undo**
  (`undoRule(folder, rule)`, which removes that bullet if it is still there). **This film only** writes nothing.
- `propose_change { chapter, text, note }`: any chapter but House rules and Lessons, its whole new text, shown to the
  person as lines removed and added; written on their yes, and only if the chapter is as it was when they were asked.
  Text that would start another chapter (`## `) or leave a fence open is refused.
- `add_lesson { title, text, rule? }`: the person's note under Lessons, asking nothing; a line that reads as a heading,
  a fence or a lesson's state is quoted, and no agent reads a lesson until the person promotes it.
- `checklist { items: [{ item, ok, note? }] }`: the agent records its check of each item when it finishes the film.
  The Checklist chapter and export dialog read the same revision-specific findings, not manual approvals. The
  chapter preserves surrounding prose. Findings carry no structured time, so the reader does not infer a seek
  position from evidence text. A recheck requests new findings without edits; only Export offers to request fixes
  for selected items. Neither request exports the film.
- `draft_playbook { name?, summary, markdown, keep?, leave?, needs? }`: offered to every agent, with or without a
  playbook; puts the draft on its card (above) and saves nothing. Unnamed, the playbook takes the film's title
  (`film.md`'s first heading), else its folder's name. `oms playbook save <folder> --name … --markdown
  <PLAYBOOK.md>` is its terminal form, with the needs `inferNeeds` reads.
- These three are `playbookWriters` in `playbooks.ts`, the same for the built-in agent and the others. `oms playbook
  rule <folder> --rule … --because …` is `add_rule` for an agent in a terminal, which asks in its conversation.

## The editor's Playbook tab (`playbook-tab.tsx`)

Without a link, **Tools → Playbook** opens a draft request that needs a working preview. With a link, Playbook
stays second after Video editor; its tooltip identifies the book and version. The change indicator compares the
version, `updated`, latest history note and rules with the last visit. The editor checks again on focus and at turn end.

- Overview combines the [example](#the-example), Inputs, per-film folders, checked needs, rules, earlier films and
  this film's read-only `film.md`. Leaving a preview removes its player, not the project's editing state.
- Production method and Lessons share `playbookTexts`, `writePlaybookMdChapter` and `decideLesson` with Home.
  The editor keeps the reader and its drafts mounted across workspace switches for the same playbook. House rules
  use `editPlaybookRule` through `changePlaybook`; a rule changed since it was read is refused, not overwritten.
- A quoted chapter or passage stays in `ComposerDraft.quotes` until removed or sent. On send, each excerpt is
  appended as a labeled block quote, so queued and direct messages carry the same text. **Update the playbook**
  starts a separate `playbook-update` review, not a send of the draft. Changes use the approval cards above.
- Related films previews a library film or opens its editor. Version history compares chapter text with retained
  versions and restores through `revertPlaybook`. The header menu groups example, cover, sharing and save-as actions.

## `.omp`

A gzipped ustar tar, packed the same way as a `.oms` (`tarOf` in `oms-file.ts`): `playbook.json` without `origin`,
`history`, `updated`, `coverChosen` and `example`, then `PLAYBOOK.md`, then `cover.jpg`, then `files/` sorted, and never
`versions/`; `packPlaybook` refuses a playbook with no cover. The person's House rules and lessons go only when they
tick them (`choice.rules`, `choice.lessons`); without them House rules keeps only its comments. Even when lessons
are included, `withoutLessonSources` strips their local source metadata, also for a `.omp` carried inside a film. A playbook whose `files/` name
media they lack, outside what it leaves, is refused (`sharing` lists them first), unless the person fills them from
the film its example plays, which goes into the pack only (ADR 0055). It is at most 24 MiB
packed (`packPlaybook` names the largest files when it is over), and at most 64 MiB and 2,000 files unpacked.

`installPlaybook(bytes, from, library, studio, known)` reads it as a film file is read (`unpackedFiles` with `PLAYBOOK_FILE`'s bounds: plain
relative paths, regular files) and refuses anything but `playbook.json`, `PLAYBOOK.md`, `cover.jpg` (a JPEG of at most 2 MiB) and `files/`, a file without a
playbook, `cover.jpg` or `files/film.tsx`, an id that is not
lower case letters, digits and hyphens (a UUID is one), or a `minStudio` above the Studio's. It writes to a hidden
folder and renames it into place, so a refusal leaves nothing. A playbook file of the person's own is matched by its id
(ADR 0056; `peekPlaybook` tells the caller first): an id that is no UUID is a copy of a maker's and takes a new UUID;
a new UUID is a new playbook keeping it, in a folder named for its name; a known one is refused unless `known` is
`update` and the file's `version` is higher (its next version: the file's text, with the House rules and
lessons here where the file has none, the playbook it had kept in `versions/`, its `version` the higher of the two) or
`both` (a new UUID beside it). A catalog or
built-in update replaces the playbook of the same origin, merging its playbook chapter by chapter (`makerUpdated`),
keeping its history, as a version of its own (the playbook it had and its files kept in `versions/`), writing the new
version's text to `PLAYBOOK.maker.md`,
and keeping an earlier copy's `SERIES.md` and `LESSONS.md` beside them, unread.

- Home, My playbooks: **Import a playbook…** asks first, Cancel the default: a playbook runs code in the preview and
  export, and its `PLAYBOOK.md` directs every agent. One of an id here asks again: **Update mine**, **Keep both** or
  Cancel. **Share…** asks what goes (House rules, lessons, the missing media from the example's film) and saves a `.omp`.
- `oms playbook pack <folder|name> [--out <file.omp>] [--rules] [--lessons] [--fill <film folder>]`, and `oms playbook import <file.omp> --yes [--update | --keep-both]`,
  which refuses without `--yes`, and a known id without one of the other two, and says why.

## In a film file

A film made from a playbook names it in its film file (ADR 0056): `packProject` adds `.oms/playbook.json` as `{ from,
id, name, version }`, and, where the person includes the playbook (*Save the film file* asks, with House rules and
lessons off by default; `oms pack --with-playbook [--rules] [--lessons]`), `.oms/playbook.omp`, `carriedPlaybook`'s
`packPlaybook` of it with its missing media filled from the film. Only a playbook of the person's own (`from: 'mine'`) is
carried; `carriedPlaybook` refuses the Studio's and the catalog's, and the Studio asks only for one of the person's own.
`FILM_FILE` lets exactly those two paths under `.oms/` through; `importProject` writes back `carriedOrigin`'s checked
fields only, and drops the `.omp` with a name that does not read. `settlePlaybook` (above) does the rest, and keeps the
`.omp` while the film waits, to ask again at its next opening.

## The catalog (`main/playbook-catalog.ts`)

`https://openmotion.studio/playbooks/index.json`: `{ playbooks: [{ id, version,
name, name_zh, summary, summary_zh, url, bytes, sha256, poster, minStudio, needs }] }`. It is read the same way
as the [model catalogue](model-services.md): a 15 s timeout per attempt, no redirects, refreshed after an hour,
nothing about the person sent. The last valid public listing is kept in `playbook-catalog.json` in the app's user data,
checked again on startup and refreshed on use. It lets people browse offline, not install without the download.
Discover keeps installed listings visible and opens the local copy by catalogue origin ID, not by its editable name.
The desktop ignores inherited test addresses. UI tests intercept the public request in an isolated profile. An entry is dropped if a path is not under `/playbooks/`,
it is over 24 MiB, or it has no SHA-256. A download is
read only up to its listed size and installed only if its size and digest match.

Home's playbooks page lists My playbooks and, under **Discover**, the built-in playbooks and the catalog's not yet in
My playbooks, each a card of its cover. Every one opens the same page: its example and what it is above, then tabs for
its playbook (its chapters on the left, a yellow dot on each changed since the last version, the chosen one edited in
place or shown as its changes line by line; under Lessons a card per lesson, a dot on those added or decided since, the newest first, its state, and the new ones
to promote into a rule or dismiss), the films made from it (each can
be opened, or give its cover),
its versions and its files. A built-in playbook's page has its playbook and files; a catalog playbook's, before it is
downloaded, only its poster, which comes from the site (the renderer's page policy allows it for `img-src` alone).
Using one downloads it into My playbooks first. A playbook in My playbooks whose source (the Studio's built-in, or the catalog) has a higher
version shows **Update to version N**. That names the chapters the person changed, which stay theirs, and the files
it replaces; every lesson stays.

The site's side is in `openmotionstudio-web`: `site/playbooks/`, `scripts/publish-playbook.mjs` and its
`docs/playbooks.md` (review, pack, publish).

# Templates

> **Status:** Current · **Updated:** 2026-12-11

How templates are built ([ADR 0047](../adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md),
[ADR 0048](../adr/0048-templates-travel-as-omt-from-openmotion-studios-catalog.md),
[ADR 0049](../adr/0049-a-templates-example-is-its-own-film.md),
[ADR 0050](../adr/0050-a-template-keeps-one-handbook-in-chapters.md)): where they live, the handbook,
what an agent is given, how lessons go back, how a template's example plays, how a template travels as a `.omt`, and how openmotion.studio's catalog is
read.

## On disk

A built-in template, `apps/desktop/resources/templates/<id>/`, read only:

```
template.json   { id, name, name_zh, summary, summary_zh, version, minStudio, needs, seconds, cover, leave }
HANDBOOK.md     its handbook: Brief, Structure, Craft, Checklist
cover.jpg       its cover, named by `cover` (a frame of its film, which `pnpm templates` takes)
files/          film.tsx, parts/, media/ (a licence beside each face and track), as a project starts
```

Every template carries its cover, `cover.jpg` beside its `template.json`, a JPEG, which travels in its `.omt`. One
saved from a project takes the project's `.oms/cover.jpg` (the Studio takes it first when the film has none yet). On
its page the person sets the cover of one of My templates from a frame of its example (drawn by the export's headless
Chrome, its long side 1280 px), from a film made from it, or from a picture they pick; carrying a film back takes the
film's when they ask, and a template with none takes it anyway. A cover set by the person on a copy of a built-in or
catalog template is marked `coverChosen: true` in its `template.json`: its maker's update keeps it, and a `.omt` never
carries the mark. `pnpm templates` exports each built-in template and takes its cover from the film at 1.5 s;
`scripts/template-covers.json` holds the hash of its `files/`, and `builtin-templates.test.ts` fails when they changed
without its cover being taken again. A change to `HANDBOOK.md` alone needs no new cover.

## The example

A template's page plays its example: its own `files/film.tsx`, built with the Studio's bundler (`buildFilmOnce`) into a
numbered folder under one `oms-example-*` folder in the system's temp, and served on Home's `oms-preview:` scheme
(`servePreview` with the workspace's `exampleDir` and `exampleOutput`), where the page plays it in a sandboxed frame as
the editor plays a film. A built-in template builds from a copy in that folder, since the bundler cannot read the app's
archive; a template in My templates builds in place and is never written. Only the newest example asked for is served,
and the folders of the one before it go; the whole folder goes with Home's session.

`exampleSource` decides what plays: the template's own film, unless its code names media it does not keep
(`missingMedia`) or it leaves folders to each film (`leave`), in which case the newest film in the library made from
it with all its media plays instead, and the page says so (naming what it leaves by folder); with no such film its own plays without the media, and the page names what it
lacks. A template whose own film does not build falls back to that film too. While a film is being carried back from
the page, the example plays that film.

**My templates**, `~/.oms/templates/<folder>/` (`OMS_TEMPLATES_DIR`): the same, plus `origin` (`{ from: builtin |
catalog | mine, id, version }`), `updated` and `history` in `template.json`; in `HANDBOOK.md` whatever the person and
their films' agents wrote, and their films' lessons; `HANDBOOK.previous.md`, the handbook before its last version (none
for a first version); and, for a copy of a built-in or catalog template, `HANDBOOK.maker.md`, its maker's text of the
version it has. A `template.json` with no `origin` is the person's own.

## The handbook (`main/handbook.ts`)

`HANDBOOK.md` sits at the root of a template's folder and of every project made from it. Its chapters are `## `
headings with fixed English names, shown translated: **Brief** (作品要求), **Structure** (结构), **Craft** (制作技巧),
**Checklist** (检查清单), **House rules** (我的规则) and **Lessons** (经验记录), where each film's agent adds an entry
`### YYYY-MM-DD — what was learned`, ending with `Suggested rule: …` where it should become a rule. A lesson is new
until the person decides on the template's page: a line `Status: promoted to <chapter>` or `Status: dismissed` goes
under its heading, and a promoted one's rule is a bullet at the end of the chapter they choose. Any other `## ` chapter
sits after Craft. No chapter has an owner: the person writes any of them on the page, and an agent in a film changes
one where the person asks or the film shows it is wrong. A heading inside fenced code is not a chapter.

`parseHandbook` and `writtenHandbook` read and write it, and the rest are what each step does with it:
`handbookPage` (the page's chapters, each with its text at the last version, and its lessons, with which changed
since), `writeChapter` and `decideLesson` (the page's edits), `changedChapters` and `makerUpdated` (an update from the
maker, chapter by chapter against `HANDBOOK.maker.md`: a chapter the person left is the new version's, one they changed
stays theirs, every lesson stays), `carriedBack` and `handbookChanges` (a film's chapters, and its new lessons added by
heading, states kept), and `handbookShare` (an agent's). `handbookIn(dir)` reads a folder's handbook, and where it has
`SERIES.md` or `LESSONS.md` and no handbook writes one from them, which stay: `SERIES.md`'s title the handbook's, the
rest under Craft a heading level down, each `## ` section of `LESSONS.md` a new lesson.

A project's `.oms/template.json` is `{ from, id, version, folder }`: a film only ever uses a template in My templates,
named by `folder`. An earlier release's `{ template, version }` is read as one of the person's own, in the folder of
that name.

## `main/templates.ts`

- `builtinTemplates()` and `listTemplates()` read both places; `templateSource` checks what the renderer names
  (`{ from: "builtin", id }` or `{ folder }`).
- `newFromTemplate(source, dir)` copies `files/` and the handbook, and writes the project's origin;
  `templateInWorkspace` makes the project in the default workspace. A built-in template is copied into My templates for
  its first film (keeping its version, with a line of history), and every film starts from that copy, so every film's
  lessons go to one place.
- `settleTemplate(dir)` runs when a project is imported or opened from the library (`main/index.ts`, which says what it
  did in a message box). A template the project names outside My templates is taken in and the project pointed at the
  copy: a built-in one, or a series an earlier release kept in `~/.oms/series/<name>/` (left where it is). One that is
  nowhere is dropped: `.oms/template.json` is removed and the project's own files stay. A film file (`.oms`) carries no
  `.oms/`, so an imported one names no template.
- `updateTemplate` carries a film back to its template in My templates: its handbook's chapters and new lessons and the
  files named, after writing the handbook it had to `HANDBOOK.previous.md`. The person's own template goes up a
  version; a copy keeps its maker's version and gains a line of history.
- `templateChanges` answers `{ template, lessons, chapters, files }`: how many lessons are new, and whether the other
  chapters changed.
- `templateTexts`, `writeTemplateChapter` and `decideTemplateLesson` read and write a handbook for the page.
- `saveTemplate` makes a project one of the person's own templates.

## What an agent is given (`film/film.ts`)

Under "# The template", within 6 KB (`handbookShare`): the handbook's title and chapters but Lessons, in its order,
each whole where it fits in what is left and otherwise by its headings, so a long Craft leaves the House rules after it
whole; then its new lessons, the newest first, whole while they fit, and the headings of the rest. Promoted and
dismissed lessons are not given. Every agent is told to add its lessons under `## Lessons`, and to change another
chapter where the person asks or the film shows its method is wrong, keeping the change to what the film showed.

## `.omt`

A gzipped ustar tar, packed the same way as a `.oms` (`tarOf` in `oms-file.ts`): `template.json` without `origin`,
`history`, `updated` and `coverChosen`, then `HANDBOOK.md` whole, lessons included, then `cover.jpg`,
then `files/` sorted; `packTemplate` refuses a template with no cover. It is at most 24 MiB
packed (`packTemplate` names the largest files when it is over), and at most 64 MiB and 2,000 files unpacked.

`installTemplate(bytes, from)` reads it as a film file is read (`unpackedFiles` with `TEMPLATE_FILE`'s bounds: plain
relative paths, regular files) and refuses anything but `template.json`, `HANDBOOK.md` (or an earlier Studio's
`SERIES.md`, read as `handbookIn` reads it), `cover.jpg` (a JPEG of at most 2 MiB) and `files/`, a file without a
handbook, `cover.jpg` or `files/film.tsx`, an id that is not
lower case letters, digits and hyphens, or a `minStudio` above the Studio's. It writes to a hidden folder and renames
it into place, so a refusal leaves nothing. An import is always a new template of the person's own. A catalog or
built-in update replaces the template of the same origin, merging its handbook chapter by chapter (`makerUpdated`),
keeping its history, writing the handbook it had to `HANDBOOK.previous.md` and the new version's to `HANDBOOK.maker.md`,
and keeping an earlier copy's `SERIES.md` and `LESSONS.md` beside them.

- Home, My templates: **Import a template…** asks first, Cancel the default: a template runs code in the preview and
  export, and its `HANDBOOK.md` directs every agent. **Share…** saves a `.omt`.
- `oms template pack <folder|name> [--out <file.omt>]`, and `oms template import <file.omt> --yes`, which refuses
  without `--yes` and says why.

## The catalog (`main/template-catalog.ts`)

`https://openmotion.studio/templates/index.json` (`OMS_TEMPLATES_INDEX` for a test): `{ templates: [{ id, version,
name, name_zh, summary, summary_zh, url, bytes, sha256, poster, minStudio, needs }] }`. It is read the same way
as the model catalogue: a 15 s timeout, no redirects, kept an hour, a failure kept 30 s, nothing about the person
sent. An entry is dropped if a path is not under `/templates/`, it is over 24 MiB, or it has no SHA-256. A download is
read only up to its listed size and installed only if its size and digest match.

Home's templates page lists My templates and, under **Discover**, the built-in templates and the catalog's not yet in
My templates, each a card of its cover. Every one opens the same page: its example and what it is above, then tabs for
its handbook (its chapters on the left, a yellow dot on each changed since the last version, the chosen one edited in
place or shown as its changes line by line; under Lessons a card per lesson, a dot on those added or decided since, the newest first, its state, those an agent is given marked, and the new ones
to promote into a rule or dismiss), the films made from it (each can
be opened, give its cover, or be carried back after the page lists what that writes: `filmChanges`, `carryFilmBack`),
its versions and its files. A built-in template's page has its handbook and files; a catalog template's, before it is
downloaded, only its poster, which comes from the site (the renderer's page policy allows it for `img-src` alone).
Using one downloads it into My templates first. A template in My templates whose source (the Studio's built-in, or the catalog) has a higher
version shows **Update to version N**. That names the chapters the person changed, which stay theirs, and the files
it replaces; every lesson stays.

The site's side is in `openmotionstudio-web`: `site/templates/`, `scripts/publish-template.mjs` and its
`docs/templates.md` (review, pack, publish).

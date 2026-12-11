# Templates

> **Status:** Current · **Updated:** 2026-12-11

How templates are built ([ADR 0047](../adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md),
[ADR 0048](../adr/0048-templates-travel-as-omt-from-openmotion-studios-catalog.md)): where they live, what an agent is
given, how lessons go back, how a template travels as a `.omt`, and how openmotion.studio's catalog is read.

## On disk

A built-in template, `apps/desktop/resources/templates/<id>/`, read only:

```
template.json   { id, name, name_zh, summary, summary_zh, version, minStudio, needs, seconds, cover, leave }
SERIES.md       its method and checklist (the maker's)
cover.jpg       its cover, named by `cover` (its film's poster frame, which `pnpm templates` takes)
files/          film.tsx, parts/, media/ (a licence beside each face and track), as a project starts
```

A template's cover is `cover.jpg` beside its `template.json`, a JPEG, and travels in its `.omt`. One saved from a
project takes the project's `.oms/cover.jpg`; one carried back to that has none takes the film's. `pnpm templates`
renders each from `files/`, and `manifest.json` in `src/renderer/src/templates/` holds the hash of its
`files/`: `builtin-templates.test.ts` fails when they changed without being rendered again. A change to `SERIES.md`
alone needs no new render.

**My templates**, `~/.oms/templates/<folder>/` (`OMS_TEMPLATES_DIR`): the same, plus `origin` (`{ from: builtin |
catalog | mine, id, version }`), `updated` and `history` in `template.json`, and the person's `LESSONS.md`. A
`template.json` with no `origin` is the person's own.

A project's `.oms/template.json` is `{ from, id, version, folder }`: a film only ever uses a template in My templates,
named by `folder`. An earlier release's `{ template, version }` is read as one of the person's own, in the folder of
that name.

## `main/templates.ts`

- `builtinTemplates()` and `listTemplates()` read both places; `templateSource` checks what the renderer names
  (`{ from: "builtin", id }` or `{ folder }`).
- `newFromTemplate(source, dir)` copies `files/`, `SERIES.md` and `LESSONS.md` (if any), and writes the project's origin;
  `templateInWorkspace` makes the project in the default workspace. A built-in template is copied into My templates for
  its first film (keeping its version, with a line of history), and every film starts from that copy, so every film's
  lessons go to one place.
- `settleTemplate(dir)` runs when a project is imported or opened from the library (`main/index.ts`, which says what it
  did in a message box). A template the project names outside My templates is taken in and the project pointed at the
  copy: a built-in one, or a series an earlier release kept in `~/.oms/series/<name>/` (left where it is). One that is
  nowhere is dropped: `.oms/template.json` is removed and the project's own files stay. A film file (`.oms`) carries no
  `.oms/`, so an imported one names no template.
- `updateTemplate` carries a film back to its template in My templates. It always writes `LESSONS.md` and the files named;
  `SERIES.md` only for the person's own template, whose version then goes up.
- `templateChanges` answers `{ template, lessons, series, seriesKept, files }`; `seriesKept` is a changed `SERIES.md`
  that will not go back, which the card and the toast name.
- `saveTemplate` makes a project one of the person's own templates.

## What an agent is given (`film/film.ts`)

Under "# The template": `SERIES.md` by its sections (`seriesShare`), then `LESSONS.md`'s `## YYYY-MM-DD — …` sections
newest first (`lessonsShare`), whole sections while they fit and the headings of the rest, each within 6 KB. For a
built-in or catalog template the agent is told to leave `SERIES.md` as it is and write what the film taught into
`LESSONS.md`; for the person's own it may change either.

## `.omt`

A gzipped ustar tar, packed the same way as a `.oms` (`tarOf` in `oms-file.ts`): `template.json` without `origin`,
`history` and `updated`, then `SERIES.md`, then `cover.jpg` where it has one, then `files/` sorted. It never holds `LESSONS.md`. It is at most 24 MiB
packed (`packTemplate` names the largest files when it is over), and at most 64 MiB and 2,000 files unpacked.

`installTemplate(bytes, from)` reads it as a film file is read (`unpackedFiles` with `TEMPLATE_FILE`'s bounds: plain
relative paths, regular files) and refuses anything but `template.json`, `SERIES.md`, `cover.jpg` (a JPEG of at most 2 MiB) and `files/`, an id that is not
lower case letters, digits and hyphens, or a `minStudio` above the Studio's. It writes to a hidden folder and renames
it into place, so a refusal leaves nothing. An import is always a new template of the person's own. A catalog or
built-in update replaces the template of the same origin, keeping its `LESSONS.md` and history.

- Home, My templates: **Import a template…** asks first, Cancel the default: a template runs code in the preview and
  export, and its `SERIES.md` directs every agent. **Share…** saves a `.omt`.
- `oms template pack <folder|name> [--out <file.omt>]`, and `oms template import <file.omt> --yes`, which refuses
  without `--yes` and says why.

## The catalog (`main/template-catalog.ts`)

`https://openmotion.studio/templates/index.json` (`OMS_TEMPLATES_INDEX` for a test): `{ templates: [{ id, version,
name, name_zh, summary, summary_zh, url, bytes, sha256, poster, preview, minStudio, needs }] }`. It is read the same way
as the model catalogue: a 15 s timeout, no redirects, kept an hour, a failure kept 30 s, nothing about the person
sent. An entry is dropped if a path is not under `/templates/`, it is over 24 MiB, or it has no SHA-256. A download is
read only up to its listed size and installed only if its size and digest match.

Home's templates page lists My templates, each opening a page of its own with its method and lessons (read and
written through `templateTexts` and `writeTemplateText`, which refuses a maker's `SERIES.md`), the films made from it
(the library reads each project's `.oms/template.json`) and its versions. Under **Discover** it lists the built-in
templates and the catalog's not yet in My templates. Their posters and previews come
from the site, which the renderer's page policy allows for `img-src` and `media-src` alone. Using one downloads it into
My templates first. A template in My templates whose source (the Studio's built-in, or the catalog) has a higher
version shows **Update to version N**. That lists the files it replaces, and keeps `LESSONS.md`.

The site's side is in `openmotionstudio-web`: `site/templates/`, `scripts/publish-template.mjs` and its
`docs/templates.md` (review, pack, publish).

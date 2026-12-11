# Templates

> **Status:** Plan · **Updated:** 2026-12-10

How ADR [0047](../adr/0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md) and
[0048](../adr/0048-templates-travel-as-omt-from-openmotion-studios-catalog.md) are built, in this repository and in
`openmotionstudio-web`: three slices, each one working end to end before the next starts.

| Slice | Repository | What works at its end |
| --- | --- | --- |
| 1. One kind of template | Studio, `oms` | Every built-in film starts with a `SERIES.md`; lessons go to `LESSONS.md` and back to My templates |
| 2. `.omt` | Studio, `oms` | A template is shared as one file and imported, after a warning |
| 3. The catalog | Studio, site | Templates listed on openmotion.studio are downloaded, checked, installed and updated |

Slice 3 needs an `oms` release with `oms template pack` (slice 2) before the site's publishing script can run it.

## Slice 1: one kind of template

### On disk

A built-in template, `apps/desktop/resources/templates/<id>/`:

```
template.json   { id, name, name_zh, summary, summary_zh, version, minStudio, needs, seconds, leave }
SERIES.md       its method and checklist
files/          film.tsx, parts/, media/ (with media/credits.json), as a project starts
```

The six templates' `film.tsx` and `media/` move under `files/`. Each gains a `SERIES.md` and a `media/credits.json` that
lists every file its `*-licence.txt` covers today. `render-templates.mjs` renders from `files/`; its folder hash, and
the test that compares it, take the whole folder, so a changed `SERIES.md` also asks for `pnpm templates`.

My templates, `~/.oms/templates/<folder>/` (`OMS_TEMPLATES_DIR`): the same, plus `origin`, `updated`, `history` in
`template.json` and the person's `LESSONS.md`. A `template.json` with no `origin` is read as `{ from: "mine", id:
<folder> }`: a folder moved by hand from `~/.oms/series/` works without any other change.

A project's `.oms/template.json` becomes `{ from, id, version, folder? }`: `folder` is set once the template is in My
templates. A project with the old `{ template, version }` is read as `{ from: "mine", folder: template }`.

### `main/templates.ts`

- `seriesLibrary` and `OMS_SERIES_DIR` go; `templateLibrary()` reads `OMS_TEMPLATES_DIR` or `~/.oms/templates`.
- `Template` gains `id`, `origin`, `minStudio`, `needs`, `name_zh`, `summary_zh`; `builtinTemplates()` reads
  `resources/templates/*/template.json`. `examples.ts` and `EXAMPLES` are deleted.
- `newFromTemplate(source, dir)`, where `source` is `{ from: "builtin", id }` or `{ folder }`: copies `files/`,
  `SERIES.md` and `LESSONS.md` (if any), and writes the project's origin. `openExample` and `episodeInWorkspace` become
  one `templateInWorkspace(workspace, source)`.
- `updateTemplate` (carrying back):
  - a project whose origin has no `folder` first copies the built-in template into My templates (`materialise`), then
    records the folder in the project;
  - it writes `LESSONS.md` and the files named, always;
  - it writes `SERIES.md` only for `from: "mine"`;
  - for `mine` the version goes up as today; for `builtin` and `catalog` the version stays the maker's, and the history
    gains a line.
- `templateChanges` answers `{ template, lessons, series, seriesKept, files }`: `seriesKept` is a changed `SERIES.md` that
  will not be carried back, which the card and the toast name.
- `templateNeeds(template)` answers what is missing: `voice` when no voice service is set up, `mcp:<name>` when no MCP
  server has that name. `tooNew` when `minStudio` is above `app.getVersion()` (and `oms`'s own version).

### What an agent is given (`film/film.ts`)

`seriesSection` becomes `templateSection`: `SERIES.md` by its sections, then `LESSONS.md` by its `## YYYY-MM-DD — …`
sections newest first, both within `SERIES_MD_CHARS` (6 KB), then the headings of what did not fit. Its words change:
add each lesson at the end of `LESSONS.md` as one dated section; change `SERIES.md` only in a template of the person's
own; offer `update_template` when the episode is done. `update_template`'s description in `agent/tools.ts` says the same.
The inventory (`film/series.ts`) is unchanged.

### IPC (`shared/api.ts`, `preload`, `workspace.ts`)

| Before | After |
| --- | --- |
| `examples`, `seriesTemplates` | `templates(): TemplateEntry[]`: built-in and My templates, each with `from`, `id`, `folder?`, `name`, `summary`, `version`, `seconds?`, `missing`, `tooNew` |
| `openExample(id)`, `newEpisode(slug)` | `newFromTemplate(source)` |
| `seriesStatus`, `saveSeriesTemplate`, `updateSeriesTemplate` | `templateStatus`, `saveTemplate`, `updateTemplate` |

The main process checks `source`: a built-in id it ships, or a folder name `listTemplates` returned. A name and a
summary are content: the renderer picks `name` or `name_zh` by the language, and never sends them through `t()`.

### Interface

- Home's templates page: **Built in** (the cards and previews it has today) and **My templates** (name, version,
  updated, last history line, New episode). A template with `missing` shows what it needs on its card; one `tooNew` is
  shown, disabled, with "Needs OpenMotionStudio {0} or later".
- "Example" leaves every string; `translations.ts` loses the six examples' names and lines (now in `template.json`) and
  gains the new labels.
- The export menu's Save as template and Update template keep their place; the update card names `LESSONS.md` and, when
  `seriesKept`, says the changes to `SERIES.md` stay in this episode.

### `oms`

`oms template list | new | save | update` read My templates and the built-in ones. `build-cli.mjs` copies
`resources/templates/` into `dist/resources/templates/` (about 3 MB), so `oms template new kinetic <folder>` works
outside the Studio.

### Tests

- `templates.test.ts`: a built-in start writes no folder in My templates; the first carry-back copies it there;
  `SERIES.md` is not carried back for `builtin`/`catalog` and is for `mine`; `LESSONS.md` is; an old project record and
  a `template.json` with no origin are read as `mine`.
- `film.test.ts`: `templateSection` within 6 KB, `LESSONS.md` newest first, headings of the rest.
- `examples.test.ts` builds every built-in template from `files/`.
- The IPC surface test, and `i18n.test.ts` for the new labels.

### Docs and changelog

`architecture.md` (the series template paragraph), `creator-workflow.md` (examples), this document's slice; a changelog
entry with **Breaking:** `~/.oms/series/` is no longer read, and **Upgrade:** move a folder into `~/.oms/templates/`,
and move its lessons from `SERIES.md` into `LESSONS.md` by hand.

## Slice 2: `.omt`

### Packing and reading (`main/oms-file.ts`)

The tar writer and reader already there are given their bounds and required file as arguments instead of being copied:
`packFiles(dir, paths)` and `unpackedFiles(bytes, { most, files, requires })`. `.oms` keeps 1 GB, 20,000 files and
`film.tsx`; `.omt` is 24 MiB packed, 64 MiB unpacked, 2,000 files, and requires `template.json` and `SERIES.md`.

`packTemplate(folder)` in `templates.ts` writes `template.json` without `origin` and `history`, `SERIES.md` and `files/`,
never `LESSONS.md`, and refuses a result over 24 MiB, naming its largest files.

`installTemplate(bytes, origin)`:
1. unpack with the checks of an import (relative plain paths, regular files only, nothing under `.oms/`);
2. read `template.json` (id matching `^[a-z0-9]+(-[a-z0-9]+)*$`, the fields of slice 1) and refuse it if `tooNew`;
3. if My templates has a template with the same `from` and `id`, update it: replace `SERIES.md` and `files/`, keep
   `LESSONS.md` and `history`, set `origin.version`;
4. otherwise write it whole to `.<id>-<pid>` and rename it to the next free folder name.

A failure leaves no folder behind, and the template it would update is unchanged.

### Importing and sharing

- `importTemplate()`: the main process opens the file dialog for `.omt`, then a warning (`dialog.showMessageBox`,
  Cancel by default): the template's code runs in the preview and the export, and its `SERIES.md` is given to every
  agent at every turn, where it can direct the shell, MCP servers and coding agent. On Continue it installs it as
  `{ from: "mine" }`.
- `shareTemplate(folder)`: a save dialog, then `packTemplate`. On My templates' cards, Share and Import.
- `oms template pack <folder|id> [--out <file.omt>]` and `oms template import <file.omt> --yes`, which prints the same
  warning and needs `--yes`.

### Tests

Pack twice gives the same bytes; `LESSONS.md` and `history` never enter; a path out, a link, a missing `SERIES.md`, an
oversized file and a `minStudio` too new are refused with no folder left; an install over the same origin keeps
`LESSONS.md`.

## Slice 3: the catalog

### On openmotion.studio (`openmotionstudio-web`)

**Sources.** A catalog template's source is `templates/<id>/` at the repository's root (outside `site/`, so it is not
served): its `template.json`, `SERIES.md`, `files/`, and `catalog.json` for what only the site needs, the preview
moments as in `docs/examples/<name>.json`. A template the Studio also ships keeps its source in the Studio's
`resources/templates/` and is published from there with `--from`.

**What is served**, under `site/templates/`:

```
index.json                 the catalog
<id>-<version>.omt         one file per version, never changed once written
<id>.webp                  its poster, linked with ?v=<version>
<id>.mp4                   its preview, linked with ?v=<version>
```

`index.json` is the shape of ADR 0048: `{ templates: [{ id, version, name, name_zh, summary, summary_zh, url, bytes,
sha256, poster, preview, minStudio, needs }] }`, sorted by id. The previous version's `.omt` is removed when a new one
is published; a Studio holding an old index for five minutes gets a 404 and reads the index again.

**`site/worker.js`.** Every request already reaches the Worker first (`run_worker_first`). Beside the `.oms` branch:
- `/\.omt$/` is answered as `.oms` is (`asFilmFile`): `application/octet-stream`, `content-disposition: attachment`,
  `x-content-type-options: nosniff`, an HTML or JSON fallback refused, and `cache-control: public, max-age=31536000,
  immutable`, since a version's file never changes;
- `/templates/index.json` gets `content-type: application/json; charset=utf-8` and `cache-control: public, max-age=300`,
  as `/api/models` does;
- the posters and previews are served as the examples' are (`.mp4` with its byte ranges).

No CORS headers are needed: the Studio's main process reads the index and the files, and the renderer shows the
pictures and videos as `<img>` and `<video>` without reading their bytes.

**`scripts/publish-template.mjs <templates/<id>> [--from <folder>]`**, beside `publish-example.mjs`, sharing
`scripts/example/` for the poster and preview (`makePreview`: a WebP still, a 960×540 sped-up silent preview):
1. reads and checks `template.json` and `catalog.json` (as `metadata.mjs` checks an example's);
2. checks every file under `files/media/` but a licence text is in `files/media/credits.json`;
3. takes the version from `template.json` and refuses one not above the index's: the maker raises it, never the script;
4. `oms template pack` (`OMS` or `npx -y @motionhub/oms`) to `site/templates/<id>-<version>.omt`, refused over 24 MiB;
5. makes a project from the template in a temporary folder with `oms template new`, renders it with `oms render`, and
   takes the poster and preview from that film;
6. computes `bytes` and `sha256`, writes the entry into `index.json` (through a `.tmp` and a rename) and removes the
   previous version's `.omt`.

**Tests** (`tests/published-templates.test.mjs`): every entry's fields, its files exist under `site/templates/`, the
`bytes` and SHA-256 match the file, every `?v=` is the entry's version, every file under 24 MiB (already asserted for
`site/`), no `.omt` without an entry. `tests/worker.test.mjs` gains the `.omt` and `index.json` headers. The site's
workflow gains `npm test` before `wrangler deploy`, which runs no test today.

**Review** (`docs/templates.md`, beside `docs/examples.md`): a template is published on a branch; a person makes a film
from it in the Studio, watches it with sound, and reads `SERIES.md` for anything an agent should not be told to do
(fetch, run, send) before they merge. A person merges; a merge to `main` touching `site/` deploys.

### In the Studio

- `main/template-catalog.ts`, after `models/catalogue.ts`: `TEMPLATES_INDEX` (`OMS_TEMPLATES_INDEX` or
  `https://openmotion.studio/templates/index.json`), read with a 15 s timeout and `redirect: "error"`, kept an hour, a
  failure kept 30 seconds. An entry is kept only if its `url`, `poster` and `preview` are paths under `/templates/`, its
  `bytes` at most 24 MiB and its `sha256` 64 hex; the main process makes them absolute on `https://openmotion.studio`.
- `downloadTemplate(id)`: fetches the entry's `.omt`, stops past `bytes`, compares the SHA-256, and calls
  `installTemplate(bytes, { from: "catalog", id, version })`. Nothing about the person is sent.
- `templates()` gains the catalog's entries not in My templates (`from: "catalog"`, `poster`, `preview`), and marks a
  template in My templates `update` when the catalog, or the built-in template of its id, has a higher version.
- `templateUpdate(folder)` answers the files an update replaces; `updateFromSource(folder)` makes it, from the
  download or from `resources/templates/`.
- Renderer: `index.html`'s policy adds `https://openmotion.studio` to `img-src` and `media-src`, and
  `page-policy.test.ts` pins it; the templates page gains **From openmotion.studio**, its cards playing the site's
  preview on hover as the built-in ones play theirs, and an offline line when the catalog could not be read. Update
  asks with the list of replaced files first.
- `architecture.md` and `CLAUDE.md`: the renderer's one network exception becomes motionhub.dev's posters and
  openmotion.studio's template posters and previews.

### Tests

`template-catalog.test.ts` with a fake fetch: an entry pointing off the site, too large or without a digest is dropped;
a download of the wrong size or digest installs nothing; a failure is said and kept 30 seconds; an update keeps
`LESSONS.md`.

## Open questions

- A built-in template and a catalog template of the same id: the Studio offers whichever version is higher. Should a
  built-in template be published to the catalog at all, or only ship with the Studio?
- `.omt` previous versions are removed from the site; a person who wants an older version keeps their own `.omt`.

# 47. Templates are built in, mine, or from openmotion.studio

> **Status:** Proposed · **Date:** 2026-12-10

Where the templates a film starts from come from, how they travel, and how a template keeps both its maker's method and
the person's own lessons. It widens [0046](0046-a-series-template-carries-its-episodes-lessons.md): the bundled starting
films and the series templates become one thing, a template, and templates can be had from openmotion.studio.

## Decision

- **One kind of template.** The bundled starting films (kinetic, explainer, data and the rest, `examples.ts`) become
  templates like a series': `template.json`, `SERIES.md` and `files/`. Each gains a `SERIES.md` with its method and
  checklist. The word "example" leaves the interface.
- **Two places on the computer.**
  - **Built-in** templates ship in the Studio's `resources/templates/`, read-only, and work offline. They change only
    with a release of the Studio.
  - **My templates** are in `~/.oms/templates/<id>/` (`OMS_TEMPLATES_DIR` elsewhere), shared by the Studio and `oms`. It
    is the only place a template is written. The series library of 0046, `~/.oms/series/`, moves there once, its
    templates marked as the person's own.
- **A template in My templates comes from one of three places**, recorded in its `template.json`:
  ```json
  { "origin": { "from": "builtin" | "catalog" | "mine", "id": "data-story", "version": 2 } }
  ```
  - copied from a built-in template;
  - downloaded from openmotion.studio's catalog;
  - saved by the person from a project (`mine`), as in 0046, or imported from a `.omt` file.

  Starting a film from a built-in template copies it into My templates first, so an episode's lessons have a template to
  go back to.
- **`.omt` (OpenMotion template) is how a template travels.** It is a template's folder packed as a `.oms` project is
  ([0019](0019-a-film-travels-as-one-oms-file.md)): a gzipped ustar tar with fixed owner, mode and time, so the same template
  always gives the same bytes and its digest can be checked. It holds `template.json`, `SERIES.md`, `files/` and
  `media/credits.json` for its media. A template is kept unpacked on the computer, where it is read every turn and
  written at every update; `.omt` is only for downloading, importing and sharing. **A `.omt` is at most 100 MB.**
- **`template.json` says what a template needs**: its id, name and summary in English and Chinese, version, the oldest
  Studio it runs in (`minStudio`), and what it uses beyond the Studio (`needs`: a voice service, an MCP server by name).
  The Studio shows what is missing before an episode starts, and refuses a template newer than itself.
- **openmotion.studio keeps a static catalog.** `openmotion.studio/templates/index.json` lists each template:
  ```json
  { "templates": [{
    "id": "data-story", "version": 2,
    "name": "Data story", "name_zh": "数据故事", "summary": "…", "summary_zh": "…",
    "url": "/templates/data-story-2.omt", "bytes": 3145728, "sha256": "…",
    "poster": "/templates/data-story.webp?v=2", "preview": "/templates/data-story.mp4?v=2",
    "minStudio": "0.15.0", "needs": ["voice"]
  }]}
  ```
  The index, posters and previews are the site's static files. A `.omt` larger than the site's 24 MiB a file is kept in
  an R2 bucket the site's Worker serves at the same path, so every template has one address however large. The Studio
  reads the catalog only from openmotion.studio, checks a download's size and SHA-256 against the index before it
  unpacks it, and unpacks it as it imports a `.oms`: no path out of the folder, no link.
- **A template's method and the person's lessons are two files.**
  - `SERIES.md` is the template's method and checklist, kept by its maker.
  - `LESSONS.md` is what the person's episodes learned, kept by them.

  Every agent is given both, `SERIES.md` first. An episode adds its lessons to `LESSONS.md`, and carrying an episode back
  (0046) writes `LESSONS.md` and the files named. For a template whose origin is `builtin` or `catalog`, `SERIES.md` is
  the maker's: an episode does not change it. For one of the person's own (`mine`), both are theirs.
- **A newer version is offered, never forced.** When the catalog, or a new Studio's built-in templates, has a higher
  version of a template the person has, the Templates page offers to update it. An update replaces `SERIES.md` and the
  template's files, and keeps `LESSONS.md`. An episode made earlier keeps what it started from.
- **A template holds code.** One from openmotion.studio was reviewed before it was published. Importing a `.omt` from
  anywhere else first tells the person that it holds code the Studio will run in its preview and export, and asks.
- **Publishing is the site's.** `openmotionstudio-web` gets `scripts/publish-template.mjs`, beside `publish-example.mjs`:
  it packs the template with `oms template pack`, renders its poster and preview, checks every media file has its credit,
  and writes its entry in the index. A person watches the preview and reads `SERIES.md` before it is merged, as for an
  example.

## Reason

The Studio had two things called a template: bundled films copied once and forgotten, and series templates that learn
from each episode. The first gave an agent files without the method behind them; the second lived on one machine, with
no way to have one someone else made. One kind, carried in one file and listed on the Studio's own site, gives every
film a method to start from and lets new ones arrive without a release.

A static catalog on openmotion.studio needs no new service: the site already serves the model list the Studio reads
([0044](0044-a-model-services-models-come-from-openmotion-studio.md)). Splitting the method from the lessons is what
lets a maker improve a template without overwriting what a person learned with it.

## Cost

- The bundled films each need a `SERIES.md` written before they become templates.
- The series library moves from `~/.oms/series/` to `~/.oms/templates/`. An older `oms` does not find templates saved by
  a newer one.
- A large `.omt` is served from R2, not from the site's static files: the site's deploy gains a bucket and a step.
- Two files of instructions instead of one take more of each turn: `LESSONS.md` is given within the same 6 KB as
  `SERIES.md`, its newest lessons first.
- A template the person changed in place of `LESSONS.md` (its `SERIES.md`, a file) is replaced at an update. The update
  says which files it replaces before it is made.

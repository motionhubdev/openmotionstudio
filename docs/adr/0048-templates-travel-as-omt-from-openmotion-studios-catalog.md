# 48. Templates travel as .omt from openmotion.studio's catalog

> **Status:** Superseded by [0052](0052-templates-become-playbooks-each-with-an-id-of-its-own.md) for the names of the file and the catalog · **Date:** 2026-12-10

How a template ([0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md)) reaches a computer other
than the one it was made on, and which templates the Studio trusts.

## Decision

- **The Studio's templates are built in or from openmotion.studio.** Both are the project's and are reviewed before
  they ship: a person watches the preview and reads `SERIES.md` before a template is merged, as for an example. A
  template from anywhere else is the person's own choice and is imported as one (below).
- **`.omt` (OpenMotion template) is how a template travels.** It is a template's folder packed as a `.oms` project is
  ([0019](0019-a-film-travels-as-one-oms-file.md)): a gzipped ustar tar with fixed owner, mode and time, so the same
  template always gives the same bytes and its digest can be checked. It holds `template.json`, `SERIES.md` and
  `files/`, with the credits of its media in `files/media/credits.json`. It leaves out the person's: `LESSONS.md`, and
  the history of `template.json`, which names their projects. A template is kept unpacked on the computer, where it is
  read every turn; `.omt` is only for downloading, importing and sharing. `oms template pack <folder> [--out <file>]`
  writes one.
- **A `.omt` is at most 24 MiB**, the size of one of the site's static files. A template that needs more footage than
  that leaves it to the episode (0046 already leaves every file over 20 MB out). Serving larger ones, from a bucket, is
  decided when a template needs it.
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
  The index, the `.omt` files, posters and previews are the site's static files.
- **The main process downloads.** It reads the catalog only from openmotion.studio, sends nothing about the person (as
  in [0044](0044-a-model-services-models-come-from-openmotion-studio.md)), checks a download's size and SHA-256 against
  the index before it unpacks it, and unpacks it into My templates with the checks of a `.oms` import: every path
  relative and plain, only regular files, no link. A template refused, or a download failing part way, leaves no folder
  behind.
- **The renderer shows the catalog's posters and previews itself.** The renderer's page policy lets
  `https://openmotion.studio` into `img-src` and `media-src`, beside motionhub.dev's posters: the architecture's one
  network exception for the renderer becomes two. Nothing else of the site is reached from the renderer.
- **Importing a `.omt` from elsewhere asks first.** Before a byte reaches the disk, the Studio tells the person that a
  template is not only files: its code runs in the preview and the export, and its `SERIES.md` is given to every agent
  at every turn, where it can direct the agent's shell, MCP servers and coding agent. It is imported only if they go on,
  as one of their own (`mine`).
- **Publishing is the site's.** `openmotionstudio-web` gets `scripts/publish-template.mjs`, beside
  `publish-example.mjs`: it packs the template with `oms template pack`, renders its poster and preview, checks every
  media file has its credit, refuses one over 24 MiB, and writes its entry in the index.

## Reason

0046's library lived on one machine, with no way to have a template someone else made. One file, packed the way a film
already is, carries a template anywhere; a static catalog on the site that already serves the model list needs no new
service, and lets new templates arrive without a release.

A template's `SERIES.md` is instructions an agent follows, and the agent can run commands; the preview's sandbox
(0004) bounds the code, but nothing bounds instructions. So the Studio offers only templates the project reviewed,
and a file from elsewhere is the person's decision, made knowing that.

Showing posters and previews from the renderer, as Home does with motionhub.dev's, keeps the main process out of
serving pictures for a page.

## Cost

- The catalog needs the network; built-in templates and those in My templates work offline.
- The SHA-256 comes from the same site as the file: it catches a broken download, not a compromised site. Whoever
  controls openmotion.studio can hand every Studio a template whose `SERIES.md` its agent will follow.
- The renderer reaches a second site, for pictures and video only.
- A template with more than 24 MiB of its own media cannot be published until serving larger files is decided.
- Sharing a template does not share its lessons: the person who receives it starts its `LESSONS.md` empty.
- The catalog's publishing script and its files are in a second repository, deployed with the site.

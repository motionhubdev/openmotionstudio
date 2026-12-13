# 47. A template keeps its maker's method and the person's lessons

> **Status:** Superseded by [0052](0052-templates-become-playbooks-each-with-an-id-of-its-own.md) for the names of its files, and by [0053](0053-every-film-reads-its-playbook-where-it-lives.md) for a project's copy and carrying it back · **Date:** 2026-12-10

What a template is, where it lives on the computer, and how it keeps both its maker's method and what the person's
episodes learned. It supersedes [0046](0046-a-series-template-carries-its-episodes-lessons.md) for where templates live
and who writes `SERIES.md`; how templates travel and where new ones come from is
[0048](0048-templates-travel-as-omt-from-openmotion-studios-catalog.md).

## Decision

- **One kind of template.** The bundled starting films (kinetic, explainer, data and the rest, `examples.ts`) become
  templates like a series': `template.json`, `SERIES.md` and `files/`. Each gains a `SERIES.md` with its method and
  checklist. The word "example" leaves the interface.
- **A template comes from one of three places**, recorded in its `template.json`:
  ```json
  { "origin": { "from": "builtin" | "catalog" | "mine", "id": "data-story", "version": 2 } }
  ```
  `builtin` ships with the Studio, `catalog` was downloaded from openmotion.studio (0048), and `mine` the person saved
  from a project (as in 0046) or imported from a file. The ids of `builtin` and `catalog` templates are one namespace,
  kept by the project, and each id has one line of versions wherever it is had.
- **Two places on the computer.**
  - **Built-in** templates are in the Studio's `resources/templates/`, read-only, and work offline. They change only
    with a release of the Studio.
  - **My templates** are in `~/.oms/templates/<folder>/` (`OMS_TEMPLATES_DIR` elsewhere), shared by the Studio and
    `oms`. It is the only place a template is written. A template there is matched to its source by `origin`, never by
    its folder's name: a `mine` template takes a free folder name, and a download whose id is already a folder's name
    takes the next free one (`data-story-2`).
  - `~/.oms/series/` (0046) is not read. OpenMotionStudio is early and carries no history: the folders stay where they
    are, and the changelog says how to move one into My templates by hand.
- **A built-in template is copied only when it has something to keep.** Starting a film from one makes the project
  straight from `resources/templates/` and records `{ from: "builtin", id, version }` in the project's
  `.oms/template.json`. The first time an episode is carried back, the template is copied into My templates with that
  origin, and the lessons go there. My templates holds only what the person downloaded, saved or taught.
- **A template's method and the person's lessons are two files.**
  - `SERIES.md` is the template's method and checklist, kept by its maker.
  - `LESSONS.md` is what the person's episodes learned. Each lesson is a section, `## YYYY-MM-DD — <what was learned>`,
    added at the end.

  Both sit at the root of an episode's project. Every agent is given both, `SERIES.md` first, within the same 6 KB of
  0046: `SERIES.md` by its sections, then `LESSONS.md` newest section first, and the headings of what did not fit. An
  episode adds its lessons to `LESSONS.md`. Carrying an episode back (0046) writes `LESSONS.md` and the files named.
  For a `builtin` or `catalog` template, `SERIES.md` is the maker's and is never carried back: if the episode changed
  it, the card says so and that those changes stay in the episode. For a `mine` template, both files are the person's
  and both are carried back.
- **`template.json` says what a template needs**: its id, its name and summary in English and Chinese, its version,
  the oldest Studio it runs in (`minStudio`), and `needs`, a list of:
  - `"voice"`: a voice service set up in Settings;
  - `"mcp:<name>"`: an MCP server the person added under that name.

  The Studio shows what is missing before an episode starts, and refuses a template whose `minStudio` is newer than
  itself.
- **A newer version is offered, never forced.** When a new Studio's built-in templates, or the catalog, has a higher
  version of a template in My templates (matched by `origin.id`), the Templates page offers to update it. The offer
  names the files it replaces first. An update replaces `SERIES.md` and the template's files, keeps `LESSONS.md`, and
  sets `origin.version`. An episode made earlier keeps what it started from.
- **Kept from 0046**: what a template keeps and leaves out, the episode's record of its template, carrying back only
  with the person's approval, the inventory of what the series already has, the offer at the end of a turn, and no
  merge.

## Reason

The Studio had two things called a template: bundled films copied once and forgotten, and series templates that learn
from each episode. The first gave an agent files without the method behind them; the second mixed the method and the
lessons in one file, so a better method from its maker would overwrite what the person learned. One kind, with the
method and the lessons apart, gives every film a method to start from and lets either side improve without losing the
other's.

Copying a built-in template only when it is taught keeps My templates to what the person chose, and keeps a new
release's built-in templates from turning into update offers for templates nobody kept.

## Cost

- The bundled films each need a `SERIES.md` written before they become templates.
- Templates saved under `~/.oms/series/` are no longer found by the Studio or a newer `oms`; an older `oms` does not
  find templates in `~/.oms/templates/`.
- Two files of instructions share the 6 KB `SERIES.md` had alone: a long method leaves less room for lessons.
- A change the person made to a `builtin` or `catalog` template's `SERIES.md` or files is replaced at an update; only
  `LESSONS.md` is kept. A method of their own is had by saving the episode as a `mine` template.
- Built-in and catalog templates share one namespace of ids, which the project has to keep apart by hand.

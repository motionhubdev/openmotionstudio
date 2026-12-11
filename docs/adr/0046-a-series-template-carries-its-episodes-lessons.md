# 46. A series template carries its episodes' lessons

> **Status:** Superseded by [0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md) for where templates live and who writes `SERIES.md` · **Date:** 2026-12-10

How a film made again and again, an episode at a time (a weekly show, a product update), starts each episode from what
the last one learned.

## Decision

- **A template is a folder in the person's series library**, `~/.oms/series/<slug>/` (`OMS_SERIES_DIR` elsewhere),
  shared by the Studio and `oms`. It holds `template.json` (name, description, version, history), `SERIES.md` and
  `files/`, the project files an episode starts from.
- **What a template keeps** is what every episode shares. It keeps `film.tsx`, `parts/`, components and shared media.
  It leaves out:
  - the Studio's state, dot-folders, voices, builds and dependencies;
  - renders at the root, and the episode's brief (`film.md`);
  - any file over 20 MB, which is an episode's own footage;
  - the folders the person names when saving it (`--leave media/clips`), kept in `template.json` and left out at every
    update too: an episode's own footage, however small its files.
- **`SERIES.md` is the series' method, checklist and lessons.** It sits at the root of every episode's project. The
  Studio gives it to every agent, built-in or the person's own, before the project's `AGENTS.md`, since no agent reads it
  by itself. It is the person's file, written in plain Markdown, and the agent adds an episode's lessons to it.
- **An episode records its template** and the version it started from in `.oms/template.json`.
- **Carrying an episode back is the person's decision.** The update writes the project's `SERIES.md` and the files
  named into the template, raises its version, and adds a line to its history. It is made:
  - by the person, from the export menu or with `oms template update`;
  - or by the agent's `update_template`, which puts a card to the person and changes nothing until they approve it.
- **An episode's agent is told what the series already has**, read from the project each time and never kept in
  `SERIES.md`, which would drift from it: the media its code names that the episode lacks (first, since a new episode
  does not build until they are replaced), the logos in `media/brand/`, the media folders, and the scenes and pieces
  with the comment above each. A logo drawn from outside `media/brand/` is a warning in an episode's check, and saving
  a template names the media its code imports that it does not keep.
- **A long `SERIES.md` is given by its sections**: up to 6 KB, cut where a section starts, and the headings of the
  rest, which the agent reads from the file when its work comes to them.
- **The lessons are offered back.** When a turn ends with the episode's `SERIES.md` ahead of the template, the Studio
  offers, once a visit, to update the template.
- **No merge.** An update replaces the template's copy of each file named. A later episode does not change an episode
  made earlier.

## Reason

Making AwesomeBuilders Weekly, every episode relearned what the last one had found: the loudness to export at, which
clips loop badly, the order of the checks. The lessons lived in a playbook outside the project, which the agent never
saw unless it was pasted in. A template that is only files keeps the look but forgets the method; a playbook kept
apart from the files drifts from them.

## Cost

- A template is a copy, not a link: an improvement made in an episode reaches the template only when it is carried back,
  and reaches no episode already made.
- `SERIES.md` takes up to 6 KB of every turn's instructions in an episode's project, and the inventory up to 3 KB.
- The library is on one machine. Sharing a series means sharing the folder (or a project made from it, saved again as a
  template).

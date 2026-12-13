# 52. Templates become playbooks, each with an id of its own

> **Status:** Superseded by [0056](0056-a-film-file-carries-its-playbook-by-id.md) for importing a `.omp` of the person's own · **Date:** 2026-12-12

What the Studio calls a template from now on, the names of its files, how one is told apart from another, and how it
says what its films need. It supersedes the names of [0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md),
[0048](0048-templates-travel-as-omt-from-openmotion-studios-catalog.md) and
[0050](0050-a-template-keeps-one-handbook-in-chapters.md); everything else in them stands. How a film reads its
playbook and how a change to one is kept are [the playbooks plan](../tech/playbooks.md)'s later slices.

## Decision

- **A template is a playbook** (制作手册): how a kind of film is made, which every film made from it follows. Every
  name moves with it, with no reader of the old ones:

  | Was | Is |
  |---|---|
  | `~/.oms/templates/` (`OMS_TEMPLATES_DIR`) | `~/.oms/playbooks/` (`OMS_PLAYBOOKS_DIR`) |
  | `template.json` | `playbook.json` |
  | `HANDBOOK.md`, `HANDBOOK.maker.md`, `HANDBOOK.previous.md` | `PLAYBOOK.md`, `PLAYBOOK.maker.md`, `PLAYBOOK.previous.md` |
  | `.oms/template.json` in a project | `.oms/playbook.json` |
  | a `.omt` file | a `.omp` file |
  | `openmotion.studio/templates/index.json` (`OMS_TEMPLATES_INDEX`) | `openmotion.studio/playbooks/index.json` (`OMS_PLAYBOOKS_INDEX`) |
  | `oms template …` | `oms playbook …` |

  An earlier Studio's `SERIES.md` and `LESSONS.md` ([0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md)),
  a series in `~/.oms/series/` ([0046](0046-a-series-template-carries-its-episodes-lessons.md)) and a project record
  `{ playbook, version }` are no longer read either: 0050's "old files are read" ends here.

- **A playbook of the person's own has a UUID for its id,** made when it is saved, or imported from a `.omp` as a new
  one. Its folder in `~/.oms/playbooks/` is named for its name, and is only where it
  sits on this computer. A built-in or catalog playbook's id is its maker's: lower case, digits and hyphens, one
  namespace the project keeps. A project's `.oms/playbook.json` keeps the playbook's name beside its id, to name one
  that is gone.
- **`needs` says what the films use beyond the Studio, and why:** a list of
  `{ kind: 'voice' | 'mcp' | 'app', provider?, id?, why }`, at most 20. `provider` (a voice service, as `minimax`) and
  `id` (an MCP server's catalogue id or name, an app's name, as `blender`) are short printable names, matched in any
  case; `why` is the maker's words,
  at most 300 characters. Any other field is dropped when the file is read, so a key or an account never travels in it.
  The playbooks page names a voice service, or an MCP server turned on and ready, that is not set up; an app on the
  computer is not looked for.
- **`PLAYBOOK.md` has an Inputs chapter** (每个视频的素材), after Brief: what each film brings of its own (its data,
  footage, script or voice) and where it goes. A film's own material and a playbook's method are said apart.

## Reason

"Template" told people a film is filled in and changed by hand, when what it holds is the method every film follows
and what the films have learned. A name taken from the playbook's own name was its id, so two playbooks of the same name
on two computers were the same one to the Studio, and a rename would have broken every film made from it: an id of its
own lets a playbook be renamed, and lets a later film or another computer find the one it was made from. A need as a
bare word (`voice`, `mcp:<name>`) could not say which service or why, so the person could not tell whether they had
what it asks for.

## Cost

- Nothing written under the old names is read: a template in `~/.oms/templates/`, a `.omt`, a project's
  `.oms/template.json`, `HANDBOOK.md`, `SERIES.md` and `LESSONS.md` stay where they are, unread. No release shipped templates, so only builds from
  `main` since 2026-12-10 wrote them.
- A playbook's folder name and its id differ: a playbook of the person's own is found by its folder on this computer,
  and by its id everywhere else.
- A `.omp` of the person's own imported twice is two playbooks with two ids; telling it is the same one is the plan's
  later slice.
- openmotion.studio's catalog moves to `playbooks/`; a Studio built before this reads `templates/`, which is removed.

# 50. A template keeps one handbook, in chapters

> **Status:** Superseded by [0052](0052-templates-become-playbooks-each-with-an-id-of-its-own.md) for the names of its files and its chapters, and by [0053](0053-every-film-reads-its-playbook-where-it-lives.md) for a project's copy, carrying it back and what an agent is given · **Date:** 2026-12-11

How a template keeps its method, the person's standing rules and what its films learned, and how a change to them is
seen. It supersedes the two files of [0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md)
(`SERIES.md` and `LESSONS.md`); everything else in 0047 stands. It changes what a `.omt` holds
([0048](0048-templates-travel-as-omt-from-openmotion-studios-catalog.md)).

## Decision

- **A template's instructions are one file, `HANDBOOK.md`,** at the root of its folder and of every project made from
  it, in place of `SERIES.md` and `LESSONS.md`. Its chapters are `## ` headings with fixed English names, which the
  interface shows translated; what is under them may be in any language. A chapter that is not there is empty.

  | Heading | Shown as | Holds |
  |---|---|---|
  | `## Brief` | 作品要求 | who it is for, length, frame, tone, what every film must have |
  | `## Structure` | 结构 | the scenes in order, what each does |
  | `## Craft` | 制作技巧 | timing, type, the reusable parts, how to do what it does |
  | `## Checklist` | 检查清单 | what is checked before export |
  | `## House rules` | 我的规则 | the person's standing rules for this template |
  | `## Lessons` | 经验记录 | what each film learned, one entry each |

  Another `## ` chapter sits after Craft, in the order it is written. A heading inside fenced code is not a chapter.
- **No chapter has an owner.** The person writes any chapter on the template's page, and an agent in a film changes one
  where the person asks or the film shows its method is wrong; the change goes back with the film.
- **A template keeps the handbook it had at its last version, `HANDBOOK.previous.md`,** written before each new version:
  a film carried back, or an update from its maker. The template's page marks each chapter that differs from it with a
  yellow dot, and shows its changes line by line (removed, added); a lesson added or decided since is marked too. A
  template's first version has nothing to compare with.
- **A lesson is an entry with a state.** Each is `### YYYY-MM-DD — <what was learned>` under `## Lessons`, its text
  below. An entry with no state line is new; the person's decision is a line of its own under the heading,
  `Status: promoted to <chapter>` or `Status: dismissed`. An entry may end with a line
  `Suggested rule: <the rule, in a sentence>`. Every agent adds lessons; the person promotes one (its rule a bullet at
  the end of the chapter they choose) or dismisses it on the template's page. A decided lesson stays, marked, and is no
  longer given to the agent: its rule is, in its chapter.
- **What an agent is given**, within the 6 KB of 0046 and 0047:
  1. The handbook's title and its chapters but Lessons, in the handbook's order, each whole where it fits in what is
     left, else by its headings (`###` included), to read from the file when the work comes to them: a long Craft
     does not push out the House rules after it.
  2. Then the new lessons, the newest first, whole while they fit, and the headings of the rest.
- **An update from the maker merges by chapter.** A copy of a built-in or catalog template keeps its maker's text of the
  version it has, `HANDBOOK.maker.md`. Updating it (`updateFromBuiltin`, a catalog download) takes, chapter by chapter
  against that text: the new version's where the person left the chapter as it was; the person's where the maker left
  it, or where both changed it; a chapter only the copy has stays, unless the maker dropped it and the person never
  changed it. Every lesson stays, and the new version's lessons the copy lacks are added. The update's dialog names the
  chapters the person changed, which stay theirs. A copy of an earlier Studio, with no maker's text, takes every chapter
  the new version has.
- **A `.omt` carries the handbook whole,** lessons and their states included. It holds `template.json`, `HANDBOOK.md`,
  `cover.jpg` and `files/`; one with `SERIES.md` instead is read as below.
- **Carrying a film back writes its chapters,** and adds its new lesson entries (by heading) to the template's Lessons,
  whose states are kept.
- **Old files are read, never deleted.** A template or project with `SERIES.md` or `LESSONS.md` and no `HANDBOOK.md` is
  given one the first time it is read: `SERIES.md`'s `# ` title the handbook's, the rest of it under Craft with its
  headings a level down, and each `## ` section of `LESSONS.md` a new lesson. `SERIES.md` and `LESSONS.md` are left
  where they are, kept through an update, and no longer read. A `.omt` from an earlier Studio, with `SERIES.md`,
  installs the same way.

## Reason

With two files, one insight landed in either or both, and a lesson folded into the method was still given, twice in the
same 6 KB. One file in named chapters says where everything goes, and a lesson's state says what the agent still needs
to hear. Owning chapters (the maker's read-only, the person's beside them) was tried first and dropped: it took a tag
on every chapter to explain and stopped the agent fixing a method its films showed was wrong. What a person needs to
trust a handbook that agents change is to see what changed, and to keep their changes through the maker's update.

## Cost

- The six built-in templates' `SERIES.md` are rewritten as handbooks, and the catalog's publisher reads `HANDBOOK.md`.
- A `.omt` made by this Studio does not install in an earlier one, which looks for `SERIES.md`.
- A template in My templates holds two more files: the previous version's handbook, and a copy's maker's text.
- Only the last version is compared: what changed two versions ago is in neither file.
- A film carried back writes its chapters as the film has them: an edit made on the template's page after the film
  started is replaced by the film's older text, and shows as a change against the previous version.
- A chapter both the person and the maker changed keeps the person's text: the maker's change to it is not merged.
- The five chapters given whole share 6 KB with the lessons: a long handbook leaves new lessons only their headings, and
  past 6 KB its last chapters too.
- Promoting and dismissing are on the Studio's page only; with `oms`, the person edits the template's `HANDBOOK.md` in
  My templates by hand.

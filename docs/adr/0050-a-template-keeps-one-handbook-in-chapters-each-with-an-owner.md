# 50. A template keeps one handbook, in chapters, each with an owner

> **Status:** Accepted · **Date:** 2026-12-11

How a template keeps its maker's method, the person's own rules and what their films learned, and who writes each. It
supersedes the two files of [0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md) (`SERIES.md`
and `LESSONS.md`); everything else in 0047 stands. It changes what a `.omt` holds
([0048](0048-templates-travel-as-omt-from-openmotion-studios-catalog.md)).

## Decision

- **A template's instructions are one file, `HANDBOOK.md`,** at the root of its folder and of every project made from
  it, in place of `SERIES.md` and `LESSONS.md`. Its chapters are `## ` headings with fixed English names, which the
  interface shows translated; what is under them may be in any language. A chapter that is not there is empty.

  | Heading | Shown as | Holds | Written by |
  |---|---|---|---|
  | `## Brief` | 作品要求 | who it is for, length, frame, tone, what every film must have | the maker |
  | `## Structure` | 结构 | the scenes in order, what each does | the maker |
  | `## Craft` | 制作技巧 | timing, type, the reusable parts, how to do what it does | the maker |
  | `## Checklist` | 检查清单 | what is checked before export | the maker |
  | `## House rules` | 我的规则 | the person's standing rules for this template | the person |
  | `## Lessons` | 经验记录 | what each film learned, one entry each | the agent adds, the person decides |

  Another `## ` chapter the maker writes counts as Craft, in the order it is written. On a template of the person's own
  (`origin.from: "mine"`) the person is the maker of every chapter.
- **A lesson is an entry with a state.** Each is `### YYYY-MM-DD — <what was learned>` under `## Lessons`, its text
  below. An entry with no state line is new; the person's decision is a line of its own under the heading,
  `Status: promoted` (with where it went: `Status: promoted to House rules`) or `Status: dismissed`. An entry may end
  with a line `Suggested rule: <the rule, in a sentence>`.
- **The agent only adds lessons.** Every agent appends entries to `## Lessons` and changes no other chapter, nor an
  entry's state; on a template of the person's own, it changes a chapter only when the person asks it to. Where a lesson
  should become a standing rule, it says so with `Suggested rule:`.
- **The person promotes or dismisses each lesson on the template's page.** Promoting writes the rule (the suggested
  one, or what the person writes instead) as a bullet at the end of House rules on a copy of a built-in or catalog
  template; on a template of their own, at the end of the chapter they choose. The entry stays, marked. A promoted or
  dismissed lesson is no longer given to the agent: its rule is, in its chapter.
- **What an agent is given**, within the 6 KB of 0046 and 0047:
  1. The handbook's title and its chapters but Lessons, in the handbook's order, each whole where it fits in what is
     left, else by its headings (`###` included), to read from the file when the work comes to them: a long Craft
     does not push out the House rules after it.
  2. Then the new lessons, the newest first, whole while they fit, and the headings of the rest.

  Promoted and dismissed lessons are not given, nor named.
- **An update from the maker replaces the maker's chapters only.** Updating a copy of a built-in or catalog template
  (`updateFromBuiltin`, a catalog download) takes Brief, Structure, Craft and Checklist from the new version and keeps
  House rules and Lessons as they are, with the template's files replaced as before. This replaces "keeps
  `LESSONS.md`".
- **A `.omt` carries the maker's chapters.** `packTemplate` writes a `HANDBOOK.md` of Brief, Structure, Craft and
  Checklist; on a template of the person's own, its House rules are folded into Craft (their rules are its method when
  someone else uses it). Lessons never travel. A `.omt` holds `template.json`, `HANDBOOK.md`, `cover.jpg` and `files/`,
  and one with `SERIES.md` instead is read as below.
- **Carrying a film back merges by chapter.** Its new lesson entries (by heading) are added to the template's Lessons,
  whose states are kept. Its other chapters go back only to a template of the person's own; on a copy of a maker's
  template they stay in the film, and the card says so. House rules are written on the template's page, where the
  person keeps them, not carried back from a film that copied them earlier.
- **Old files are read, never deleted.** A template or project with `SERIES.md` or `LESSONS.md` and no `HANDBOOK.md` is
  given one the first time it is read: `SERIES.md`'s `# ` title the handbook's, the rest of it under Craft with its
  headings a level down, and each `## ` section of `LESSONS.md` a new lesson. `SERIES.md` and `LESSONS.md` are left
  where they are, kept through an update, and no longer read. A `.omt` from an earlier Studio, with `SERIES.md`,
  installs the same way.

## Reason

With two files, one insight landed in either or both: on the person's own template the agent wrote both. On a copy of a
maker's template the person had nowhere to keep a standing rule: the method was read-only, and a lesson aged out of the
agent's budget. And a lesson folded into the method was still given, twice in the same 6 KB. One file in owned chapters
says where everything goes; a lesson's state says what the agent still needs to hear; and the maker's update and the
person's rules no longer touch each other.

## Cost

- The six built-in templates' `SERIES.md` are rewritten as handbooks, and the catalog's publisher reads `HANDBOOK.md`.
- A `.omt` made by this Studio does not install in an earlier one, which looks for `SERIES.md`.
- The five chapters given whole share 6 KB with the lessons: a long handbook leaves new lessons only their headings, and
  past 6 KB its last chapters too.
- Lessons wait for the person: until they promote or dismiss them, new ones keep coming, and the oldest go to their
  headings.
- An agent that edits another chapter anyway (it is told not to, and nothing stops a file edit) has its edit stay in
  that film on a maker's template; on the person's own it goes back with the film, as the card shows.
- Promoting and dismissing are on the Studio's page only; with `oms`, the person edits the template's `HANDBOOK.md` in
  My templates by hand.

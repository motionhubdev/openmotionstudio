# Playbooks

> **Status:** Plan · **Updated:** 2026-12-12

How a person who makes the same kind of film again and again works with the Studio: what a playbook is, how the first
film becomes one, and how every film after it is made.

## Conclusion

A **playbook** (制作手册) is the way one kind of film is made: what each film is given, what stays fixed, the person's
standing rules, and the films made so far. It replaces the word "template", which said only that a film starts from it.

The design centre is **one creator making a recurring film** (a weekly news clip, a release note, a course's lessons):
each film brings new content, the form stays, and every correction the person makes once is not made again. A person who
takes a playbook from Discover for one film is served by the same path with nothing extra to learn. Teams, many films at
once and a playbook shared between people come later.

## Who and how

| Way of working | Who | What they need | Here |
|---|---|---|---|
| A recurring film | one creator, weekly or per release | give this film's content, get the same form; never repeat a correction | the design centre |
| One film from Discover | a new person | a good start, an agent that knows how to make this kind of film | the same path; nothing about rules or versions in the way |
| Polishing and sharing a style | a few makers | write and publish a playbook | the playbook's page, `.omp`, the catalog |
| Many films at once | a channel, a batch of products | a table of inputs, many films | later, through `oms` |

## The first film

A playbook is not designed before the first film; it is drawn from one the person liked.

**From nothing, the usual way.**

1. The person describes the film on Home, and corrects the agent's work until they like it.
2. When they export it, the Studio offers once: *Make another like this later? Save it as a playbook, and next time give
   only the new content.*
3. The agent drafts the playbook from the film and the conversation: the brief, the structure, **what each film is
   given** (`## Inputs`), and the person's corrections as **house rules** ("the logo sits top right", "captions are
   black on white"). The current "save as a template" gives an empty scaffold for the person to write; the corrections
   the first film already holds are the most valuable part of a playbook.
4. The person reads it in plain words, *each film you give: … / every film keeps: … / your rules: …*, changes what is
   wrong, and saves it. The chapters are behind a "details" view.

**From Discover.** The person picks a playbook and uses it. The agent opens the conversation about this film, and asks
once for the person's own logo, type and colours. The first film is mostly making the playbook theirs: what they correct becomes their house
rules.

## Every film after it

1. On Home, the playbook's **New film** opens a conversation, not a form: a film is made by talking it through with
   the agent. The agent opens it from the playbook and the last film ("Last week was about …; what is this one
   about?"), and `## Inputs` tells it what each film has to settle; it asks only for what the person has not said, and
   files dropped into the conversation are the film's material. What the playbook needs that is missing is a line in
   the conversation, with the way to set it up.
2. The agent starts from the playbook's files or from an earlier film, whichever this film needs; the person may say
   which, and otherwise the agent chooses and says so. People work both ways, and neither is enforced.
3. **The agent has the playbook and the films made from it.** Besides the playbook itself, it is given a list of the
   earlier films (name, date, the inputs each was given) and can read any of them, read-only, when it needs to see how
   one was done: the built-in agent through its own tools, Claude Code, Codex and ACP agents through a tool of the
   Studio's MCP server. Nothing outside the project is ever written.
4. The person corrects. **The agent judges whether a correction is a standing rule** ("the logo is too big") or this
   film's own ("use another picture for the second story"). For a standing one it asks, *Every film from now on?*; a yes
   writes the rule into the playbook's house rules at once, and into the project's handbook. Nothing is asked for this
   film's own changes.
5. Before export, the playbook's checklist is shown, and the film is exported.

The second film teaches the playbook the most: what changed between the first and the second is the content, and what
did not is the form. At its end the agent may offer to correct `## Inputs` ("you also changed the colours: give them
each film?").

## What changes against the current templates

| | Now ([templates](../tech/templates.md)) | Planned |
|---|---|---|
| A playbook is born | picked first, or saved by hand with an empty method | offered at the first export, drafted by the agent from the film and the conversation |
| What a film is given | only the prose of Brief and Craft | a `## Inputs` chapter the agent settles in conversation |
| Where a film starts | the template's `files/` | the playbook's files or an earlier film |
| What the agent sees | the handbook and an inventory of the project | that, and the earlier films, listed and readable |
| A correction becomes a rule | a lesson, then promoted on the template's page | asked at the moment when the agent judges it standing, written at once |
| Carrying back | the handbook's chapters and files, by hand, at the end | rules go at once; files only when the form changed |
| What the person reads | six chapters | *each film you give / every film keeps / your rules*, chapters under details |

**Lessons stay as they are for now.** Whether the lesson-and-promote flow is still needed once rules are asked for at
the moment is watched before it changes; the agent's own technical findings may be what keeps it.

## Fixes the current design needs anyway

- **Carrying a film back merges against where it started.** `carriedBack` compares only the template and the film, so a
  chapter edited on the page after the film started, or by another film carried back first, is overwritten. A film
  keeps the handbook it started from in `.oms/`, and carrying back merges chapter by chapter against it, as
  `makerUpdated` does against the maker's text.
- **Sharing leaves out what is the person's.** A `.omt` carries the handbook whole, lessons included, which name their
  projects and clients; 0048 left them out for that reason. Sharing leaves out Lessons and asks before including the
  house rules.

- **An agent's working files have one place, `.oms/scratch/`.** A probe, a one-off script, a contact sheet or a
  repository cloned to read go there: inside the Studio's state, so never packed into a `.oms`, a playbook or git, and
  kept across turns until the person clears them. The export check already sends a loose file there
  (`film/reminders.ts`), but the built-in agent cannot write it: `write_file` and the shell's sandbox refuse all of
  `.oms/`, and the shell's own temp folder goes when its command ends, so its scripts land in the project and are
  packed. Both are opened for `.oms/scratch/` alone, and every agent is told at the start: what is read for reference
  goes in scratch; code the film uses goes in `parts/`; a script every film runs is the playbook's, in its files and
  named in Craft. Code copied from someone else's repository is not yet credited as media is (its source and licence);
  that is a later step.

## Another computer

A playbook and its films move to another computer inside the films' own files.

- **Every playbook has an id of its own**, a UUID made when it is created (saved from a film, or imported as a new one)
  and kept in its `playbook.json` and its `.omp`. A built-in or catalog playbook keeps its origin's id. Today a
  playbook of the person's own is named by its folder, so two computers can hold two different `weekly-news`, and every
  import is a new template: neither a film nor a playbook can find its other half.
- **A packed film remembers its playbook.** `.oms/playbook.json`, `{ id, name, version }` with no folder of this
  computer's, is packed and imported, its fields checked: the one file of `.oms/` a film file carries besides the one
  below.
- **A film file may carry its playbook.** Packing a film made from a playbook offers *Include the playbook*
  (`oms pack --with-playbook`); it puts the playbook's `.omp` in as it is, at `.oms/playbook.omp`, so importing it is
  the `.omp` import with all its checks, and its bounds are the `.omp`'s own. Under it, *Include my house rules and
  lessons* is off by default and says it is for moving to another computer of one's own, since they name the person's
  projects and clients.
- **Importing a film attaches it by id.** The import's confirmation says it carries a playbook, whose handbook directs
  every agent. With no playbook of that id here, the one it carries is installed; with the same version, the film is
  attached; with a newer one carried, the person is asked whether to update theirs; with an older one, the film is
  attached to theirs and nothing is downgraded. A film that names a playbook this computer lacks and does not carry it
  is imported and remembers the id, and is attached when the playbook arrives.
- **Importing a `.omp` matches by id too**: a new id is a new playbook, a known one asks to update it or keep both.
- Moving many films is one film file each; the playbook they all carry is installed once. Exporting several films at
  once from the library is later. History, the conversation, reference videos and whole originals stay behind, as they
  do for any packed film.

This changes the film file ([ADR 0019](../adr/0019-a-film-travels-as-one-oms-file.md)): an earlier Studio refuses a film
file with anything under `.oms/`, which the changelog says.

## What a playbook needs

A playbook names the services and programs its films rely on, so a person sees what is missing before a film starts and
the agent knows what it may use.

- **Each need says its kind, which one, and why.**
  ```json
  "needs": [
    { "kind": "voice", "provider": "elevenlabs", "why": "the narration, in its English male voice" },
    { "kind": "mcp", "id": "volcengine-image", "why": "each film's cover picture" },
    { "kind": "app", "id": "blender", "why": "the 3D scenes, rendered in Blender" }
  ]
  ```
  `voice` is a voice service, `mcp` an MCP server, `app` a program the Studio finds on this computer (Blender, for now).
  Without `provider` or `id`, any one of its kind will do. An MCP server is named by the Studio's catalogue id, never by
  the name the person gave it, which differs between computers; one of the person's own, outside the catalogue, is named
  by its address or package, and the page says it is added by hand. `why` tells the person what a film lacks without it
  and the agent when to use it. Today's `needs` (`"voice"`, `"mcp:<the person's name for it>"`) has no Blender, no
  provider, and fails across computers.
- **A need names a capability, never a credential**: no key, account or cloned voice's id, since a playbook is shared
  and carried inside film files.
- **The needs are drafted from the film, and confirmed.** When a film becomes a playbook, the Studio reads what it used
  (narration lines and their service, media an MCP server made in `media/`, a Blender scene) and the person confirms
  the list; saving a playbook no longer writes `needs: []`.
- **A missing need is offered, not enforced.** The new film's conversation says what is missing and what each one's
  absence costs, with the way to set it up (Settings, or one click for a recommended server), and the film may still
  start.
- **The agent is told** what the playbook needs and which needs this computer meets; for one it lacks, it agrees with
  the person what to do instead of calling what is not there.
- Optional needs and versions (Blender 4 or later) are said in `why` until a playbook needs more.

## Naming

| Now | Planned |
|---|---|
| Template, 模板 | Playbook, 制作手册 |
| `HANDBOOK.md`, the "Handbook" (手册) tab | `PLAYBOOK.md`, the "Method" (方法) tab |
| `.omt` | `.omp` |
| `~/.oms/templates/`, `.oms/template.json` | `~/.oms/playbooks/`, `.oms/playbook.json` |
| `oms template …` | `oms playbook …` |
| `openmotion.studio/templates/` | `openmotion.studio/playbooks/` |

The rename reaches everything: the app's words, the files on disk, `oms` and openmotion.studio. An earlier release's
folders are left where they are, and the changelog says what a person loses and how to keep it.

## Slices

1. **The next film.** *New film* opens a conversation in which the agent settles `## Inputs` and says what the
   playbook needs that is missing; the agent is given the earlier films and reads them read-only, and starts from the
   playbook or an earlier film.
2. **Rules at the moment.** The agent judges a correction standing and asks; a yes writes the house rule into the
   playbook and the project.
3. **The first film becomes a playbook.** The offer at export, and the agent's draft with Inputs, house rules and
   needs.
4. **The fixes:** carrying back against the film's start, sharing without lessons, and `.oms/scratch/` writable by
   the built-in agent.
5. **The rename, the playbook's id and its needs' format.**
6. **Another computer:** a film file that remembers its playbook and may carry it, attached by id on import.

Each slice ends with an ADR where it changes a format: what a project keeps of its playbook, how earlier films are
reached, and the names on disk.

## Open

- Whether Lessons are still needed after slice 2.

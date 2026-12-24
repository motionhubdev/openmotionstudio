# Playbooks

> **Status:** Plan · **Updated:** 2026-12-24

How a person who makes the same kind of film again and again works with the Studio: what a playbook is, how the first
film becomes one, and how every film after it is made. How it is built is [the technical plan](../tech/playbooks.md).

## Conclusion

A **playbook** (制作手册) is the way one kind of film is made: what each film is given, what stays fixed, the person's
standing rules, and the films made so far. It replaces the word "template", which said only that a film starts from it.

The design centre is **one creator making a recurring film** (a weekly news clip, a release note, a course's lessons):
each film brings new content, the form stays, and every correction the person makes once is not made again. A person who
takes a playbook from Discover for one film is served by the same path with nothing extra to learn. Teams, many films at
once and a playbook shared between people come later.

A playbook is one place: every film made from it reads it as it is now, and what a film teaches is written to it at the
moment it is agreed, not carried back at the end. Its form changes only through a film the person has watched.

## Who and how

| Way of working | Who | What they need | Here |
|---|---|---|---|
| A recurring film | one creator, weekly or per release | give this film's content, get the same form; never repeat a correction | the design centre |
| One film from Discover | a new person | a good start, an agent that knows how to make this kind of film | the same path; nothing about rules or versions in the way |
| Polishing and sharing a style | a few makers | write and publish a playbook | the playbook's page, `.omp`, the catalog |
| Many films at once | a channel, a batch of products | a table of inputs, many films | later, through `oms` |

## The first film

A playbook is not designed before the first film; it is drawn from one the person liked.

**From nothing, the usual way.** The person describes the film on Home and corrects the agent's work until they like
it. After a successful turn that verifies the film, the assistant offers to draft a playbook. If the person exports
first, the Studio offers then instead. Dismissing either offer stops both; the person can still ask at any time.

**From Discover.** The person picks a playbook and uses it. The agent opens the conversation about this film, and asks
once for the person's own logo, type and colours. The first film is mostly making the playbook theirs: what they
correct becomes their house rules.

### A film becomes a playbook

- **Starting a draft:** accept the one-time offer, choose **Tools → Playbook** for an unlinked film with a working
  preview, choose **Save as a playbook** in the project menu or ask the agent ("make this a weekly series").
  Starting from several films in Home's library is planned.
- **The agent drafts it, in the conversation.** It reads `film.tsx` and the media, the film's conversation and every
  correction in it, and writes the brief, the structure, **what each film settles** (`## Inputs`: this film's
  headlines, figures and pictures, against the layout, brand and timing that stay), the corrections as **house rules**
  ("the logo sits top right"), and the checklist; the Studio adds the needs it reads from the film. Today "save as a
  template" gives an empty scaffold for the person to write, though the corrections the film holds are the most
  valuable part of a playbook.
- **It asks only what it cannot tell** ("is the colour the same every film, or each film's own?"), one or two
  questions.
- **It sorts the media file by file.** This film's pictures, screenshots and recordings are its content and stay with
  it; the logo, type, music bed and opening are the playbook's. Today the person names whole folders to leave out
  (`leave`).
- **The person reads it once and saves.** A panel says it in plain words: *each film settles … / every film keeps … /
  your rules … / it needs … / the files it keeps and the ones left to each film*, its name and its cover (the film's).
  They change it there or by telling the agent.
- **Saving** makes the playbook in `~/.oms/playbooks/` with a new id, its `PLAYBOOK.md`, starting files, cover and
  needs, and makes the film its first: the film's `.oms/playbook.json` names it, and none of the film's own files
  change.
- **From several films** the agent compares them: what changed between them is `## Inputs`, what did not is the form,
  and every one of them becomes one of the playbook's films.
- **A film with no conversation** (imported) is drafted from its code and media alone, with fewer rules, and the panel
  says so.
- **A film already made from a playbook** is saved as a new one, with a new id; the film moves to the new playbook
  unless the person keeps it with the old.

## Every film after it

1. On Home, the playbook's **New film** opens a conversation, not a form: a film is made by talking it through with
   the agent. The agent opens it from the playbook and the last film ("Last week was about …; what is this one
   about?"), and `## Inputs` tells it what each film has to settle; it asks only for what the person has not said, and
   files dropped into the conversation are references. Drop files on Assets to import project material instead.
   What the playbook needs that is missing is a line in
   the conversation, with the way to set it up.
2. The agent starts from the playbook's files or from an earlier film, whichever this film needs; the person may say
   which, and otherwise the agent chooses and says so. People work both ways, and neither is enforced.
3. **The agent has the playbook and the films made from it.** Besides the playbook itself, it is given a list of the
   earlier films (name, date, the inputs each was given) and can read any of them, read-only, when it needs to see how
   one was done, through one tool every agent has. Nothing outside the project is ever written by the agent itself.
   **Every turn has the playbook as it is now**, not a copy: the agent is given it when its session starts, and each
   turn after carries what changed since, so a rule another film added yesterday holds today without the agent
   starting over. A project keeps no copy of `PLAYBOOK.md`, only which playbook it was made from and the version it
   started at.
4. The person corrects. **The agent judges whether a correction is a standing rule** ("the logo is too big") or this
   film's own ("use another picture for the second story"). For a standing one it asks, *Every film from now on?*; a yes
   writes the rule into the playbook's house rules at once, and a line says so with Undo. Nothing is asked for this
   film's own changes. A request against a rule is asked about first: *This goes against "the logo sits top right":
   this film only, or change the rule?* A change the agent proposes to another chapter (Craft shown wrong by this
   film) is shown as its lines removed and added, and written only when the person accepts it.
5. When the film is ready, the agent checks each item in the playbook's checklist and records its findings without
   waiting for an export request. Both the Checklist chapter and Export show findings for this cut and offer a
   fresh check without edits. In Export, the person can also select items and ask the agent to fix only those. Neither
   action starts an export. Checklist results are advisory; technical errors still block export.
6. After export, nothing is carried back, since the rules went as they were agreed. Only when this film changed the
   form does the Studio ask: *Start every film from this one's form from now on?* A yes replaces the playbook's
   starting files with this film's, its own content left out as when a film becomes a playbook.

The second film teaches the playbook the most: what changed between the first and the second is the content, and what
did not is the form. At its end the agent may offer to correct `## Inputs` ("you also changed the colours: give them
each film?").

## What changes against the current templates

| | Now ([playbook files](../tech/playbook-files.md)) | Planned |
|---|---|---|
| A playbook is born | picked first, or saved by hand with an empty method | offered once after verification or export, drafted by the agent from the film and the conversation |
| What a film is given | only the prose of Brief and Craft | a `## Inputs` chapter the agent settles in conversation |
| Where a film starts | the template's `files/` | the playbook's files or an earlier film |
| What the agent sees | the project's copy of the handbook and an inventory | the playbook as it is now, the inventory, and the earlier films |
| A correction becomes a rule | a lesson, then promoted on the template's page | asked at the moment when the agent judges it standing, written at once |
| Carrying back | the handbook's chapters and files, by hand, at the end | none: rules and accepted changes are written at once; the form only when the film changed it |
| What the person reads | six chapters | *each film you give / every film keeps / your rules*, chapters under details |

**Lessons stay**, written to the playbook when the agent finds one. Rules asked for at the moment cover what the
person corrects; a lesson keeps what the agent found on its own (a typeface that overflows at 9:16, a step that
failed), which the person can adopt or dismiss in the editor or on Home. Unlike a rule, a lesson is
nobody's yes: it is the person's note and is given to no agent until promoted, so what one film's agent read on a web
page cannot reach every later film unseen.

## In the editor

- **Playbook** stays second after Video editor when linked, including after a draft is saved. Hover for its name
  and version. Its indicator means the playbook changed since the person last looked, not that a decision is due.
  Without a link, **Tools → Playbook** opens the drafting option instead.
- **Overview** opens first. Play the example, see its dimensions, frame rate and duration, and read what to prepare.
  The Studio distinguishes missing setup from things only the person can check. Inputs are requirements, not proof
  that the material is present. The overview also links to house rules and earlier films and shows this film's notes.
- **Production method** is a continuous document. Jump to a chapter, edit it, compare changes or manage individual
  house rules. This film's contributions are marked. Switching to Video editor and back keeps the reading position
  and unsaved edits. There is no second reader beside the video.
- **Quote in chat** adds a chapter or selected passage to the message being written, without sending it. The person
  can inspect or remove each excerpt before sending. Quoting is not permission to edit the film or the playbook.
- **Update the playbook** asks the assistant to compare the film with the method and propose only improvements
  supported by the film that would help other films. This film's names, copy and assets stay out. A proposal needs
  approval before it changes the playbook. The review neither edits this film nor replaces the starting files.
- **Lessons** separates pending, adopted and ignored notes. Where recorded, each names the film that taught it.
  Adopt a suggestion as a house rule, edit the wording and destination chapter first, or ignore it.
- **Related films** shows the current film first. Preview a film without opening it for editing, open another project,
  or choose the example. **Version history** compares the current method with a kept version and offers to restore it.
- **In the conversation:** the opening from the playbook and the last film, the missing needs as a line, *Every film
  from now on?*, a rule's conflict, and a proposed change as its lines; all of them cards of the assistant.
- **Export** shows the agent's findings separately from the person's selection of items to fix. After export, the
  Studio offers a draft if not already offered or drafted, or to take a linked film's form if it changed.
- **The project's menu:** *Save as a playbook*, a new one from this film.
- Gone: the turn-end offer to carry lessons back, and carrying the handbook back as a new version.

## The playbook's page

Home is for choosing and managing a playbook. Its chapter edits and lesson decisions apply to the same copy as the film's Playbook workspace.

- **Its words are changed by hand**, a chapter at a time as today, or from a film, where the agent proposes a change
  as its lines removed and added. An assistant beside the page, working on a copy, is later: it needs an agent session
  on a folder that is not a film, which costs more than it is worth now.
- **Its form is changed through a film**, since a layout or a timing cannot be judged without a picture and content:
  in the next film (*Start every film from this one's form*). Sample films started from the page are later.
- **Its example is always a whole film.** For a playbook of the person's own it is one of its films, the newest whole
  one unless the person sets another (**Set as the example**); its starting files may lack each
  film's content, as they are the frame a film starts from, not a film to watch. The example's cover is offered as the
  playbook's. A playbook that is shared (`.omp`, the catalog, built in) has nobody's films with it, so its starting
  files are its example and must make a whole film: sharing one whose files miss media offers to fill them from its
  example film, and packing refuses one whose files still lack them.
  [ADR 0055](../adr/0055-a-playbooks-example-is-a-whole-film-made-from-it.md) takes this part of
  [ADR 0049](../adr/0049-a-templates-example-is-its-own-film.md) over.

## Versions

Every change is written to the playbook at once, so a version is a day's changes, not each one.

- **A day is one version.** The first change on a day starts a new version and every later change that day joins it:
  rules added, chapters accepted, lessons found or decided, the form taken from a film, its needs. A day with no change
  makes none. The page's history says what each version changed, in a line a change.
- **A version keeps what it replaced.** The playbook's `versions/` holds, for each version, `PLAYBOOK.md` and
  `playbook.json` as they were before it; one that took a film's form keeps the starting files it replaced too. The
  last 20 are kept, and older ones go. This replaces `HANDBOOK.previous.md`, which held only the version before.
- **The page compares with any kept version**: a dot on each chapter changed since the one chosen (yesterday's by
  default), and its lines removed and added.
- **Going back is a change of its own**: it writes that version's text (and files, where it kept them) as today's
  change, so nothing is lost by it and it can be undone the same way.
- A maker's update arrives as a version of its own, merged chapter by chapter as today.

## Fixes the current design needs anyway

- **Carrying a film back no longer overwrites.** `carriedBack` compares only the template and the film, so a chapter
  edited on the page after the film started, or by another film carried back first, is overwritten. With every turn
  reading the playbook as it is now and every change written at once, chapters are never carried back, and the fault
  goes with the step.
- **Sharing leaves out personal notes by default.** A `.omp` includes house rules or lessons only by choice. The
  Studio never includes the source label it recorded for a lesson, even when sharing lessons. Review the text itself
  before sharing: it may still mention a project or client.
- **Working files and reference repositories stay separate.** Research notes, probes, one-off scripts and contact
  sheets go in `.oms/scratch/`. The Studio keeps read-only GitHub references in `.oms/repos/` and reuses them across
  turns. Neither belongs in a film pack, playbook or git. Agents can write in scratch, never through a link.
  Code the film uses goes in `parts/`; a script every film runs is the playbook's, in its files and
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
- **A film's id can identify a local series, not grant access to it.** Opening an imported film separately is the default.
  Before linking it, the Studio asks whether its agent may receive the local playbook and summaries of earlier films
  and read their files. Installing a carried playbook explains and authorizes the link too; updating a local copy is
  a separate choice and never downgrades it. An unlinked film remembers the id, not a local folder.
- **Importing a `.omp` matches by id too**: a new id is a new playbook, a known one asks to update it or keep both.
- Moving many films is one film file each; the playbook they all carry is installed once. Exporting several films at
  once from the library is later. History, the conversation, reference videos and whole originals stay behind, as they
  do for any packed film.

This changes the film file ([ADR 0019](../adr/0019-a-film-travels-as-one-oms-file.md), now
[ADR 0056](../adr/0056-a-film-file-carries-its-playbook-by-id.md)): an earlier Studio refuses a film file with anything
under `.oms/`, which the changelog says. A film imported before its playbook can be linked on a later opening, after asking.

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

The rename reaches everything: the app's words, the files on disk, `oms` and openmotion.studio. Templates never
shipped in a release, so nothing is carried over: a development build's folders are left where they are, and the
changelog says so.

## Slices

The order of work, and what each slice pins with tests, is [the technical plan's](../tech/playbooks.md#order-of-work):
the scratch folder first, then the rename and the format, the next film, rules at the moment, a film becoming a
playbook, the editor and the page, and another computer. Each slice ends with an ADR where it changes a format.

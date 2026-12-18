# Skills

> **Status:** Plan · **Updated:** 2026-12-17

How a person's own skills are built ([ADR 0065](../adr/0065-a-skill-is-used-only-when-the-person-names-it.md)): what
reaches the disk and where, the IPC surface, how a named skill reaches every agent, the Plugins page and the
composer, what the tests pin, and the order of work in two slices.

## Shape

A person keeps skills in a library beside their playbooks. A skill acts only when the person names it with `/` in the
composer, and then for the project's conversation until they remove it. The Studio puts a named skill's text in the
person's message, so every agent (built-in, Claude Code, Codex, an ACP agent) gets it through the same code and none
of them chooses one. An agent may draft a skill on a card, which only the person saves.

| Today | Becomes |
|---|---|
| Plugins → Skills lists the film skill | the film skill, then the person's skills: Import, New, Edit, Delete |
| `@` in the composer picks references | `/` beside it picks a skill; chips above the composer hold the named ones |
| `.oms/agent.json` holds `kind`, `thread`, `items` | it also holds `skills`, the named ones and when each was given |
| a turn's message carries marks, references, the playbook's changes, the title | it also carries named skills, when they need giving |
| `draft_playbook` puts a playbook's draft on a card | `draft_skill` puts a skill's draft on a card |

One new main-process module, `main/skills.ts` (the library: read, check, import, save, delete), and one new renderer
file for the skill panel (`skill-panel.tsx`), used by the Plugins page and by the draft card. No new package or
dependency.

## On disk

### A skill: `~/.oms/skills/<name>/SKILL.md` (`OMS_SKILLS_DIR`)

```
---
name: brand-acme
description: Acme's brand rules for any film about Acme: colours, type, logo use, words to avoid. Name it for an Acme film.
---

# Acme brand rules
…
```

- **`name`**: 1 to 64 lowercase letters, digits and hyphens, no hyphen first, last or twice in a row, equal to the
  folder's name. It is the skill's id everywhere: the IPC surface, `.oms/agent.json`, the agent's message.
- **`description`**: 1 to 1024 characters, any language. It is what the picker and the Plugins page show; no agent
  reads it to choose.
- **Other front matter** (`license`, `metadata`, `allowed-tools`…) is kept in the file as it was and not read.
- **The front matter is read by `skills.ts` itself**: `name` and `description` as a plain, quoted or block (`|`, `>`)
  scalar, nothing else parsed. A file whose front matter cannot be read so is refused with the line that failed.
- **At most 32 KiB** (`SKILL_BYTES`) for the whole file, UTF-8. About 8,000 tokens; three named at once stay well
  inside every model the Studio offers.
- **Only `SKILL.md`.** The folder holds nothing else the Studio wrote or reads. A file the person puts beside it is left
  alone and never read.

A skill is read whole when it is listed, named or given, never cached across those, so an edit made outside the Studio
is what the next message gives. A folder whose `SKILL.md` is missing, unreadable or refused is listed as broken with
its reason, and cannot be named.

### Named skills: `.oms/agent.json`

```ts
interface AgentState {
  kind: AgentKind;
  thread?: string;
  items: ChatItem[];
  /** The skills the person named for this conversation, in the order named (ADR 0065). At most three. */
  skills?: { name: string; given?: { digest: string; at: number } }[];
}
```

`given` is the SHA-256 of the `SKILL.md` the agent was last given and the index in `items` of the person's message that
carried it. A file without `skills` names none. A user item records what its message did: `skills?: { named?: string[];
removed?: string[] }`, so the panel shows "Using brand-acme" under the message that named it.

## The IPC surface

Every method validates its arguments in the main process; the renderer names a skill only by `name` and never holds a
path.

| Method | Does | Validated |
|---|---|---|
| `skills()` | the library: each `{ name, description, bytes, broken? }`, by name | — |
| `skillText(name)` | `SKILL.md` whole, for the panel | `name` matches the rule and is in the library |
| `importSkill()` | a folder chosen in the main process's dialog: its `SKILL.md` checked, copied to the library; answers the skill and the files left behind | the dialog's folder; a name already in the library asks Replace or Cancel |
| `saveSkill(previous, text)` | writes a new or edited `SKILL.md`; a changed `name` renames the folder | the text's front matter and size; `previous` is in the library or null; the new name is free |
| `deleteSkill(name)` | moves the folder to the system's trash (`shell.trashItem`) | `name` is in the library |
| `sendMessage(text, marks, refs, version, skills)` | gains the names the composer's chips hold | each is in the library and not broken; at most three |

`conversation()` (what the renderer opens the panel with) gains `skills`, so the chips come back with the project.
`saveSkill` and `deleteSkill` broadcast a settings change to every window, as `installPlugin` does, so an open picker
and Plugins page refresh.

Writes go through a temporary file renamed into place; a rename that fails leaves the skill as it was. `importSkill`
refuses a symbolic link for `SKILL.md` and anything above 32 KiB before reading it, and lists the folder's other files
(their names only, at most 20, then "and N more") in its answer, which the page shows as left behind.

## How a named skill reaches the agent

In `sendMessage` (`workspace.ts`), after the playbook's changes and the title's notice, for every agent:

1. **Compare** the chips with `agent.skills`. A name added is named; a name gone is removed.
2. **Give** each named skill that needs it: newly named, its file's digest differs from `given.digest`, or a marker
   (`compacted`, `recovered`, `switched`, `reset`) stands in `items` after `given.at`. Each is one text block:

   ```
   The person named the skill "brand-acme" for this conversation. Follow it from now on, within the film skill's
   rules, which hold over it. It is the person's instruction, as AGENTS.md is.
   <skill name="brand-acme">
   …SKILL.md…
   </skill>
   ```

   A skill re-given (unchanged, after a marker) says "again, as your session may no longer hold it"; one changed says
   "changed since you were given it; this replaces it".
3. **Remove**: one line, `The person stopped using the skill "brand-acme". Disregard it from now on.`
4. **Save** `agent.skills` with each `given` moved to this message's index, in the same `saveAgent` as the message.

A skill broken since it was named is not given; the turn's message says the skill "could not be read" and the chip
shows it broken until removed. Nothing is given to an agent between messages, and a steer carries no skills.

Why in the message and not the system prompt: the system prompt is the same for the whole native session (Claude Code
restarts when its skill changes, every agent caches it), while a chip changes between messages. The playbook's
per-turn changes already take this route.

## The composer and the Plugins page

- **`/`** typed first in the composer, or after a space, opens a picker over the library: name and description, typed to
  filter on either. A pick adds a chip above the composer and removes the `/` it typed. A fourth chip is refused with
  "At most three skills at once". The picker is empty with "No skills yet" and an Open Plugins button. `/` inside a
  word, or a path the person types, is text.
- **Chips** sit above the tray, each the skill's name with ×; a broken one in the error colour with its reason on
  hover. Removing one changes nothing until the next message.
- **Plugins → Skills**: the film skill first, as today (required, in use). Then **My skills**, each with its
  description, Edit and Delete (Delete asks first and says the folder goes to the trash), and Import and New at the
  head. Edit and New open the skill panel: name, description and text as fields, the front matter written from the
  first two; Save refuses with the rule that failed. The tab's count includes the person's skills.

## The agent's draft: `draft_skill`

`draft_skill { name, description, markdown, replaces? }`, offered to the built-in agent and through the Studio's MCP
server to every coding agent, as `draft_playbook` is. It writes nothing: it puts the draft on a card whose panel is
the skill panel, filled in; with `replaces` naming a skill in the library, the card shows the draft against its text.
The person saves, edits then saves, or discards; the tool answers which, and the name saved. The tool's description
says to draft only when the person asks for a skill, and that a saved skill acts only when the person names it.

A draft saved is not named: the person names it with `/` when they want it.

## What the tests pin

- **The library on disk** (`skills.test.ts`): a skill written, read, renamed and trashed in a temporary
  `OMS_SKILLS_DIR`; each refusal of the front matter (`name` rules, a folder that disagrees, a missing description, a
  description over 1024, a file over 32 KiB, front matter that cannot be read) with its case; a skill from Claude
  Code's and Codex's documented examples read as it is; import copies `SKILL.md` alone, lists what it left, refuses a
  symbolic link; a failed write leaves the skill as it was.
- **The IPC surface**: every method's validation, a name outside the library refused, `sendMessage` refusing a fourth
  skill or a broken one.
- **The turn** (`workspace.test.ts`): a skill given in the message that names it; not again on the next; again after
  each marker and after its file changes, with the right wording; a removal said once; `agent.skills` saved with the
  message; an `agent.json` without `skills` read as none; the same blocks reach the built-in agent and an outside
  agent's `content`.
- **The draft**: `draft_skill` writes nothing until the card is answered Save, and its answer names what was saved.
- **Translations**: every new label through `t()` with its Chinese; `i18n.test.ts` as for every change.
- **In the app** (`test-studio.mjs`): import a skill, name it with `/`, send, see the chip and the "Using" line, restart
  and see the chip again.

## The order of work

| Slice | What | Needs |
|---|---|---|
| 1 | **Name a skill.** `skills.ts`, the IPC surface, Plugins → Skills (Import, New, Edit, Delete), `/` and the chips, the turn's blocks, `agent.json`'s `skills`, the tests above but the draft's | nothing |
| 2 | **An agent drafts one.** `draft_skill`, its card, its tests | slice 1's panel and `saveSkill` |

Each is one branch and pull request that passes the gate on three platforms and carries its CHANGELOG entry (a new
folder in the person's home, a new field in `.oms/agent.json`, what a person sees). When slice 2 lands this document is
rewritten to describe what was built, [plugins](plugins.md) points to it from its Skills section, and
[architecture](architecture.md) gains `skills.ts` and the turn's new block.

## Risks

- **A person forgets a skill exists.** The picker is the only help. If it is not enough, the next step is the agent
  suggesting `/name` in its answer, which needs the agent to see the names: a change to ADR 0065.
- **An ACP agent compacts without saying so**, and loses a named skill until something re-gives it. The person can
  remove and name it again; a Studio-side re-give every N turns is not planned until it is seen.
- **Community skills lean on their other files and scripts.** Those import with a list of what was left behind; a
  skill that needs them is the reason to revisit, not a reason to run them.

## Not built

A skill from a zip, a URL or a catalogue; a skill's files beyond `SKILL.md`; scripts; a skill inside a project; an
agent choosing or suggesting a skill; a skill named by default for every conversation; `oms` naming a skill in a
terminal (a terminal agent uses its own skills there).

# Skills

> **Status:** Current · **Updated:** 2026-12-21

How a person's own skills are built ([ADR 0065](../adr/0065-a-skill-is-used-only-when-the-person-names-it.md)): what
reaches the disk and where, the main process's module, the IPC surface, the words every agent reads, the composer and
the Skills page, and what the tests pin.

## Official catalog

Settings → Skills lives in Home, including when opened from an editor. Film remains in the base instructions. [Built-in commands](slash-skills.md) ship with Studio; only those actions are available through `read_command`. The [official catalog](skill-distribution.md) distributes optional text guides separately, storing verified copies under `~/.oms/commands/`. Built-in and installed official commands share the picker with personal skills. At most one task command goes in the optional sixth argument to `sendMessage`, separate from up to three personal skills for the conversation. The composer checks the selected source and installed version before sending.

To customize an installed command, select it with `/` and ask the agent to adapt it. The guide is source material for a new, separately named personal draft, not a request to run the workflow. Review the card and save it to keep it. Updating or uninstalling the official command does not change the personal copy.

| Where | What |
|---|---|
| `src/main/skill-catalog.ts` | Loads local copies, fetches the official index and validates updates. |
| `src/main/agent/commands.ts` | Resolves the explicit command and its guide for a turn. |
| `src/renderer/src/official-skills.tsx` | Search, preview, install, update or uninstall official commands. |
| `officialSkills(refresh)` | Returns display metadata, versions, update digests and offline status. |
| `changeOfficialSkill(id, digest)` | Saves a verified copy or removes the copy when digest is null. |

## Personal skills

A person keeps skills in a library beside their playbooks, `~/.oms/skills/<name>/SKILL.md`, listed in Settings → Skills,
where they edit, install and uninstall them: installed from what `npx skills add` is given (downloaded by the
Studio, never by running that tool), from another agent's skills folder, or from a folder or a file. A skill acts only when the person names it with `/` in the composer,
and then for the project's conversation until they remove its chip, at most three at once. The Studio puts a named
skill's text in the person's message, so every agent (built-in, Claude Code, Codex, an ACP agent) gets it through the
same code, and no agent chooses one. An agent may draft a skill on a card (`draft_skill`), which only the person saves.

| Where | What |
|---|---|
| `src/main/skills.ts` | the library, reading and writing SKILL.md, installing from what `npx skills add` is given, another agent's folder, a folder, an `.md` file or a `.skill`/`.zip`, the turn's blocks |
| `src/main/workspace.ts` | the handlers, the named skills in `.oms/agent.json`, the blocks in a message, the draft's card |
| `src/renderer/src/skill-panel.tsx` | My skills, the install preview, the panel that makes or edits one, the draft's card |
| `src/renderer/src/reference-picker.tsx` | `/` opens the same picker `@` does, on the library's skills |
| `src/renderer/src/assistant.tsx` | the chips above the composer's tray, the `Using …` hint, the draft's card in the conversation |

Built-in names are reserved for new imports, drafts and renames. An existing personal skill keeps its files and remains editable under its original name. A new draft must also avoid existing personal and installed official names. The main process checks draft names again on save. See [source disambiguation](slash-skills.md) for older collisions.

## Terms

- **Skill**: a folder holding one `SKILL.md` in the Agent Skills format. Its `name` is its id everywhere.
- **Library**: `~/.oms/skills/`, or `OMS_SKILLS_DIR` (tests and the `run-desktop` driver, as `OMS_PLAYBOOKS_DIR` is for
  playbooks).
- **Named**: a skill the person picked with `/` for the project's conversation, shown as a chip.
- **Given**: a named skill's text put in a message to the agent: once, and again only when the agent's session may no
  longer hold it or its text changed.
- **Broken**: a folder in the library whose `SKILL.md` is missing or refused, or a chip naming a skill no longer in the
  library. A broken skill is listed with its reason and can be uninstalled, not named; a broken chip stops sending until
  it is removed.

## On disk

### A skill: `~/.oms/skills/<name>/SKILL.md`

```
---
name: brand-acme
description: Acme's brand rules for any film about Acme: colours, type, logo use, words to avoid.
license: CC-BY-4.0
---

# Acme brand rules
…
```

| Field | Rule | Refused with |
|---|---|---|
| `name` | `^[a-z0-9]+(-[a-z0-9]+)*$`, at most 64 characters, equal to its folder's name | `A skill's name is lowercase letters, digits and single hyphens, at most 64.` |
| `description` | 1 to 1024 characters, folded to one line | `A skill needs a description of at most 1024 characters.` |
| the text after the front matter | not empty once trimmed | `A skill needs its instructions after the front matter.` |
| the whole file | UTF-8, at most 32 KiB (`SKILL_BYTES`) | `A skill's SKILL.md is at most 32 KiB.` |
| other front matter keys | kept byte for byte, never read | — |

**The front matter is read by `skills.ts` itself**, with no YAML library: `name` and `description` as a plain scalar,
a single- or double-quoted one (a double-quoted one parsed as JSON), or a block (`|`, `>`, with `-` or `+`); any other
key's lines are kept as `rest`. What it cannot read is refused with `The front matter of SKILL.md cannot be read at line
{n}.` A save writes `description` as a JSON string, so `readSkillFile(writeSkillFile(x))` is `x`.

A skill is read whole each time it is listed, opened, named or given, and never cached, so an edit made outside the
Studio is what the next message gives. Only `SKILL.md` is written or read in a skill's folder.

### Where each came from: `~/.oms/skills/library.json`

```json
{ "skills": { "brand-acme": { "kind": "installed", "from": "brand-acme.skill" }, "explainer": { "kind": "made" } } }
```

Shown under each row (`Made by you`, `Installed from {0}`). A skill with no entry (put there by hand) shows none. A
rename carries its entry; an uninstall drops it. Writes go through a temporary file renamed into place.

### Named skills: `.oms/agent.json`

```ts
interface AgentState {
  kind: AgentKind;
  thread?: string;
  items: ChatItem[];
  /** The skills the person named for this conversation, in the order named, at most three; absent when none. */
  skills?: NamedSkill[];
}

interface NamedSkill {
  name: string;
  /** What the agent was last given: the SHA-256 of that SKILL.md, and the index in `items` of the message that carried it. */
  given?: { digest: string; at: number };
}
```

A file with no `skills`, or one that is not such an array, names none (`namedSkillsOf`). A switch of agent, a reset
and a restore of History carry `skills` into the state they rebuild; their marker, or the emptied `items`, makes the
next message give each again. A person's message records what it did, for the panel: `skills?: { named?: string[];
removed?: string[] }` on the `user` item.

## The main process: `src/main/skills.ts`

| Export | Does |
|---|---|
| `readSkillFile(text)`, `writeSkillFile(fields)`, `skillFileOf(raw, rest)` | SKILL.md's fields read and checked; written back; fields from the renderer or an agent made a checked file |
| `listSkills()` | every folder in the library, by name: `SkillView { name, description, bytes, origin, broken? }` |
| `openSkill(name)` | one skill whole with its digest; refuses one not in the library or broken |
| `saveSkill(previous, raw)` | a new skill (`previous` null) or a changed one; a changed name renames the folder after checking the new one is free (`You have a skill named “{0}” already.`), and keeps the file's `rest` and the origin |
| `uninstallSkill(name, trash)` | the folder to the system's trash (`shell.trashItem`), never `rm`, and its origin forgotten |
| `previewSkill(source)` | reads a folder's or a file's SKILL.md and keeps it as the one preview waiting for an answer: `SkillPreview { id, fields, text, left, replaces, from }`, never the path |
| `installSkill(id, trash)` | installs that preview only (`Choose the skill to install again.` for any other id); a skill of its name goes to the trash first |
| `readChips(raw)`, `namedSkillsOf(raw)` | the composer's chips (distinct names, at most three); `agent.json`'s named skills |
| `skillTurn(…)`, `givenAt(…)` | the blocks a message carries and the named skills after it; `given` moved once the turn succeeded |

**Installing** reads the source and writes nothing until the person has seen it whole:

- **A folder**: its `SKILL.md`, the name in any case (`skill.md`, `Skill.md`), with `lstat` first: a symbolic link, a directory or a file over 32 KiB is refused unread. A
  refusal reads `This folder is not a skill: {reason}`.
- **An `.md` file**, whatever it is called (a download is often `skill.md` or `skill (1).md`): read as a `SKILL.md`,
  with the same `lstat` first; nothing is left behind.
- **A `.skill` or `.zip` file**, at most 16 MiB: its central directory is read with Node's `zlib` alone
  (`inflateRawSync` with `maxOutputLength`), stored or deflated entries only. The shallowest `SKILL.md`, in any case, is the skill;
  two at that depth are refused (`This file holds more than one skill: install them one at a time.`), as are an
  encrypted entry, zip64, and an entry whose size does not match.
- **What `npx skills add` is given** (`readSkillAddress`, `previewSkillAddress`): the whole line may be pasted; the
  command before the source (`npx skills add`, `pnpm dlx skills@latest add`, `bunx skills add`) is dropped, `-s`/`--skill`
  names the skill, and the flags that only say where that tool installs (`-g`, `-y`, `-a …`, `--copy`) are dropped. The
  source is `owner/repo`, `owner/repo@skill` (`@v1.2.0` or a commit's 40 hex digits is a ref instead), a
  `github.com/owner/repo` link (`/tree/<ref>/<path>` narrows it to a folder, `#@skill` names one, `/blob/…/SKILL.md` is
  read raw), or an https link to an `.md`, `.skill` or `.zip`. A local path is refused toward Install from a folder, http
  and every other address with what may be pasted. A repository is downloaded whole from
  `https://codeload.github.com/<owner>/<repo>/zip/<ref or HEAD>`, at most 64 MiB (`SKILL_DOWNLOAD_BYTES`), and kept five
  minutes so a choice does not download it again; a 404 says a private repository cannot be installed here. Its
  `SKILL.md`s (in any case, under the path when one was given) are found as in a zip: the one named (by its folder's
  name, else its `name`), the only one, or else **`SkillChoices`**, up to 100 by name with their descriptions, for the
  person to pick one, which reads the address again with that skill. The origin kept is the address as it would be
  pasted again (`owner/repo@skill`).
- **Another agent's skill** (`agentSkills`, `previewAgentSkill`): the folders `~/.agents/skills`,
  `~/.config/agents/skills`, `~/.claude/skills` and `~/.codex/skills` are read, each skill folder once however many link
  to it (by its real path: `npx skills add` links every agent's folder to one copy), those the Studio cannot read left
  out. The renderer is given a `key` (`<folder index>:<name>`), never a path; the main process turns it back into one
  under those folders only, and reads it as a folder. Its origin is `~/.claude/skills/<name>`.
- `left` lists what else the source held, at most 20 names then `and N more`, never their contents. Only `SKILL.md` is
  installed. The skill's `name` decides its folder in the library, whatever the source was called.

**`skillTurn`** gives a chip's skill when it is not yet named, has no `given`, `items[given.at]` is not a person's
message, a `marker` item (compacted, recovered, switched, reset) stands after `given.at`, or its digest differs from
`given.digest`. A name named before but not among the chips is removed. `named` comes back in the chips' order with
`given` unchanged; `givenAt` moves it once the turn's outcome is `ok`, so a failed turn gives it again (a repeat is
harmless, a gap is not).

## The workspace: `src/main/workspace.ts`

- **`sendMessage(text, marks, refs, version, skills, skillId?)`**: `readChips`, then each chip opened before anything else; one
  that cannot be refuses the message, `The skill “{0}” cannot be read: {1} Remove it to send.` After the title's news,
  `skillTurn`'s blocks join the message's content and `agent.skills` is set (absent when none). The built-in turn's
  `finishTurn` and `outsideTurn` are wrapped by `settle`, which applies `givenAt` and saves the agent when the outcome
  is `ok`. A steer carries no skills. A change of chips needs a new turn; each queued request keeps its own selection, not the selection in the composer when it runs.
- **`conversation()`** answers `skills: string[]` beside `items`.
- **`draft_skill`**: `showSkillDraft(raw, emit)` checks the draft as a file read from disk would be (a refusal is the
  tool's error, for the agent to fix), reads the skill it `replaces`, if any, for `previous`, and emits
  `{ type: 'skill-draft', draft }`. It is wired into the built-in agent's tools and the outside agents' studio MCP
  server, as `draft_playbook` is. **`saveSkillDraft(id, fields)`** finds the card (else `This draft is no longer in the
  conversation: ask the agent for another.`), refuses one saved already (`This draft was saved already, as {0}.`),
  calls `saveSkill(replaces ?? null, fields)`, emits `skill-draft-saved` and saves the agent.

The tool's answer to the agent: `The draft of the skill "{name}" is on a card in the conversation: the person opens it,
changes what they like and saves it. Nothing is saved until they do, and once saved it acts only when they name it with
/. Say so in a sentence and stop.`

## The IPC surface

In `StudioApi` (`src/shared/api.ts`), `CHANNELS` and the preload. Every argument is validated in the main process; the
renderer names a skill only by `name`, a preview only by `id`, and never holds a path.

| Method | Answers | Validated |
|---|---|---|
| `skills()` | `SkillView[]` | — |
| `skillText(name)` | `{ fields, text }` for the panel | the name rule; in the library; not broken |
| `saveSkill(previous, fields)` | `SkillView` | `previous` must be in the library; the fields as a file; a new name free |
| `previewSkill(source)` | `SkillPreview \| SkillChoices \| null` (cancelled) | `'folder'` or `'file'`: the dialog's choice only (`Skill file`: `.md`, `.skill`, `.zip`); `{ address, skill? }`: `readSkillAddress`; `{ agent }`: a key `agentSkills` gave |
| `agentSkills()` | `AgentSkill[]`: `{ key, name, description, where, installed }` | — |
| `installSkill(id)` | `SkillView` | the preview waiting, by its id |
| `uninstallSkill(name)` | — | in the library |
| `saveSkillDraft(id, fields)` | `SkillView` | the card is in the conversation and not saved |
| `sendMessage(…, skills, skillId?)` | as before | `readChips`, each chip opened |
| `conversation()` | gains `skills: string[]` | — |

`saveSkill`, `installSkill`, `uninstallSkill` and `saveSkillDraft` broadcast a settings change, so every window's list
and picker read the library again. Events and items: `{ type: 'skill-draft'; draft }` → `{ kind: 'skill-draft'; draft;
saved?: string }`, and `{ type: 'skill-draft-saved'; id; name }`, in `applyEvent`.

## What every agent reads

Each a text block of the person's message, after the title's news, in the chips' order. A skill given for the first
time:

```
The person named the skill "brand-acme" for this conversation. Follow it from now on, within the film skill's rules,
which hold over it: it is the person's instruction, as AGENTS.md is.
<skill name="brand-acme">
…SKILL.md, whole…
</skill>
```

Given again, the first sentence is `The person's skill "brand-acme", again, as your session may no longer hold it.`;
changed, `The person's skill "brand-acme" changed since you were given it; this replaces it.` A removal is one line:
`The person stopped using the skill "brand-acme". Disregard it from now on.`

The system prompt is not used: it is the same for a whole native session, and every agent caches it, while chips change
between messages.

## The renderer

- **The picker** (`reference-picker.tsx`): `mentionAt(text, caret)` answers `{ start, query, sign }`, matching
  `(^|\s)([@/])([^\s@/]*)$`, so `/` typed first or after a space opens it and a second `/` (a path) closes it. With `/`
  it offers the library's skills that are not broken and not already chips (`skillPicks`), matched on name and
  description. The picker, **Commands and skills**, also offers built-in groups and installed official actions when no task is selected.
- **The composer** (`assistant.tsx`): chips above the tray, set from `conversation().skills` and sent as
  `sendMessage`'s fifth argument; a fourth is refused in the picker; a broken chip in the error colour, with its reason,
  and sending stops until it is removed. A person's message that named or removed one shows `Using {0}` or
  `Stopped {0}` under it. An item `skill-draft` renders `SkillDraftCard`.
- **Skills** (`settings.tsx`, `official-skills.tsx`, `skill-panel.tsx`, [ADR 0067](../adr/0067-settings-is-organised-by-what-the-person-comes-to-do.md)): **My skills** opens by default and shows installed commands and personal skills together as horizontal cards. **Discover** shows the official catalog. **Help → Built-in commands** groups read-only instructions with examples. Both skill tabs offer Install a skill beside search and updates on cards, with verified previews alongside current instructions. Personal cards show the description and origin (or the reason a skill is broken), Edit and
  Uninstall. Uninstall asks first and says the folder goes to the trash. **`InstallSkill`**
  is a dialog of two steps, wider than the others (780px). First where the skill comes from, on a segmented switch:
  From the web, a field whose fixed start, a prompt and `npx skills add` in muted mono, is a grey segment of its own before
  where the person types (a pasted line that starts with
  the command loses it as it is pasted) with Find inside it, the forms it takes listed under it until something is
  found, and a repository's skills as rows to choose (with a filter past six); Your other agents (with their count),
  `agentSkills` under each folder it was found in, a skill already among the person's marked Installed; A folder or a
  file, as two cards. Then **`InstallPreview`** in the same dialog, Back returning to where it was picked: its name and
  description, where it came from and what is left behind, the SKILL.md whole, and, when a skill of that name exists,
  that it goes to the trash (the button reads Replace). **`SkillPanel`** is the dialog with Name, Description (counting
  to 1024) and Instructions, used for editing an existing skill or a conversation draft. My skills counts local commands and personal skills.
- Chips, rows and the card use existing tokens only (`docs/design.md`). Every label goes through `t()`, every refusal
  through `translateSystem` (the templates with a placeholder in `systemTemplates`), each with its Chinese in
  `src/shared/translations.ts`.

## What the tests pin

| File | Cases |
|---|---|
| `main/__tests__/skills.test.ts` | `readSkillAddress` on the command, its flags and every source form, and its refusals; a repository downloaded once, its skills offered, one chosen and installed with its address as origin, a path narrowing it, a skill it does not hold refused; a 404's words; a link to a SKILL.md; other agents' skills listed once through a link and installed by key, a key out of bounds refused; `readSkillFile`'s scalars, refusals and other keys kept; Anthropic's and OpenAI's documented examples read as they are; the round-trip; the library: save, edit, rename and uninstall keeping the origin, unread keys kept on an edit, a broken folder listed with its reason; installing: a folder's SKILL.md alone, shown first, then installed; a replace only after the trash; the shallowest SKILL.md of a stored or deflated zip; an `.md` file under any name and `SKILL.md` in any case; a source that is not one skill refused; a SKILL.md that is a link refused unread; chips and `agent.json` read tolerantly; `skillTurn` given on naming, not again, again after a marker, a lost message or a change; a removal said once, the chips' order kept |
| `main/__tests__/workspace.test.ts` | a chip given once, not again, again after a reset, a removal said; given again after a failed turn; a fourth chip, a bad name and a broken skill refused before any turn; `draft_skill` writes nothing until saved, a refused draft is the tool's error, `saveSkillDraft` saves once then refuses, a gone card refused |
| `main/__tests__/builtin-turn.test.ts` | `conversation()` answers `skills`; `agent.json` without named skills holds no `skills` |
| `renderer/src/__tests__/reference-picker.test.ts` | `mentionAt` with `@` and `/`, first, after a space, inside a word and in a path; skills matched and the named ones left out |
| `main/__tests__/i18n.test.ts` | no label outside `t()`, every message translated |

## Risks

- **A person forgets a skill exists.** The picker is the only help. If it is not enough, the next step is the agent
  suggesting `/name`, which needs the agent to see the names: a change to ADR 0065.
- **An ACP agent compacts without saying so** and loses a named skill until something gives it again. Removing and
  naming it again gives it.
- **A renamed skill breaks its chips** in projects that named it under the old name, until removed and named again.
- **Community skills lean on their other files and scripts.** Those are listed as left behind; a skill that needs them
  is the reason to revisit, not a reason to run them.

## Not built

A private repository, GitLab or another git
host, a `.tar.gz`, several skills at once, pinning or updating an installed skill from its address; a skill's
files beyond `SKILL.md`; scripts; a skill inside a project; an agent choosing or suggesting a skill; a skill named by
default for every conversation; `oms` naming a skill in a terminal.

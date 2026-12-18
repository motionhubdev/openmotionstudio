# Skills

> **Status:** Plan · **Updated:** 2026-12-17

How a person's own skills are built ([ADR 0065](../adr/0065-a-skill-is-used-only-when-the-person-names-it.md)): what
reaches the disk and where, each module's change, the IPC surface, the words every agent reads, the composer and the
Plugins page, what the tests pin, and the steps of two slices in order.

## Conclusion

A person keeps skills in a library beside their playbooks, `~/.oms/skills/<name>/SKILL.md`. A skill acts only when
the person names it with `/` in the composer, and then for the project's conversation until they remove it, at most
three at once. The Studio puts a named skill's text in the person's message, so every agent (built-in, Claude Code,
Codex, an ACP agent) gets it through the same code, and no agent chooses one. An agent may draft a skill on a card,
which only the person saves.

| Slice | What | Needs |
|---|---|---|
| 1 | **Name a skill**: the library, Plugins → Skills, `/` and the chips, the turn's blocks, `.oms/agent.json`'s `skills` | nothing |
| 2 | **An agent drafts one**: `draft_skill`, its card, its save | slice 1's library and panel |

Each slice is one branch and pull request that passes the gate (`pnpm typecheck && pnpm test && pnpm build`) on three
platforms, is driven in the app, and carries its CHANGELOG entry and its documents.

| Today | Becomes |
|---|---|
| Plugins → Skills lists the film skill | the film skill, then My skills: Import, New, Edit, Delete |
| `@` in the composer picks references (`reference-picker.tsx`) | `/` picks a skill through the same picker; chips above the tray hold the named ones |
| `.oms/agent.json` holds `kind`, `thread`, `items` | it also holds `skills`: the named ones and when each was given |
| a turn's message carries marks, references, the playbook's changes, the title's news | it also carries a named skill when it needs giving, and a removal |
| `draft_playbook` puts a playbook's draft on a card | `draft_skill` puts a skill's draft on a card |

New files: `src/main/skills.ts` (the library and the turn's blocks, pure where it can be),
`src/renderer/src/skill-panel.tsx` (the panel, My skills, the draft's card) and their tests. No new package, dependency,
setting or plugin kind.

## Terms

- **Skill**: a folder holding one `SKILL.md` in the Agent Skills format. Its `name` is its id everywhere.
- **Library**: `~/.oms/skills/`, or `OMS_SKILLS_DIR` (tests, as `OMS_PLAYBOOKS_DIR` is for playbooks).
- **Named**: a skill the person picked with `/` for the project's conversation, shown as a chip.
- **Given**: a named skill's text put in a message to the agent. A named skill is given once, and again only when the
  agent's session may no longer hold it or its text changed.
- **Broken**: a folder in the library whose `SKILL.md` is missing or refused, or a chip naming a skill no longer in the
  library. A broken skill is listed with its reason and cannot be named or sent.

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
| `name` | `^[a-z0-9]+(-[a-z0-9]+)*$`, at most 64 characters, equal to its folder's name in the library | `A skill's name is lowercase letters, digits and single hyphens, at most 64.` |
| `description` | 1 to 1024 characters, any language, one line once read | `A skill needs a description of at most 1024 characters.` |
| the text after the front matter | not empty once trimmed | `A skill needs its instructions after the front matter.` |
| the whole file | UTF-8, at most 32 KiB (`SKILL_BYTES`) | `A skill's SKILL.md is at most 32 KiB.` |
| other front matter keys | kept in the file byte for byte, never read | — |

**The front matter is read by `skills.ts` itself**, with no YAML library: the file opens with a line `---` and the front
matter ends at the next line `---`; `name` and `description` are read as a plain scalar, a single- or double-quoted one
(`''` and `\"` unescaped), or a block (`|`, `>`, with `-` or `+`) whose indented lines follow; a block's lines are
joined by a space for `>` and by a newline for `|`, and a `description` is then folded to one line. Any other key's
lines (indented under it) are kept as text. A front matter it cannot read so is refused with
`The front matter of SKILL.md cannot be read at line {n}.`

A skill is read whole each time it is listed, opened, named or given, and never cached across those, so an edit made
outside the Studio is what the next message gives. Nothing else in a skill's folder is written or read by the Studio.

### Named skills: `.oms/agent.json`

```ts
interface AgentState {
  kind: AgentKind;
  thread?: string;
  items: ChatItem[];
  /** The skills the person named for this conversation, in the order named (ADR 0065), at most three. */
  skills?: NamedSkill[];
}

interface NamedSkill {
  name: string;
  /** What the agent was last given: the SHA-256 of that SKILL.md, and the index in `items` of the message that carried it. */
  given?: { digest: string; at: number };
}
```

A file with no `skills`, or one that is not an array of such entries, names none (`agentOf` reads it as it reads
`thread`). A person's message records what it did, for the panel:

```ts
| { kind: 'user'; …; skills?: { named?: string[]; removed?: string[] } }
```

## The main process

### `src/main/skills.ts` (new)

```ts
export const SKILL_BYTES = 32 * 1024;
export const NAMED_SKILLS = 3;
export const skillLibrary = (): string => process.env.OMS_SKILLS_DIR || join(homedir(), '.oms', 'skills');

/** SKILL.md's fields, read and checked; `rest` is the front matter's other lines, kept as they were. Pure. */
export function readSkillFile(text: string): { name: string; description: string; body: string; rest: string };
/** A SKILL.md from its fields: `rest` written after name and description. Pure; readSkillFile(writeSkillFile(x)) is x. */
export function writeSkillFile(fields: SkillFields & { rest?: string }): string;

/** Every folder in the library, by name: each skill's name, description and size, or the reason it is broken. */
export async function listSkills(): Promise<SkillView[]>;
/** One skill whole, with its digest; throws when it is not in the library or is broken. */
export async function openSkill(name: string): Promise<{ fields: SkillFields; rest: string; text: string; digest: string }>;
/** A new skill (`previous` null) or a changed one, renamed with its folder when its name changes. */
export async function saveSkill(previous: string | null, fields: SkillFields): Promise<SkillView>;
/** A folder's SKILL.md copied into the library; what else the folder held, by name, left behind. */
export async function importSkill(folder: string, replace: (name: string) => Promise<boolean>, trash: (path: string) => Promise<void>): Promise<{ skill: SkillView; left: string[] } | null>;
/** A skill's folder moved to the system's trash. */
export async function deleteSkill(name: string, trash: (path: string) => Promise<void>): Promise<void>;

/** What a person's message gives of the named skills, and the named skills as they are after it. Pure but for `read`. */
export async function skillTurn(input: {
  chips: string[];
  named: NamedSkill[];
  items: ChatItem[];
  at: number;
  read(name: string): Promise<{ text: string; digest: string }>;
}): Promise<{ blocks: string[]; named: NamedSkill[]; said?: { named?: string[]; removed?: string[] } }>;
```

- **Writing** goes through a temporary file beside `SKILL.md` renamed into place. A changed name renames the folder
  first, after checking the new name is free, then writes the file; a rename that fails leaves the skill as it was.
  A save keeps the previous file's `rest`.
- **Importing** reads `<folder>/SKILL.md` with `lstat` first: a symbolic link, a directory or a file over 32 KiB is
  refused before it is read. Its `name` decides the library's folder, whatever the source folder is called. A name
  already in the library calls `replace(name)`: Cancel returns `null`, Replace moves the old folder to the trash first.
  `left` lists the folder's other entries, at most 20 names then `and N more`, never their contents.
- **Deleting** checks the name is in the library and calls `trash`, never `rm`.
- **`skillTurn`**: for each chip, the skill is **given** when it is not in `named`, has no `given`, `items[given.at]` is
  not a person's message, a `marker` item stands after `given.at`, or `read`'s digest differs from `given.digest`. A
  name in `named` but not in `chips` is **removed**. `named` comes back in the chips' order, with `given` unchanged:
  the caller moves it only once the turn succeeds (below).

### `src/main/workspace.ts`

- **`AgentState`** gains `skills?: NamedSkill[]`; `agentOf` reads it.
- **Where the state is rebuilt**, `skills: agent.skills` is carried: a restore of History (`state.agent = { kind:
  agent.kind, items: [] }`), a switch of agent and a reset. Their `given` needs no change: the switch's and reset's
  marker, and the restore's emptied `items`, make `skillTurn` give each again.
- **`handle(CHANNELS.conversation)`** answers `skills: (agent.skills ?? []).map((s) => s.name)` beside `items`.
- **`handle(CHANNELS.sendMessage, text, marks, refs, version, skills)`**: `skills` is read by `readChips` (an array of at
  most three distinct strings, each passing the name rule; else `At most three skills at once.` or
  `{name} is not a skill's name.`). Each chip is opened before anything else; one that cannot be is refused with
  `The skill “{0}” cannot be read: {1} Remove it to send.` A message with chips and no text is refused as an empty one
  is (`Write a message first.`). Then, after the title's news:

  ```ts
  const at = agent.items.length;
  const turn = await skillTurn({ chips, named: agent.skills ?? [], items: agent.items, at, read: openSkill });
  for (const block of turn.blocks) content.push({ type: 'text', text: block });
  const said: ChatItem = { kind: 'user', …, ...(turn.said ? { skills: turn.said } : {}) };
  agent.skills = turn.named;   // kept with the message, by the saveAgent each path already makes
  ```

  Once the turn's outcome is `ok`, every skill it gave gets `given = { digest, at }` and the agent is saved again; a
  turn that failed leaves `given` as it was, so the next message gives it again (a repeat is harmless, a gap is not).
  Both the built-in path and `outsideTurn` take `content` as it is, so every agent gets the same blocks.
- **A steer carries no skills**: `steerAgent` is unchanged; a chip added during a turn waits for the next message.
- **Slice 2: `showSkillDraft(raw, emit)`** beside `showDraft`: checks the draft with `readSkillFile(writeSkillFile(…))`
  (a refusal is the tool's error, for the agent to fix), reads the skill `replaces` names, if any, and emits
  `{ type: 'skill-draft', draft }`. `tools.draftSkill` is set beside `tools.draftPlaybook` for the built-in agent and in
  `studioTools` for the outside agents' MCP server.
- **Slice 2: `handle(CHANNELS.saveSkillDraft, id, fields)`**: finds the card in `agent.items` (else `This draft is no
  longer in the conversation: ask the agent for another.`), refuses one saved already, calls `saveSkill(replaces ??
  null, fields)`, emits `{ type: 'skill-draft-saved', id, name }` and saves the agent.

### `src/main/index.ts`

`skills`, `skillText`, `importSkill`, `saveSkill` and `deleteSkill` are handled beside `plugins`, needing no open
project. `importSkill` opens `dialog.showOpenDialog` (`openDirectory`) on the window that asked and asks Replace with
`dialog.showMessageBox`; `trash` is `shell.trashItem`. `saveSkill`, `importSkill` and `deleteSkill` broadcast a settings
change to every window, as `installPlugin` does.

### `src/main/agent/tools.ts` and `studio-mcp.ts` (slice 2)

```ts
{
  name: 'draft_skill',
  description:
    'Drafts a skill of the person\'s, only when they ask to keep a way of working as one (a skill is knowledge reused across films: brand rules, a way of explaining a subject, how to use a tool). The draft goes to a card they open to change and save; nothing is saved until they do, and a saved skill acts only when the person names it with / in a later message. To change one of their skills, give its name as replaces.',
  input_schema: { type: 'object', properties: {
    name: { type: 'string', description: 'lowercase-words-with-hyphens, at most 64.' },
    description: { type: 'string', description: 'One or two sentences: what it holds and for which films, at most 1024 characters.' },
    markdown: { type: 'string', description: 'Its instructions, in Markdown, under 32 KiB: what to do, not what was done in this film.' },
    replaces: { type: 'string', description: 'The name of the skill this draft changes, when it changes one.' },
  }, required: ['name', 'description', 'markdown'] },
}
```

`ToolContext.draftSkill?(draft)` answers: `The draft of the skill "{name}" is on a card in the conversation: the person
opens it, changes what they like and saves it. Nothing is saved until they do, and once saved it acts only when they
name it with /. Say so in a sentence and stop.` `draft_skill` joins `STUDIO_TOOLS` and `PROJECT_TOOLS` (a connection
check does not wait for it).

## The IPC surface

In `StudioApi` (`src/shared/api.ts`), `CHANNELS` and the preload. Every argument is validated in the main process; the
renderer names a skill only by `name` and never holds a path.

| Method | Answers | Validated |
|---|---|---|
| `skills()` | `SkillView[]`: `{ name, description, bytes, broken?: string }`, by name | — |
| `skillText(name)` | `{ fields: SkillFields, text }` for the panel | the name rule; in the library; not broken |
| `importSkill()` | `{ skill, left } \| null` (cancelled) | the dialog's folder only |
| `saveSkill(previous, fields)` | `SkillView` | `previous` null or in the library; `fields` as `readSkillFile` checks; a new name free |
| `deleteSkill(name)` | `SkillView[]` | in the library |
| `sendMessage(text, marks, refs, version, skills)` | as today | `readChips`, each chip opened |
| `conversation()` | gains `skills: string[]` | — |
| `saveSkillDraft(id, fields)` (slice 2) | `SkillView` | the card is in the conversation and not saved |

`SkillFields` is `{ name: string; description: string; body: string }`. New events and items: `{ type: 'skill-draft';
draft: SkillDraft }` → `{ kind: 'skill-draft'; draft: SkillDraft; saved?: string }`, and `{ type: 'skill-draft-saved';
id; name }` in `applyEvent`, where `SkillDraft` is `SkillFields & { id: string; replaces?: string; previous?: string }`
(`previous`, the body it changes).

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

The system prompt is not used: it is the same for a whole native session (Claude Code restarts when its skill changes,
and every agent caches it), while chips change between messages. The playbook's per-turn changes take the same route.

## The renderer

### `reference-picker.tsx`

- `mentionAt(text, caret)` answers `{ start, query, sign: '@' | '/' }`, matching `(^|\s)([@/])([^\s@/]*)$`: a `/` typed
  first or after a space opens the picker; a second `/` (a path) closes it.
- `Pickable` becomes a union: today's `{ group; ref; label; where? }`, or `{ group: 'Skills'; skill: string; label;
  where? }` with the description as `where`. `ReferencePicker` reads `pick.ref` only on the first. `matchPicks` puts
  `Skills` last in its order.
- `useSkills(open)` beside `useProjectFiles`: `window.studio.skills()` while the picker is open, and on a settings
  change.
- With `sign` `/`, the picker offers the library's skills that are not broken and not already chips. Its empty text is
  `No skills yet. Make or import one in Plugins → Skills.`; its aria label `Name a skill`.

### `assistant.tsx`

- `chips: string[]` state, set from `conversation().skills` when the panel opens, and sent as `sendMessage`'s fifth
  argument by `sendText` (a queued message takes the chips as they are when it is sent).
- `pick(chosen)`: a skill adds its name to `chips` (a fourth is refused with `At most three skills at once.` in the
  picker) and takes the `/` and its query out of the draft; a reference does what it does today.
- **Chips** above the tray: the skill's name and ×, `title` its description; broken (not in `useSkills`'s list, or listed
  broken) in the error colour with its reason. Removing one only changes `chips`.
- A person's message with `skills` shows a hint under it: `Using {0}` and `Stopped {0}`, names joined by commas.
- Slice 2: an item `skill-draft` renders `SkillDraftCard`.

### `skill-panel.tsx` (new)

- **`SkillPanel`**: a `Dialog` with Name, Description (counting to 1024) and Instructions (a monospace textarea), Save
  and Cancel. Save calls `saveSkill` (or `saveSkillDraft` for a card) and shows the main process's refusal under the
  field it names. For a draft that replaces a skill, Instructions shows the draft and a toggle to read the current text.
- **`MySkills`**: the library's rows (name, description, Edit, Delete), Import and New at the head, the empty state
  `Your own skills, named with / in a message. None yet.` Delete asks `Move “{0}” to the trash?` first. Import shows
  `Kept SKILL.md only. Left behind: {0}` when `left` is not empty.
- **`SkillDraftCard`** (slice 2): the draft's name and description, Open (the panel) and Save; once saved, `Saved as
  {0}. Name it with / to use it.`

### `settings.tsx`

The Skills tab renders the catalogue's skill rows as today, then `<MySkills />`; its count adds the library's skills
that are not broken.

### `styles.css`, translations

Chips and the draft card use existing tokens only (`docs/design.md`); `design.md` gains a sentence on the chips beside
the composer's tray. Every label above goes through `t()`, every error through `translateSystem`, each with its Chinese
in `src/shared/translations.ts` in the same change.

## What the tests pin

| File | Cases |
|---|---|
| `main/__tests__/skills.test.ts` (new) | `readSkillFile`: each refusal in the table; plain, quoted and block scalars; other keys kept byte for byte; Claude Code's and Codex's documented examples read as they are; `writeSkillFile` round-trips. The library in a temporary `OMS_SKILLS_DIR`: save new, edit, rename (the old folder gone, the new one whole), a taken name refused, a broken folder listed with its reason; import copies `SKILL.md` alone and lists the rest (21 entries → 20 and `and 1 more`), refuses a symbolic link and a 33 KiB file unread, Replace trashes the old first, Cancel changes nothing; delete calls `trash` with the folder. `skillTurn`: given on naming; not on the next message; again after each of the four markers, after `items` emptied, after its digest changed, each with its wording; a removal said once; chips' order kept |
| `main/__tests__/workspace.test.ts` | `sendMessage` with a chip: `agent.json` holds the name; `given` moved only on an `ok` outcome; a fourth chip, a bad name and a broken skill refused before any turn; `conversation()` answers the chips; a switch, a reset and a restore keep `skills`; an `agent.json` without `skills` read as none |
| `main/__tests__/builtin-turn.test.ts`, `outside-turn.test.ts` | the skill's block reaches the built-in agent's native message and an outside agent's session as the same text, after the title's news |
| `renderer/src/__tests__/reference-picker.test.ts` | `mentionAt` with `/` first, after a space, inside a word (none) and in a path (closed by the second `/`); skills matched by name and description and ordered last |
| `main/__tests__/i18n.test.ts` | as for every change: no label outside `t()`, every message translated |
| `scripts/test-studio.mjs` | import a skill folder, see it in Plugins → Skills, name it with `/`, send, see the chip and `Using …`, restart, see the chip again, delete it and see the chip broken |
| slice 2: `workspace.test.ts`, `skill-panel` | `draft_skill` writes nothing; a refused draft is the tool's error; `saveSkillDraft` saves once, then refuses; the card shows `Saved as …` after a reload |

## Implementation steps

### Slice 1: name a skill

1. **`skills.ts` and its tests**: `readSkillFile`, `writeSkillFile`, the library functions, `skillTurn`. Nothing calls
   it yet; `pnpm test` passes.
2. **The IPC surface**: `SkillView`, `SkillFields`, `NamedSkill` and the methods in `api.ts`, `CHANNELS`, the preload;
   the library's handlers in `index.ts` with the dialog and the trash.
3. **The turn**: `AgentState.skills`, `agentOf`, the three rebuilds, `conversation()`, `readChips`, the blocks in
   `sendMessage`, `given` on an `ok` outcome; the `workspace.test.ts` cases.
4. **Plugins → Skills**: `skill-panel.tsx`'s `SkillPanel` and `MySkills`, the tab in `settings.tsx`, the translations.
5. **The composer**: `mentionAt` and `Pickable`, `useSkills`, the chips, `sendText`'s fifth argument, the `Using` hint,
   the translations; the picker's tests.
6. **In the app**: `test-studio.mjs`'s case; driven by hand with the built-in agent and Claude Code (a named skill
   followed, removed, given again after Compress and after a switch).
7. **Documents and changelog**: `architecture.md` (`skills.ts` in the layout; the named skills in the agent's context),
   `plugins.md` (the Skills tab), `design.md` (the chips), this document's slice 1 marked built; CHANGELOG:

   ```
   ## 2026-12-xx — Your own skills, named with / in a message
   - **What:** Plugins → Skills keeps your own skills (a SKILL.md each, imported, made or edited there) in ~/.oms/skills/; typing / in a message names one for the conversation, and every agent is given it.
   - **Why:** Knowledge reused across films (brand rules, a way of explaining, a tool) had nowhere to live.
   - **Breaking:** None
   - **Upgrade:** Nothing
   - **Refs:** ADR 0065, docs/tech/skills.md
   ```

8. **The gate**, then the pull request.

### Slice 2: an agent drafts one

1. `draft_skill` in `tools.ts`, `ToolContext.draftSkill`, `STUDIO_TOOLS` and `PROJECT_TOOLS`.
2. `showSkillDraft`, the `skill-draft` events and items in `api.ts` and `applyEvent`, `saveSkillDraft` with its
   channel.
3. `SkillDraftCard` in `skill-panel.tsx`, rendered by `assistant.tsx`; the translations.
4. The tests; driven in the app with the built-in agent and Claude Code ("keep this as a skill").
5. This document rewritten to describe what was built (`Status: Current`), `architecture.md`'s tool list, the
   CHANGELOG entry, the gate, the pull request.

## Risks

- **A person forgets a skill exists.** The picker is the only help. If it is not enough, the next step is the agent
  suggesting `/name` in its answer, which needs the agent to see the names: a change to ADR 0065.
- **An ACP agent compacts without saying so** and loses a named skill until something gives it again. Removing and
  naming it again gives it; a Studio-side repeat every N turns waits until it is seen.
- **A renamed skill breaks its chips** in projects that named it under the old name: they show broken until removed
  and named again. Following a rename into every project would need the Studio to know every project that named it.
- **Community skills lean on their other files and scripts.** Those are listed as left behind on import; a skill that
  needs them is the reason to revisit, not a reason to run them.

## Not built

A skill from a zip, a URL or a catalogue; a skill's files beyond `SKILL.md`; scripts; a skill inside a project; an
agent choosing or suggesting a skill; a skill named by default for every conversation; `oms` naming a skill in a
terminal (a terminal agent uses its own skills there).

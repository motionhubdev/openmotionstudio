# Film titles

> **Status:** Current · **Updated:** 2026-12-16

What a film's title is, where it is kept, how it differs from its project folder, how each new film is named, and how
the person and any agent set or change the title during the conversation.

## Conclusion

A film has a **title** (作品标题), the name a person calls it by, apart from its **folder** (目录名), where it lives on
disk. The title is any line of text in any language, starts empty, and changes as the film finds its shape in the
conversation; the folder is named once when the project is made and never renamed because the title changed.

**The title is the first heading of `film.md`**, the brief at the project's root that the film skill already opens with
`# <the film's title>`. No new file: it is read by the Studio, written by the person, the Studio or an agent, kept in
git, and carried in a film file (`.oms`) with the rest of the project.

**Who changes it, and how:**

- **The person names it** (in the editor's header, on Home, or by telling the agent "标题改成《…》"): it is written at
  once.
- **The person asks the agent for one** ("起个标题", "换个名字"): the agent answers with up to three candidates on a card;
  one click uses one.
- **The agent thinks of a better one by itself**: it proposes on the same card and never writes it unasked.
- **Whatever writes it, the Studio notices the change** and shows it in the conversation with **Change back**, so a title
  never changes silently.

The title is what the Studio shows for the film everywhere: Home, the window, the export and film-file save dialogs,
the MP4's metadata, the earlier films of a playbook, and a playbook saved from the film.

## Why

- **A film is named in the conversation, not at the start.** On Home a person writes a brief ("做一个 30 秒的咖啡店开业视频"),
  not a title; the name settles after a few drafts and often changes when the idea does. Today the folder name, taken
  from the brief's first line or `film-xxxxxx`, is the only name the Studio shows.
- **A folder is a poor title.** It cannot hold `/ : * ? " < > |`, ends without a dot or space, and renaming it moves
  every path the agent, the preview and the history hold: today Rename is refused while a task runs. A title can change
  at any moment without touching a path.
- **`film.md` already holds the title.** The skill has every agent write `# <the film's title>` before film.tsx; the
  Studio just never reads it. Reading it gives existing films their titles at once and adds no file, no format and no
  new state to carry.
- **The agent knows the film best but the name is the person's.** An agent that renames the film on its own surprises
  them on Home; one that cannot change it when asked is in the way. A card is the Studio's existing way to put a
  suggestion to the person (`add_rule`, `propose_change`).

## The title and the folder

| | Title | Folder |
|---|---|---|
| What it is | The film's name for people | Where the project is on disk |
| Kept in | The first `# ` heading of `film.md` | The file system |
| Characters | One line, any language, 1–80 characters | One folder name every system holds (`folderName`) |
| Changes when | The person sets it; the agent writes one the person named; the person picks one from a card | Only when the person chooses **Rename folder…** with no task running |
| Shown | Home's card, the window title, the editor's header, dialogs' default file names, the export's metadata | Home's card as a second line, Reveal in folder, the project's path |

A film with no title (no `film.md`, or one without a `# ` heading before its first other content) is shown by its
folder name, in a muted style, and the agent is told it has none.

The film's on-screen text is not its title. A title card drawn in `film.tsx` is the agent's code like any other text;
when the title changes and the film shows the old one on screen, the agent offers to change it there as an ordinary
edit.

## `film.md` holds the title

```markdown
# 晨光里的第一杯
- For: 咖啡店开业，朋友圈和视频号，30 秒，竖屏
- Takeaway: …
```

- **Read.** The title is the text of the first line of `film.md` that starts with `# `, when no other non-blank line
  comes before it; trimmed, at most 80 characters, inline Markdown left as written. A `film.md` that is a link is not
  followed, as the Studio already does.
- **Written by the Studio** (the person's edit, or a pick from a card): it replaces that first line, or puts a
  `# <title>` line on top of the file when it has none, or creates `film.md` with only that line. The rest of the file is
  kept byte for byte, the write is atomic and is recorded in History as the person's change, so it can be taken back.
- **Written by an agent** as part of `film.md`, under the rules below. The skill tells every agent to keep the
  current title line as it is when it rewrites the brief, and to read `film.md` again before writing it.
- **Watched.** At the end of each turn, and when the file changes outside a turn, the Studio compares the title with the
  one it last knew. A change it did not make itself shows in the conversation as *Title changed to 《…》* with
  **Change back**, and Home and the window follow.

No `.oms/` state, no new entry in a film file, no ADR-level format: `film.md` was already the person's, the agent's and
the film file's.

## Naming a new film

Each way a project is made gives its folder and its first title by one rule: **the folder is named from what is known
when it is made, in the person's words where there are some; the title is left empty unless something already is a
title.** The folder keeps the current numbering on a clash (` 2`, ` 3`, …).

| How it is made | Folder | First title |
|---|---|---|
| New film, blank | `film-<6 letters>` (as now) | none |
| New film from Home's prompt | the brief's first line, cut at 40 characters at a word's end (`filmName`, as now) | none: a brief is not a title |
| From a built-in or catalog playbook | `<playbook name> <YYYY-MM-DD>` | none |
| From one of My playbooks (an episode) | `<playbook name> <YYYY-MM-DD>` (as now) | none; the agent proposes one in the playbook's form (below) |
| Import a film file (`.oms`) | the file's name (as now) | its `film.md`'s, else none |
| Open an existing folder | the folder as it is | its `film.md`'s, else none |
| Duplicate | `<folder> copy` (as now) | the original's, since `film.md` is copied |

A built-in playbook's film is dated like an episode, so the second film from one playbook is
`咖啡店开业 2026-12-16` rather than `咖啡店开业 2`. A playbook's own files never hold a `film.md` (it is left aside by
`start_from_film` already), so a film from a playbook starts untitled.

**A playbook's naming.** A recurring film often has a fixed title form ("《周报》第 12 期", "v2.4 发布说明"). That is a
House rule like any other: the person says it once, the agent puts it to them with `add_rule`, and every later film's
agent proposes titles in that form. No new playbook field.

## The person and the agent change the title

### The three ways

| What happens | Example | What the agent does | What the person sees |
|---|---|---|---|
| The person names the title | "标题改成《晨光里的第一杯》" | Writes it as `film.md`'s first heading, at once | *Title changed to 《…》* · **Change back** |
| The person asks for a title | "帮我起个标题" | `propose_title` with two or three candidates | A card to pick one |
| The agent has a better one | after the film changes direction | `propose_title` with one, or up to three | A card to pick one |

The agent writes a title itself **only when the person gave its exact words**, or told it in so many words to pick and
set one ("你定一个直接改上"). In every other case it proposes. The Studio cannot tell these apart, so the skill states
the rule and the change notice is the person's guard: a title written unasked is one click from undone.

### `propose_title`

One of the Studio's tools: in the built-in agent's tool list and among `STUDIO_TOOLS` on the Studio's MCP server for
Claude Code, Codex and every Agent Client Protocol agent, so it behaves the same whichever agent the person picked.

| Field | Required | What it is |
|---|---|---|
| `titles` | yes | One to three candidate titles, the recommended first; one line each, in the film's language |
| `why` | no | A line on what they draw on, which the card shows |

It asks and does not wait: the tool returns at once ("Put to the person; their answer comes with their next message"),
and the agent goes on with its turn. The answer reaches the agent as a short note with the next message, as a playbook
change does: *The person used the title "…"* or *The person kept the title "…"*. A call whose titles are empty, span
lines, exceed 80 characters or are all the current title is refused with the reason, and no card is shown.

### When the agent proposes

The film skill and the tool's description tell every agent:

- **When the film has found its direction** and has no title yet, typically after the first draft the person did not
  reject, not in the first reply to a brief.
- **When the direction changes**: a new subject, audience or tone, or a title that no longer describes the film.
- **When the person asks** for a title or for another one: two or three that differ in kind (a name, a line, a
  question), not three spellings of one.
- **At most one card a turn**, and not again after *Not now* unless the film changed direction or the person asks.
- **In the playbook's form** when a House rule gives one.
- **In the film's language**, short, a name and not a sentence; never translated.

The agent reads the title in `film.md`. When the person changed it or answered a card since their last message, that
message carries a `<film-title>` note with the title as it now is and what they did, beside the playbook's changes, so no
agent proposes against, or writes over, a title it has not read.

### The card

```
┌──────────────────────────────────────────────┐
│ A title for this film                        │
│  ● 晨光里的第一杯                              │
│  ○ 第一杯，从今天开始                           │
│  ○ 开门的那一刻                                │
│ From its opening shot and the shop's line.   │  ← why, if given
│ Now: 咖啡店开业视频 (folder name)              │
│                                              │
│ [ Use this title ]  [ Edit… ]  [ Not now ]   │
└──────────────────────────────────────────────┘
```

- **Use this title** writes the chosen candidate into `film.md`; the card turns into *Title set to 《…》* with
  **Change back**, which restores the previous title (or none) while it is still the current one.
- **Edit…** opens the chosen candidate in a field; saving uses the edited text, and the agent is told the title the
  person used.
- **Not now** closes it as *Kept 《current》*.
- **One open card at a time.** A new proposal replaces an open one, which then reads *Replaced by a later suggestion*.
- The card blocks nothing: the person keeps chatting, and an unanswered card stays usable after the turn, after reopening
  the project and in another window, as an item of the conversation (`.oms/agent.json`).
- It does not count as the task *waiting for your answer* on Home; a title is never urgent.

The card's labels are English in the code, translated through `t()`; the titles on it are not translated.

## The person sets the title in the Studio

- **In the editor's header**: the title is shown at the top of the project view; a double-click edits it in place,
  Enter saves, Escape leaves it. Clearing it removes the heading and leaves the film untitled.
- **In the project's menu**: **Rename…** now edits the title (and works while a task runs), and **Rename folder…** is
  today's rename, still refused while a task runs. Home's card shows the title, with the folder's name on hover.
- **In `film.md` itself**: the person may edit the file in any editor; the Studio picks the change up as above.
- A title the person sets is told to the agent with the next message, so it does not propose over it unasked.

## Where the title shows

- **Home** reads each project's title when it lists projects, as it reads its cover; `projects.json` holds no title.
- **The window** is titled `<title> — OpenMotionStudio`.
- **The export.** The MP4 and film-file save dialogs default to `<title>.mp4` / `<title>.oms`, made a file name
  (`folderName`'s rules), else the folder name as now. The MP4 gets the title as its `title` metadata tag.
- **A playbook's earlier films** are listed by their titles, else their folder names, for the person and for the agent.
- **A playbook made from the film.** `draft_playbook` names the playbook for the film's title, else the folder name,
  when the agent gives no name; the person can still change it on the draft's card.
- **`oms`** carries it in `oms pack` with `film.md`, as now. Nothing else in `oms` changes.

Nothing is sent anywhere: a title leaves the computer only inside a film file the person saves, or the MP4 they export.

## Out of scope

- Renaming the folder when the title changes, or offering to. The folder stays where the person and their tools found it.
- A description, tags or a cover caption for the film; a film's page on motionhub.dev or openmotion.studio.
- Titles in other languages for one film.
- A card in a terminal session of `oms` without the Studio: there the agent proposes in its reply and writes `film.md`
  when the person picks.

## What it costs

- **An agent can change the title without asking**, since `film.md` is a file it writes. The rule is in the skill, and
  the change notice with **Change back** makes any such change visible and one click from undone; it is not prevented.
- **A title picked on a card mid-turn can be overwritten** by the agent rewriting `film.md` from an older read. The skill
  has it read the file again before writing, and the notice shows the change if it happens.
- **A heading is a looser format than a field.** A person's `film.md` that opens with another heading ("# Notes")
  reads as that title; they change it as any title. Existing films gain the titles their agents wrote, unasked at the
  time; the person sees them on Home and renames any they dislike.

## Open questions

1. **The brief's folder name.** Keep naming a film's folder from the brief's first line (readable in Finder, but long
   and sentence-like), or name every new folder `film-<6 letters>` now that the title carries the name. Recommended:
   keep the brief's, as today.
2. **Counting.** Whether `title_proposed` and `title_used` join ADR 0025's fixed list of anonymous events, to learn
   whether agents propose at the right moment.

## What was built

1. The title read from `film.md` and written by the Studio (recorded in History); shown in the editor's header,
   the window, Home and its tasks; **Rename…** and **Rename folder…** in the project's menu; the title divider with
   **Change back** at the end of a turn that changed it; the export and film-file dialogs' default names; the title read
   again when the window is focused, for a `film.md` changed in another editor.
2. `propose_title` for the built-in agent, its card (a conversation item, `title-proposal`, answered through
   `answerTitle` whenever the person likes, a used title changed back from it), the `<film-title>` note with the
   next message after the person changed the title or answered a card, and the film skill's rules on when to write and
   when to propose; `oms`'s skill has the terminal's form of them, candidates in the reply.
3. The same tool among `STUDIO_TOOLS` on the Studio's MCP server for Claude Code, Codex and ACP agents,
   left out of Codex's connection check as the other later tools are.
4. The MP4's `title` tag (`exportFrames`' `title`); a playbook's earlier films listed by their titles
   (`earlierFilms`); `draft_playbook`'s name defaulting to the title; a built-in playbook's film named
   `<playbook name> <YYYY-MM-DD>`, as an episode is (`playbookInWorkspace`).

[The creator's workflow](../tech/creator-workflow.md) says how the Studio reads `film.md`.

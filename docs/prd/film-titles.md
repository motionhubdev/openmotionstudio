# Film titles

> **Status:** Current · **Updated:** 2026-12-26

What a film's title is, where it is kept, how it differs from its project folder, how each new film is named, and how
the person and any agent set or change the title during the conversation.

## Conclusion

A film has a **title** (作品标题), the name a person calls it by, apart from its **folder** (目录名), where it lives on
disk. The title is any line of text in any language, starts empty, and changes as the film finds its shape in the
conversation; the folder is named once when the project is made and never renamed because the title changed.

**The confirmed title is the first heading of `film.md`**, the brief at the project's root. It travels in a film file
(`.oms`) with the project. Before confirmation, a new Studio project has a separate **provisional title**: a working
label for finding the project, not a heading, a file name or permission for an agent to set a title.

**Who changes it, and how:**

- **The person names it** (in the editor's header, on Home, or by telling the agent "标题改成《…》"): it is written at
  once.
- **The person asks the agent for one** ("起个标题", "换个名字"): the agent answers with up to three candidates on a card;
  one click uses one.
- **The film has a clear direction but no confirmed title**: the agent proposes on the same card. Its first choice
  can improve the working label once; the person still decides whether to use it.
- **Whatever writes the confirmed title, the Studio notices the change** and shows it in the conversation with **Change back**, so a title
  never changes silently.

The title is what the Studio shows for the film everywhere: Home, the window, the export and film-file save dialogs,
the MP4's metadata, the earlier films of a playbook, and a playbook saved from the film.

## Why

- **A film is named in the conversation, not at the start.** On Home a person writes a brief ("做一个 30 秒的咖啡店开业视频"),
  not a title. That first line might even be a link. It should not become a permanent folder name.
- **A folder is a poor title.** It cannot hold `/ : * ? " < > |`, ends without a dot or space, and renaming it moves
  every path the agent, the preview and the history hold: today Rename is refused while a task runs. A title can change
  at any moment without touching a path.
- **`film.md` already holds the title.** A working label must not turn into a confirmed title merely because the
  agent rewrites the brief or the person shares a film file.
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

With no confirmed title, a project that has `.oms/provisional-title.json` shows **Untitled** (未命名) alongside the
working label, or just the localized status if the label is empty. The status is UI, not part of the stored string.
A confirmed title literally named “Untitled” is still confirmed. Without either title, existing projects, imports and
copies fall back to their folder name.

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

The optional provisional label is a JSON string local to Studio, not a second source of truth for a confirmed title.
See [ADR 0071](../adr/0071-project-folders-and-provisional-titles.md).

## Naming a new film

Studio reserves fresh folders by prefix and local date. Each prefix starts at `01` each day; numbers can grow past
`99`. The project path never includes the person's prompt, a URL or the name of an attachment.

| How it is made | Folder | First title |
|---|---|---|
| New film, blank | `OMS-YYYYMMDD-NN` | empty working label |
| New film from Home's prompt or attachments | `OMS-YYYYMMDD-NN` | provisional, never confirmed from a brief |
| From a built-in, catalog or personal playbook | `<safe playbook name>-YYYYMMDD-NN` | provisional; propose a title in the playbook's form |
| Import a film file (`.oms`) | the file's name (as now) | its `film.md`'s, else none |
| Open an existing folder | the folder as it is | its `film.md`'s, else none |
| Duplicate | `<folder> copy` (as now) | the original's, since `film.md` is copied |

For example, two projects made from **Motion Design** on the same day can be `Motion-Design-20261226-01` and
`Motion-Design-20261226-02`. The prefix is the playbook's name, not its ID or the word “PLAYBOOK”.

The initial working label uses the playbook's display name or a short topic from the brief, skipping slash commands
and URLs. For a link without a topic, the account name or host can stand in; the URL's query is not part of the
label. Without a useful subject the label is empty.

**A playbook's naming.** A recurring film often has a fixed title form ("《周报》第 12 期", "v2.4 发布说明"). That is a
House rule like any other: the person says it once, the agent puts it to them with `add_rule`, and every later film's
agent proposes titles in that form. No new playbook field.

## The person and the agent change the title

### The three ways

| What happens | Example | What the agent does | What the person sees |
|---|---|---|---|
| The person names the title | "标题改成《晨光里的第一杯》" | Writes it as `film.md`'s first heading, at once | *Title changed to 《…》* · **Change back** |
| The person asks for a title | "帮我起个标题" | `propose_title` with two or three candidates | A card to pick one |
| The untitled film has a direction | after a draft establishes the subject | `propose_title` with one to three candidates | A card to pick one |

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

- **Once the film has a clear direction** and no confirmed title, offer a card, not in the first reply to a brief.
  The first proposal can refine the
  working label with its recommended candidate; later cards do not keep renaming the project.
- **When the person asks** for a title or for another one: two or three that differ in kind (a name, a line, a
  question), not three spellings of one.
- **No repeated prompts.** Do not repeat a pending or declined proposal or revisit a confirmed title unless asked.
- **In the playbook's form** when a House rule gives one.
- **In the film's language**, short, a name and not a sentence; never translated.

The agent reads the confirmed title in `film.md`. Studio supplies provisional context separately as data, not
instructions. When the person changed the title or answered a card since their last message, that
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
│ Now: 咖啡店开业视频                            │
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

- **In the editor's header**: a double-click edits the title in place. Enter confirms even the unchanged provisional
  label, while leaving the field untouched and moving focus does not. Escape cancels. Clearing the confirmed title
  removes the heading and leaves the film untitled.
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

Naming a project needs no separate model request. The agent receives naming context with the conversation.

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

- **Counting.** Whether `title_proposed` and `title_used` join ADR 0025's fixed list of anonymous events, to learn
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
   (`earlierFilms`); `draft_playbook`'s name defaulting to the title.
5. Numbered project folders and a local provisional title separate from the confirmed heading.

[The creator's workflow](../tech/creator-workflow.md) says how the Studio reads `film.md`.

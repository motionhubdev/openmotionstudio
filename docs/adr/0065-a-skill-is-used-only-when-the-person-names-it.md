# 65. A skill is used only when the person names it

> **Status:** Accepted · **Date:** 2026-12-17

How a person's own skills reach an agent: what a skill is on disk, where it lives, who makes one, and when an agent
is given it. [Skills](../tech/skills.md) is the technical plan.

## Context

Every agent is given one skill, the film skill, a required plugin from the Studio's catalogue
([ADR 0028](0028-the-studios-providers-and-skills-are-plugins-of-its-own.md),
[ADR 0029](0029-a-plugin-is-installed-from-a-catalogue-the-studio-trusts.md)). A person has knowledge to reuse across
films that neither a motion (the look) nor a playbook (how one kind of film is made, read by every film made from it)
holds: a brand's rules, a way of explaining a subject, how to use one of their tools. Claude Code and Codex keep such
knowledge as skills, folders holding a `SKILL.md` in the open Agent Skills format, and choose one themselves from its
description.

Three things stand in the way of doing the same here:

- The Studio switches off the person's own skills, hooks and memories in Claude Code and Codex
  ([ADR 0030](0030-a-coding-agent-is-a-plugin-on-a-protocol-the-studio-speaks.md), the agent harness), so that the
  film skill's rules ([ADR 0026](0026-a-motion-decides-the-look-not-what-a-film-may-claim.md)) are the ones that hold.
- A skill an agent chooses for itself is a second concept beside the playbook, which an agent also reads on its own;
  a person could not tell which of the two is acting.
- A skill an agent may write and later read unasked lets a page the agent read once reach every later film unseen:
  the reason a playbook's lessons reach no agent until the person promotes them.

## Decision

- **A skill is a folder holding one `SKILL.md`** in the Agent Skills format: front matter with `name` (lowercase
  letters, digits and hyphens, at most 64, the folder's name) and `description` (at most 1024 characters), then the
  skill's text, at most 32 KiB in all. Only `SKILL.md` is kept. A skill's other files and its scripts are not copied,
  read or run, and importing one says which files were left behind. A skill is data only.
- **The person's skills live in their library, `~/.oms/skills/<name>/`** (`OMS_SKILLS_DIR`), beside their playbooks.
  They are not plugins: `userData/plugins/` keeps only what the catalogue's digests check. The film skill stays the
  required plugin it is.
- **A skill is used only when the person names it.** Typing `/` in the composer opens a picker of their skills by name
  and description. A named skill is in effect for the project's conversation until the person removes it: it shows as
  a chip above the composer and is kept in `.oms/agent.json`, at most three at once. No agent is given the list of the
  person's skills, and no agent chooses one.
- **The Studio gives a named skill in the person's message**, the same way for every agent: whole, in the message that
  names it, and again whenever the agent's session may no longer hold it (after a compaction, a recovery, a switch of
  agent or a reset) or its text has changed. Removing a chip tells the agent with the next message. A named skill is
  the person's instruction, as `AGENTS.md` is: the film skill's rules hold over it.
- **The person's own skills in Claude Code, Codex and an ACP agent stay off.** The Studio's `/` is its own picker,
  never the agent's slash command.
- **A skill is installed, made or drafted, and saved only by the person.** Plugins → Skills lists every skill
  installed, the film skill first, and installs one from what `npx skills add` is given (`owner/repo`, `owner/repo@skill`,
  a GitHub link, or a link to a `SKILL.md` or a zip), which the main process downloads itself rather than running that
  tool; from a skill another agent keeps in the home folder (`~/.agents/skills`, `~/.config/agents/skills`,
  `~/.claude/skills`, `~/.codex/skills`); or from a folder, a `SKILL.md` under any name (an `.md` file), or a `.skill`
  or `.zip` file chosen in a dialog. Only its `SKILL.md` is taken out, and it is shown whole with what is left behind
  before anything is written. It makes a new skill, edits one, and uninstalls one, whose folder goes to the system's
  trash. `~/.oms/skills/library.json` records how each was added (made or installed, and from which address, folder or
  file's name), for the page alone. An agent drafts a new skill or
  a change to one with `draft_skill`, which puts the draft on a card; nothing is written until the person saves it
  there.

## Consequences

- Easier: one rule a person can see, a skill acts when they name it and a playbook when a film is made from it;
  every agent gets a skill the same way, with no protocol of its own; a saved skill reaches no agent unnamed, so a draft
  an agent was led to write cannot act alone; skills written for Claude Code or Codex, and Claude's `.skill` files, install as they are.
- Harder: a person has to remember a skill to use it, and the picker is the only help; a skill that should hold for a
  whole conversation is named once per conversation; a skill whose text leans on its other files or scripts loses
  them; an agent that compacts without saying so (an ACP agent) may forget a named skill until it is given again.
- Expensive to change: `~/.oms/skills/<name>/SKILL.md` as where a person's skills live, and `SKILL.md` as their
  format; the named skills kept in `.oms/agent.json`.
- Left for later: a catalogue of recommended skills on openmotion.studio, installed from the page as playbooks are
  from theirs ([ADR 0048](0048-templates-travel-as-omt-from-openmotion-studios-catalog.md)).
- Rules out: an agent choosing a skill from its description; a skill's scripts run by the Studio; skills inside a
  project; a person's skill installed as a catalogue plugin; the Studio running `npx skills` or any installer; a
  private repository, or a host other than GitHub for a repository.
- Costs: the Studio reaches GitHub (`codeload.github.com`) or the link's host when the person asks to install from an
  address, and a repository's whole zip, up to 64 MiB, is downloaded to read one `SKILL.md` out of it. What it installs
  is text the person read first, as from a file.

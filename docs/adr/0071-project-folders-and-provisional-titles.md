# 71. Project folders and provisional titles

> **Status:** Accepted · **Date:** 2026-12-26

How should Studio name a new project before its creator knows what to call the film?

## Decision

Separate the stable project path, the working label and the confirmed film title. This replaces only the naming
rule in [ADR 0015](0015-new-projects-live-in-a-default-workspace.md), not the workspace or reservation policy.

- A new folder is `<prefix>-YYYYMMDD-NN` in local time. The prefix is `OMS` or the playbook's display name in
  NFC, keeping letters, numbers and combining marks, collapsing separators and punctuation to single hyphens,
  trimming edge hyphens and limiting it to 40 code points. An empty prefix falls back to `OMS`.
- For that prefix and day, take one more than the highest existing suffix, starting at `01`, with at least two
  digits. Reserve the folder by exclusive creation and retry on a collision. Never move existing projects.
- `.oms/provisional-title.json` holds a JSON string. An empty string means a new project with no working label;
  absence means there is no provisional state. Without a confirmed title, the former shows the localized Untitled
  status and the latter falls back to the folder name. The localized status never becomes part of the label.
- A leading `# ` heading in `film.md` always wins. The first title proposal can refine the provisional label once;
  a proposal does not confirm a title. Only the person's choice or explicit instruction does that.

## Trade-offs

A URL or prompt no longer becomes a permanent path. A person can find a work in progress in Studio without
mistaking a suggestion for their decision. The sequence is a workspace convenience, not a permanent identifier:
removing the last folder can free its number. A copy or archive without Studio state keeps the confirmed heading
but not the working label.

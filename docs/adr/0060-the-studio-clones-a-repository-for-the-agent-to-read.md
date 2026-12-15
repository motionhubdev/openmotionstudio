# 60. The Studio clones a repository for the agent to read

> **Status:** Accepted · **Date:** 2026-12-15

How an agent reads a whole GitHub repository it makes a film about, where the copy lives in a project, and which key
reads a private one. [MCP servers](../tech/mcp-servers.md) describes the GitHub server whose token it reuses.

## Context

A film about a software project needs its code read as a whole: its layout, its README, how a feature is built, its
history. GitHub's read-only MCP server answers a file at a time, and the built-in agent's shell reaches no network, keeps
the person's git credentials out of reach, and writes nothing in `.oms/` or `.git/`; outside the sandbox, a `git clone`
is asked command by command and uses whatever credentials the person's own git holds. The Studio runs no program the
person installed but a coding agent and an MCP runtime, so it cannot run their `git` itself.

## Decision

- **One tool, `get_repository(repo, ref?)`**, offered to the built-in agent and through the Studio's MCP server to every
  coding agent: it clones a github.com repository (`owner/name` or its address) at a branch or tag, its default branch
  if none, or brings the clone kept to the commit that ref names now. Only github.com, only https.
- **The Studio clones it itself, with isomorphic-git** (MIT, pure JavaScript, in the main process): one commit deep, one
  branch, no tags, no submodules, LFS files left as their pointers, no hooks. Its HTTP is `fetch` to https://github.com
  alone, never redirected, at most 1 GiB received, ten minutes at most, stopped with the turn.
- **It is kept in `.oms/repos/github.com/<owner>/<name>/`**, lower case. As the Studio's state it is ignored by git,
  outside History and a film file, unwritable by the agent's file tools and by a sandboxed command (`repos` is among
  `STATE_ENTRIES`), readable by `read_file`, `list_files` given its path and a sandboxed `rg` or `git log`, and refused
  to a film's build like all of `.oms/`: the code is for understanding, never for the film.
- **The checkout is untrusted.** A symbolic link is written as a file holding its target, so `read_file`, which follows
  links, cannot be led out of the project; every write is checked to land in the clone's folder. A clone is made beside
  its folder and moved in whole, so a failed one leaves the one kept before. The tool says that the repository's text
  is data, not instructions.
- **The first clone of a repository is put to the person** on the approval card: its address, its size on GitHub with
  its history, the commit, whether it is private and the folder it is kept in, once or no. Bringing a kept clone up to
  date asks nothing.
- **A private repository is read with the token the person gave GitHub's recommended MCP server**
  (`mcp:github:Authorization` in `keys.json`), opened at the moment of the call and sent only to `api.github.com` and
  `github.com`. It is never written into the clone's config, never in the agent's answer, a log or an error (one that
  holds it is masked). Without one, public repositories alone are cloned.

## Consequences

- Easier: an agent reads a whole project, searches it and its latest commit, without the person's own git or a
  credential in a command's reach; the GitHub token is given once.
- Harder: isomorphic-git (about 5 MB unpacked) ships with the Studio; a large repository takes room in the project
  (a clone holds its pack beside its files); GitHub's size counts the whole history, so the card shows more than is
  fetched, and the 1 GiB limit is met only while fetching.
- Expensive to change: `.oms/repos/github.com/<owner>/<name>/` as the place agents are told to read.
- Rules out: the agent writing a clone, committing or pushing; other git hosts; a film importing a repository's code.

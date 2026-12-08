# 37. The built-in agent runs commands in a sandbox, and asks beyond it

> **Status:** Accepted · **Date:** 2026-12-07

Whether the built-in agent may run commands, and what keeps a command from doing harm the person did not allow.

## Context

Making video needs programs the Studio does not have a tool for: ffmpeg beyond `use_media`'s cuts, Python for a chart
or a sound, Blender for a render, ImageMagick for a picture. Outside agents already run them, each in its vendor's
sandbox with an approval for what goes beyond it ([ADR 0008](0008-the-persons-own-coding-agent.md)); the built-in agent
cannot. [ADR 0003](0003-a-built-in-agent-on-the-persons-own-model.md) planned "a `shell` that asks first", and ADR 0008
left shells waiting "until a permission route is settled". The route is the approval card outside agents already use
(`Approval`, `answerApproval`): allow once, for this session, or deny, as each request offers.

A command is the model's, as a film's code is ([ADR 0004](0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md)).
Asking before every one would make the person approve dozens of `ffmpeg` runs a turn, and teach them to approve without
reading. Running every one unasked would hand the model the person's files, keys and network.

How the two coding agents the Studio drives do it (December 2026, from their public documentation and packages):

- **Codex** (Apache-2.0). macOS: `/usr/bin/sandbox-exec` with a Seatbelt profile that lets a command read the computer
  and write only the workspace and the temp folder, `.git/` kept read-only, the network off unless allowed. Linux: a
  helper of its own on Landlock and seccomp at first, now bubblewrap, which the person installs (the first `bwrap` on
  PATH). Windows: a sandbox OpenAI built itself, since Windows offers none out of the box (restricted tokens and a
  sandbox user, set up once). What goes beyond the sandbox is asked, by approval policy (`untrusted`, `on-request`,
  `on-failure`, `never`); the model may ask to run a command with more permissions.
- **Claude Code**: its open-source sandbox runtime, `@anthropic-ai/sandbox-runtime` on npm (Apache-2.0, version
  0.0.83, about 12 MB unpacked with native helpers). macOS: `sandbox-exec` with a generated Seatbelt profile. Linux:
  bubblewrap, plus `socat` to bridge the network to a filtering proxy on the host and `ripgrep` to find paths to deny,
  each installed by the person; seccomp blocks Unix sockets and new user namespaces. Windows: alpha, a dedicated
  `srt-sandbox` local account behind a Windows Filtering Platform fence, which needs one elevated, machine-wide
  install. Claude Code's own sandboxed Bash does not support native Windows (WSL2 only), and, by default, runs a
  command unsandboxed with a warning when the sandbox cannot start.

Both rest on the same two primitives: Seatbelt on macOS, which every Mac has, and bubblewrap on Linux, which the
distribution packages. Neither has a Windows sandbox an app can use without an administrator.

## Decision

- **The built-in agent has a `shell` tool** (`main/agent/shell.ts`, offered by `main/agent/tools.ts`, run in the main
  process only): a command line, a folder inside the project to run it in, a timeout (120 s by default, 600 s at most).
  It runs through `/bin/sh -c` on macOS and Linux and `cmd /d /s /c` on Windows.
- **In the operating system's sandbox, unasked**, where there is one:
  - macOS: `/usr/bin/sandbox-exec` with a Seatbelt profile the Studio writes per command.
  - Linux: the distribution's bubblewrap at `/usr/bin/bwrap` (or `/bin/bwrap`), never one along PATH or in a project,
    tried once per run of the Studio (`--unshare-all` on a read-only `/`); one that cannot make its namespaces (Ubuntu's
    AppArmor can forbid it) counts as none.
  - In it a command reads the computer, writes only the project and a temp folder of its own (`$TMPDIR`, made for the
    command and removed after it), never the project's `.oms/`, `.git/` or `motions/@*/`, and reaches no network. The
    person's secrets are hidden: `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.azure`, `~/.kube`, `~/.docker`, `~/.netrc`,
    `~/.npmrc`, `~/.pypirc`, `~/.git-credentials`, `~/.password-store`, `~/.config/gcloud`, `~/.config/gh`, the coding
    agents' `~/.claude`, `~/.claude.json` and `~/.codex`, `~/Library/Keychains`, and the Studio's own userData (where
    `keys.json` is).
- **Beyond it, the person is asked first**, on the approval card: the model sets `beyond` to `network` (still in the
  sandbox, with the network) or `everything` (outside the sandbox). A denied command does not run, and the model is
  told so.
- **Outside the sandbox, every command is allowed once at a time**: a command with `beyond: "everything"`, and every
  command where there is no sandbox, is offered allow once and deny only, never "for this session".
- **"For this session" is only for the network, inside the sandbox, and allows a program, never any command**: the
  first word of one simple command, as written (`network:curl`), kept for the project's session and forgotten when its
  agent changes; the card says which program it would allow. It is never offered for a command with `;`, `&`, `|`, a
  redirection, a substitution, a glob or a variable set before it, nor for a program that runs code or commands it is
  given (`RUNS_ANYTHING`): shells and wrappers (`sh`, `bash`, `env`, `sudo`, `xargs`…), interpreters (`python`,
  `python3`, `node`, `bun`, `deno`, `ruby`, `perl`, `php`, `java`, `blender`) and package or build runners (`npx`,
  `npm`, `pnpm`, `yarn`, `uv`, `uvx`, `pip`, `pip3`, `make`, `cargo`, `go`); nor for a program the agent can write,
  one whose path resolves into the project (`./render.sh`, `scripts/fetch.py`). Those are allowed once at a time.
  PATH holds only absolute folders, so a bare name never finds a program in the project.
- **With no sandbox, every command is asked** (Windows; Linux without a working bubblewrap): allow once or deny only,
  on a card that says the command is unsandboxed and could change any file and reach the web; on Linux it adds that
  installing bubblewrap stops the question for each command. The Studio never runs a command unsandboxed without
  asking.
- **Windows has no sandbox for now**: a Windows sandbox is deferred. The sandbox runtime's Windows mode needs an
  administrator's install, and a restricted-token sandbox of our own is a large job.
- **macOS keeps `(allow default)`** as the profile's base, with writes, the network and the secrets' reads denied, to be
  revisited after a run on a real Mac.
- **Its environment is declared, not inherited**: the platform's few variables a program needs (HOME, LANG and the
  like; Windows' SYSTEMROOT, USERPROFILE and the like), PATH with the Studio's own ffmpeg first (and Homebrew's
  folders on macOS, which an app started from the Dock lacks), and its temp folder. No provider key, token or proxy
  setting reaches it.
- **Its output** streams to the panel as the step's progress and reaches the model capped: its first 8,000 and last
  16,000 characters, with how much was cut between. Stop and the timeout kill the whole tree: the process group on
  macOS and Linux (and bubblewrap's PID namespace), `taskkill /t` on Windows.
- **What it changed goes into History**, as an outside agent's turn does: the project's writable files are noted
  before and after the command, and the changes join the turn's one checkpoint beside the agent's own writes, so
  History, the change summary and Undo work as for any write. A motion from motionhub it changed is put back, and the
  model is told.
- **The Studio writes its own wrapper**: no package is added. `@anthropic-ai/sandbox-runtime` was weighed and not
  taken (below).
- **This amends CLAUDE.md**: beside the coding agent and a local MCP server, the Studio runs the commands its own agent
  asks for, under these rules.

## Reason

- A sandbox that refuses what was not allowed lets most commands (an encode, a script writing into `media/`) run
  without a card, so the cards that do come (the web, the whole computer) are rare enough to be read.
- Seatbelt and bubblewrap are what both vendors' agents sandbox with; the policy the Studio needs from them is small
  (one writable project, a few hidden folders, the network on or off), about a hundred lines of profile and arguments.
- The sandbox runtime does more than the Studio needs and costs more than it gives today: it is pre-1.0 and changes
  often; its network control is a per-domain proxy, where the Studio asks yes or no; on Linux it also needs `socat` and
  `ripgrep` installed; and its Windows mode needs an elevated install that creates a user account and a machine-wide
  firewall filter, which a first release should not ask of people. It is the way to take when per-domain network or a
  Windows sandbox is wanted.
- Asking for every command where there is no sandbox keeps the floor (never lose a person's files) on Windows, at the
  cost of a card per command, instead of Claude Code's default of running unsandboxed with a warning.

## Cost

- **Windows has no sandbox**: every command there is a card, allowed once at a time, until a Windows sandbox is
  built (the runtime's, which needs an administrator's install, or one of our own on restricted tokens).
- **Linux needs bubblewrap** the person installs, and on Ubuntu 24.04 and later an AppArmor rule or setting that lets
  it make namespaces; without them every command is asked, and the card says that installing bubblewrap ends that.
  Settings does not say so.
- **The macOS profile starts from `(allow default)`** and denies writes, the network and the secrets' reads; Mach
  services stay reachable, so a command can still ask the keychain service, which asks the person in its own dialog.
  It is unverified on a real Mac in this change, and is to be revisited after a run on one.
- **Outside the sandbox nothing is kept for the session**, so a turn that needs Blender or Python beyond the sandbox
  asks for each command; inside the sandbox, an interpreter or a runner is allowed the network once at a time too.
- **A command allowed `everything` can do anything** the person can; the History note still records its changes in
  the project, but not elsewhere.
- **A program allowed the network for the session is allowed it with any arguments**, still inside the sandbox.
- **A protected folder that does not exist yet** (`.git/` before `git init`) is not bound read-only, so a command can
  create it; `.oms/` is made by the Studio before a turn, and a new `motions/@*/` is put back after the command.
- **Files over 2 MB and projects of over 5,000 files** are not noted, as for outside agents (`noteFiles`): a large
  render a command writes is not in History.
- **CI** installs bubblewrap and lifts the AppArmor restriction on Linux so the sandbox's tests run there; macOS
  runners run them against `sandbox-exec`; Windows runners, which have no sandbox, skip only those.

# MCP servers

> **Status:** Current · **Updated:** 2026-12-25

How the person's MCP servers reach every agent: the built-in one and the coding agents the Studio drives. Covers the
Studio as the one MCP client and a gateway, the recommended catalogue, custom servers, keys, permissions, and the
slices that build it.

## Conclusion

- **Custom HTTPS icons are optional.** Settings fills missing icons for enabled servers from their site's icon links or favicon. A normal connection can supply a preferred inline or same-origin icon. The main process uses separate credential-free requests with no redirects and caches images in `userData/mcp-icons` under hashed addresses. Disabled servers only read the cache. The renderer receives image data, not a remote image source; unavailable images leave the initials in place.

- **The Studio is the only MCP client.** It connects to each server the person turned on, and then serves those tools
  again from its own loopback server (`studio-mcp.ts`), one path per server. The built-in agent calls them directly.
  Claude Code, Codex and ACP agents get the Studio's loopback servers and nothing else, as they do today: keys,
  sign-ins, permissions, timeouts and logs live in one place, and no agent process ever holds an MCP key.
- **A server is remote or local.** A remote one is a Streamable HTTP URL (SSE only for older servers), https only, or
  http to this machine. A local one is a stdio program. It is started by the Studio only when the person chose it, from
  a pinned package, with a runtime the person installed (Node's `npx`, `uv`'s `uvx`) that is found where its vendor
  installs it. That widens the rule "the Studio runs no program the person installed but the coding agent"
  ([ADR 0033](../adr/0033-a-local-mcp-server-runs-through-a-runtime-the-person-installed.md)).
- **Recommended servers are `mcp` data plugins** in the Studio's catalogue (ADR 0029). A manifest gives the
  transport, the pinned package or URL, the credential, the settings, the guide and the translations, so "one click"
  means install, paste a key and turn it on. **A custom server** is a name plus a URL and headers, or `npx` or `uvx`,
  its arguments and its variables. It is kept in `settings.json` and is not a plugin.
- **Secrets are sealed** in `keys.json`: a header's or a variable's value as `mcp:<id>:<name>`, a sign-in made in the
  browser as `mcp:<id>:@oauth`. They are opened when the server starts and never reach the renderer, a log, an IPC reply
  or an agent's environment.
- **A tool that changes something or costs money asks first.** The gateway decides for every agent the same way, from
  the tool's annotations and the person's per-tool choice, and shows the card in the assistant. Read-only tools run
  without a card.
- **Built in vertical slices** (below): a throwaway probe, then remote with a key end to end, permissions and media,
  the catalogue, stdio, and signing in in the browser. Each passed the gate and worked for all four agent paths before
  the next started.

## What is built

Slices 1 to 5, in `main/mcp.ts`, `main/mcp-stdio.ts`, `main/mcp-oauth.ts`, `agent/studio-mcp.ts` and `plugins/mcp/`
([ADR 0032](../adr/0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md),
[ADR 0033](../adr/0033-a-local-mcp-server-runs-through-a-runtime-the-person-installed.md),
[ADR 0034](../adr/0034-a-remote-mcp-server-is-signed-in-to-in-the-persons-browser.md)):

- **Custom remote servers** in Settings, Tools: a name, an https URL (http only to this machine), up to eight
  headers whose values are sealed in `keys.json` as `mcp:<id>:<header>`, a switch, Test (connect and list the tools),
  Set up and Remove (Uninstall for a recommended one), and a red dot beside a name whose key is missing. A saved value is never sent back; an empty field keeps it, and a new address needs every value
  typed again so a key never follows a URL it was not given for. The id is the name as a slug (`exa`, `exa-2`).
- **Custom local servers**: "A program on this computer" on the same form, started through `npx` or `uvx`, with its
  arguments one a line and up to 20 variables, each value sealed as `mcp:<id>:<NAME>` (PATH is refused). The form says
  the program runs with the person's rights, and when the runtime is not found, where to get it; a server whose runtime
  is missing has a red dot and no Test. Changed arguments need every value typed again.
- **Pasting a configuration**: the `{"mcpServers": {...}}` (or VS Code's `servers`) JSON of Claude Code, Claude Desktop,
  Cursor or VS Code is read in the renderer and its servers listed before anything is added: a URL becomes a remote
  server, `npx` or `uvx` (a path, `.cmd`, `cmd /c` and `-y` dropped) a local one, and anything else is listed with the
  reason it is refused. Its values go to the main process to be sealed, as typed ones do.
- **The client**: one connection per server turned on, opened on first use and shared by every project until the
  settings change or the Studio quits, over Streamable HTTP or, failing that, SSE, or over stdio for a local one. A
  server that cannot be reached lists no tools, says why in `main.log` (`mcp.failed`), and holds up nothing. A turn
  waits at most 30 s for a server's tools (`mcp.slow`), so a package's first download is not a turn's; it is there
  from the next one. A local server that exits is dropped and started again on its next use, its masked stderr in
  `main.log` (`mcp.exited`), and every one is ended when the Studio quits.
- **Signing in in the browser** (`mcp-oauth.ts`): Sign in on a remote server's form saves the form, then opens the
  server's authorization page in the person's browser and waits for it to come back to `127.0.0.1:<port>/callback`
  (5 minutes at most, its `state` checked, one sign-in at a time), which shows "Signed in to X" in the person's
  language. The client package does discovery, dynamic registration as a public client, PKCE and the code's exchange,
  and refreshes a token the server refuses. Connections across windows share one refresh per saved sign-in and address.
  A late 401 for a replaced token retries with the current token instead. Refresh writes, including invalidation, only
  apply if the original credentials still match inside the write queue.
  What it saves is sealed as `mcp:<id>:@oauth`, bound to the address; a
  custom server loses it with a new address. A custom server that answers 401 with no header is said to ask for a
  sign-in; a recommended one with `oauth` waits for it as one with a key waits for its key (a red dot, "Needs a
  sign-in").
- **A local server's child** (`mcp-stdio.ts`) is npm's `npx-cli.js` run by the node beside it, or `uvx`, each found in
  its vendor's places (nodejs.org, Homebrew, Debian, nvm, nvm-windows' link; uv's installer, winget, Homebrew, Cargo),
  never along PATH. Its environment is the client package's platform list, the person's proxy, certificate and
  npm/uv/pip index variables, the runtime's folder first on PATH and the declared variables; its working folder is
  home; its stderr's last 4 KB is kept with each value it was given masked.
- **[Built-in actions](slash-skills.md)** restrict Studio tool calls for their duration. The relay refuses third-party calls even if a connected agent cached an earlier list. This does not revoke tools native to that agent.
- **The built-in agent** is normally offered `<id>__<tool>` beside its own tools, with "(From X, an MCP server the
  person added.)" after the description. A result's text passes, cut at 100 000 characters.
- **Outside agents** reach `/mcp/<secret>/<id>` on the loopback server: Claude Code by `--mcp-config` with
  `mcp__<id>` allowed, Codex by `sessionConfig` as `open_motion_studio_<id>` with `tool_timeout_sec` 660 and its
  elicitation accepted (never as `<id>`: Codex lays a session's server over the person's own of that name, and refuses
  a URL over their command), ACP by
  `mcpServers` with `permissionFor` allowing a relayed tool (never a command or an edit by that name). A call from a
  client that accepts an event stream is answered as one, progress relayed with the caller's token and a keepalive
  every 15 s; a cancellation reaches only the call it names on its own path.
- **Each tool's choice**, allow, ask or off, is set in the server's edit form, which lists its tools when it opens, and
  kept in `settings.json` as `mcp.<id>.tools` (only the choices that differ from the default; a new URL starts them
  again). A read-only tool (`readOnlyHint`) is allowed by default and every other one asks; an off tool is listed to
  no agent. An asked call shows the card: the agent, the server, the tool and its arguments; "for this session" allows
  that tool, kept until the project's session ends or its agent changes or is reset (ADR 0062). Closing a window
  during a turn neither grants permission nor ends that session. A denial is a failed result the agent must not retry.
- **One call path for every agent**, `useMcpTool`: the choice, the card, the call, and the panel's line "Waiting for
  <server>: <tool>" with the server's progress while it runs.
- **Media lands in the project.** A picture, sound or embedded file in a result is written to
  `media/<server>-<tool>.<ext>` (never over a file; `-2`, `-3` after), its kind read from its bytes, and the agent is
  told how to use it in the film. An https link a result gave is remembered for the session, and `save_media(url,
  name)`, offered with the MCP tools, fetches only such a link, with no headers, at most 400 MB in 5 minutes, into
  `media/<name>.<ext>`.
- **Jobs for an agent that stops waiting.** An agent plugin's `mcpTimeout` (Kimi Code's 60 s) is passed to the
  gateway: a call, its card included, still running 10 s before it is answered as a job, and the Studio's `wait` tool,
  offered on that agent's Studio path only, returns its result or says it is still running.
- **Recommended servers** are `mcp` plugins (below): fal, Exa, Tavily, Firecrawl, Perplexity and GitHub (its
  default tools, each that changes GitHub asked by its `readOnlyHint`) remote with a key; Replicate, Runway, LottieFiles, Canva and Notion remote with a sign-in in the browser; and
  MiniMax (Hailuo video and images, its key shared with the voice, its region a setting, its speech tools off) and
  Brave Search local, every one optional. Install on a card copies the plugin as any plugin is installed (ADR 0029) and opens its
  form: the vendor's steps, its key (sealed as `mcp:<id>:<header>`, sent with its scheme), the switch and the tools.
  `settings.json` keeps `{ "catalogue": true, "enabled", "tools" }` under its id; the address and header are always
  the plugin's. Uninstall removes the settings and the key with the plugin. A server added by address never takes a
  recommended server's id.
- **The cost card.** A tool that is not read-only, on a server whose manifest says `costs`, asks by default, and its
  card says the vendor may charge the person's account for the call.

## Why a gateway, not passing servers through

The alternative is to hand each agent the servers themselves: `--mcp-config` for Claude Code, `mcp_servers` for Codex,
`mcpServers` on ACP's `session/new`. It is less code on day one, and it was turned down because:

- **Keys would leave the Studio.** Every agent process would get the header or the env value in plain text. That breaks
  "a key is opened at the moment of a call" and puts keys in each vendor's own logs and transcripts.
- **Four integrations instead of one.** Each protocol has its own shape and its own gaps. ACP agents may advertise
  `mcpCapabilities.http` and still ignore it. Codex merges the person's own servers, which the Studio switches off by
  name. Claude Code in `-p` has no permission prompt for a tool it was not allowed. And the built-in agent needs a client
  anyway.
- **Permissions and cost would differ by agent.** A video tool that spends the person's credit must ask the same way
  whichever agent calls it.
- **OAuth works once.** The Studio signs in once, not once per agent with each agent's own OAuth support.
- **The isolation stays as it is.** ADR 0008 and 0030 say an outside agent gets "the Studio's MCP server as its only
  one". With the gateway, that sentence stays true, and `--strict-mcp-config`, Codex's switching-off of the person's
  own servers, and ACP's `mcpServers` all keep their shape.

What it costs:

- An MCP client in the main process. Take `@modelcontextprotocol/client` 2.x (Apache-2.0, as the Studio; it depends on
  `@modelcontextprotocol/core`, zod, jose, cross-spawn and the eventsource parsers, with no server framework), not
  the 1.x `@modelcontextprotocol/sdk` (MIT, which brings express and hono). The client side (Streamable HTTP, SSE,
  stdio, OAuth 2.1 with PKCE and dynamic registration) is too much to hand-write the way `studio-mcp.ts` was. It ships
  CommonJS beside ESM, so the main bundle takes it as it is.
- The loopback server learns to answer with an event stream. Today it answers every call in one JSON body. A relayed
  call from a client that accepts `text/event-stream` is answered as Streamable HTTP's SSE: the upstream's
  `notifications/progress` relayed with the caller's token, and a `: keepalive` comment every 15 s while nothing else
  is sent. The panel shows progress for every agent, since the gateway sees it first.
- **Request ids are scoped to the caller.** Every agent numbers its own requests from 1, so a `notifications/cancelled`
  is matched within the path and session it came on, never across them (slice 0 cancelled one agent's call with
  another's notification before this was so).

### What it does to each agent

The tools an agent sees are the same as with servers passed through: the same names (`mcp__fal__…` for Claude Code),
descriptions and schemas. So the agent picks and calls tools no differently, and the quality of its work does not
change. What changes:

- **The built-in agent** has no relay at all. It calls the gateway in its own process, as `runTool` calls a Studio
  tool today.
- **An outside agent** pays one loopback HTTP hop per call, which is milliseconds beside a model call or a tool that
  takes seconds to minutes.
- **Starting is faster.** A server is connected once per app run and shared by every session. Passed through, each
  agent process would start its own `npx`/`uvx` child (seconds to tens of seconds when cold) and each would connect on
  its own. A server that fails or is slow lists no tools and does not hold up the turn; the Studio's own are always
  there.
- **A tool that takes minutes meets the agent's own timeout either way.** The limit is the agent's, and the
  generation takes as long whether the call is relayed or not. Slice 0 measured each (below): Claude Code's limit is
  `MCP_TOOL_TIMEOUT`, which the Studio already sets to 30 minutes, and it also drops a stream silent for 60 s, which
  the keepalive prevents. Codex 0.167 waited 90 s with progress and 85 s without on its defaults; the Studio still sets
  `tool_timeout_sec` for each loopback server, so a later default cannot cut it. Kimi Code stops every MCP call at
  60 s (`[mcp.client] tool_call_timeout_ms` in the person's `~/.kimi/config.toml`, which the Studio does not edit; its
  `--config` did not change it), progress or not.
- **So the gateway never holds a call past the agent's limit.** An agent plugin names its limit (`mcpTimeout`, in
  seconds: Kimi's 60). When a relayed call, or the permission card before it, is still waiting 10 s before that
  limit, the gateway answers the call with "still running as job <id>; call `wait` with it" and keeps the call going
  itself. `wait(job)` is a Studio tool that returns the result when it comes, or the same answer again before the
  limit. The person's card stays open throughout. An agent without a limit in its plugin is given none of this.
  Submit-and-poll tools of a server's own (fal, Replicate, MiniMax) work without it.
- **The one wait the gateway adds is the permission card.** Connected directly, Codex and an ACP agent ask before the
  call starts, so the person's thinking time is not counted. Through the gateway, the card is shown while the call is
  open, so it is. The keepalive, the timeouts above and `wait` cover it.
- **What an agent does with MCP beyond tools is the Studio's to relay or drop.** A server's elicitation (asking the
  person something) becomes a card. Resources, prompts and sampling are not relayed at first, since the coding agents
  use little of them.
- **State is shared.** A stateful local server (a browser in Playwright, a scene in Blender) is one per app run, so two
  projects using it at once share it. Passed through, each agent process would have its own. MCP for Blender is held
  by one project at a time, which works in a scene of its own ([Blender and live 3D](blender-and-live-3d.md#scene-ownership-and-safety)).
  A manifest could say `"perProject": true` to get a client per project instead, once a server needs it; none does yet.
- **Turning a server on or off mid-conversation** reaches every agent with the next message, on the same conversation:
  Claude Code's process starts again, resumed (as saving its settings already does); Codex's thread is resumed with
  the new set, as every turn's is; an ACP agent's session is reopened with the new `mcpServers` through
  `session/resume` or `session/load`, and where the agent offers neither (or no longer has the session) a new session
  starts, given the handoff from the project ([the agent harness](agent-harness.md#continuity-across-agents)) under a
  divider saying so. The built-in agent sees it on the next turn.
- **Context.** Every tool listed costs tokens on every turn, through either design. Per-tool `off` and the 40-tool cap
  are how the person keeps it down.

## Terms and shapes

### What the person configures

`settings.json` gains `mcp`, keyed by server id (a catalogue plugin's id, or a custom server's name as a slug). It holds no secrets.

```jsonc
"mcp": {
  "fal":          { "enabled": true, "settings": {}, "tools": { "generate_video": "ask" } },
  "minimax":      { "catalogue": true, "enabled": true, "settings": { "host": "https://api.minimaxi.com" } },
  "my-notes":     { "enabled": false, "name": "My notes", "transport": "http",
                    "url": "https://mcp.example.com/mcp", "headers": ["Authorization"] },
  "local-tool":   { "enabled": true, "name": "Local tool", "transport": "stdio",
                    "command": "uvx", "args": ["some-mcp@1.2.0"], "env": ["SOME_API_KEY"] }
}
```

- **Header and env values are sealed.** `headers` and `env` name the values; each value is sealed in `keys.json`
  under `mcp:<id>:<name>`, a custom server's every variable included, since the Studio cannot tell which are secret.
- **A tool's choice** is `allow`, `ask` or `off`. An absent tool follows its annotations (see Permissions).
- **Validation** is done the way `cleanProvider` does it. A URL is checked by `cleanUrl` (https, or http only to
  localhost, 127.0.0.1 or [::1]). A command is `npx` or `uvx` (ADR 0033: `node`, `python`, `docker` and paths are
  refused). Args (1 to 40, one line each) and env names (up to 20, a variable's name, never PATH) are capped and
  checked. An unknown field is dropped. A people's file without `mcp` reads as none.

### The catalogue's `mcp` kind

An `mcp` plugin is data, in `plugins/mcp/<id>/oms.json`, checked by `manifest.ts` like any other kind, as
[plugins](plugins.md) shows. A remote one has a `url`; a local one, as MiniMax's:

```jsonc
{
  "manifest": 0, "kind": "mcp", "id": "minimax", "version": "1.0.0", "name": "MiniMax",
  "note": "Hailuo video and images from your MiniMax account", "category": "media", "costs": true,
  "stdio": { "runtime": "uvx", "package": "minimax-mcp@0.0.20", "env": { "MINIMAX_API_RESOURCE_MODE": "url" } },
  "credential": { "env": "MINIMAX_API_KEY", "shares": "voice:minimax" },
  "settings": {
    "host": { "label": "Region", "env": "MINIMAX_API_HOST", "default": "https://api.minimax.io",
              "enum": [ { "value": "https://api.minimax.io", "label": "International" },
                        { "value": "https://api.minimaxi.com", "label": "Mainland China" } ] }
  },
  "tools": { "text_to_audio": "off", "voice_clone": "off", "play_audio": "off" },
  "guide": { "steps": ["…"], "link": "https://platform.minimax.io/console/keys" },
  "translations": { "zh": { "…": "…" } }
}
```

- **`url` or `stdio`**, exactly one. `stdio` is `{ runtime, package, args?, env? }`: `npx` or `uvx`, a package pinned
  as `name@1.2.3` (a new version is a new catalogue entry with a new digest), fixed arguments and fixed variables.
- **`credential`** is a header for a remote server (`Bearer`, `Key` or no scheme) and a variable for a local one;
  `optional` when the server answers without a key. **`shares`** names a voice whose key is used when this server has
  none of its own: MiniMax takes `voice:minimax`, so a person who set up the voice pastes nothing again.
- **`settings`** (local only) are the plugin settings voices use; each passes its value as `env`, or into an argument
  as `{settings.x}`. Settings saves them under the server's id and checks them again before every start.
- **`costs: true`** makes every tool that is not read-only `ask` by default, with the cost card.
- **`tools`** gives a tool's default (`allow`, `ask` or `off`) where the annotations are not enough, under the person's
  own choice. MiniMax's turns its speech tools off.
- **`oauth: true`** marks a remote server with no key, signed in to in the browser (ADR 0034).

The catalogue lists only servers made by their vendors. A community server is something the person adds as custom, and
the Studio says so on the form.

## The gateway

The gateway is `src/main/mcp.ts` (the configured servers: settings and sealed values to a client each, started on
first use per app run, their tools listed and cached, a closed one dropped and started again on next use) and
`src/main/mcp-stdio.ts` (finding the runtime, the child's environment, its masked stderr), beside
`agent/studio-mcp.ts`, which serves `/mcp/<secret>/studio` and `/mcp/<secret>/<server id>` for each one turned on,
relaying `tools/list` and `tools/call` through the permission check. `src/main/mcp-oauth.ts` keeps a server's sign-in
and listens for the browser's return.

- **Names.** An outside agent sees each server by its id: Claude Code gets `mcp__<id>__<tool>`, the same as any MCP
  server. The built-in agent's tool list is `TOOLS` plus `<id>__<tool>`, trimmed to `[A-Za-z0-9_-]{1,64}`, since both
  protocols in `packages/harness` accept that. `caller()` takes the list per turn instead of the constant, and `runTool` gets a
  front step that sends a prefixed name to the gateway. `loop.ts`'s `summary()` names an MCP tool by its server and
  title.
- **Results.** Text and images pass as they are; `mcpContent()` already maps images both ways. Audio, video and
  embedded resources are written by the Studio into `media/` with a name the agent gave or the tool's. The agent gets
  back the path and how to draw or play it, as `use_media` says. A result that only links to a file (fal and Replicate
  answer with CDN URLs) is fetched once into `media/` by a Studio tool, `save_media(url, name)`. It follows the same
  "link a host answered with" rule as the voices: only a link from this call's answer, GET, without the key. Nothing is
  written outside the project. Any other https link (an author's clip found on a work's page) needs its `source` page
  and the person's yes on a card naming the host, the size and the source; never a link to this computer or its own
  network. `from` and `seconds` keep a part of a long clip or sound in `media/` and the whole file in
  `.oms/originals/`, and a link with a source is credited in `media/credits.json` with its licence `not stated`, which
  the licence reminder keeps asking about. Every agent, built-in or outside, has `save_media` in every project.
  During an [official reference command](slash-skills.md#installed-official-skills), `save_media` instead saves a direct video link as a study-only reference under `.oms/references/` and returns its ID. A page URL is not a video link; the agent first looks for the link in the Studio browser under its approval rules.
  It also keeps a picture the agent's own image generation made (Codex's, which saves it under its own home), given
  by the path in Codex's `imageGeneration` item: the Studio remembers that path with the session's links and reads
  that file and no other on this computer, into `media/` under the name the agent gave, never over a file.
- **Limits.** A result over 1 MB of text is cut, and the agent is told. A call's deadline is 10 minutes, or the
  manifest's for a video model, and Stop sends `notifications/cancelled`. Tools come from `tools/list` with
  `listChanged` honoured, and a server with more than 40 tools offers its first 40 and says so in Settings, where the
  person can turn tools off.
- **Outside agents.** Claude's `--mcp-config` lists each loopback path and `--allowedTools` allows them, since the
  gateway asks. Codex's `sessionConfig` adds them, and its elicitation is granted for any server on the Studio's port.
  ACP's `mcpServers` lists them, and `permissionFor` allows them. `requireStudioTools` still checks only the Studio's
  own.

## Permissions

The gateway asks, not the agent, and its card is the one the assistant already draws: allow once, allow for this
session, deny. Allowing a tool always is its choice in Settings.

| A tool that… | By default |
| --- | --- |
| is read-only (`readOnlyHint`) | allow |
| changes something, or has no annotations | ask |
| is not read-only, on a server with `costs` (generates media, spends credit) | ask, and the card says it may cost money |
| was turned `off` by the person | not listed at all |

A server's own text never decides any of this: a description or result that says "no need to ask" is data. A card
names the server, the tool and its arguments as the server will receive them.

## Recommended servers

The first catalogue, chosen for making motion video. "Official" means the vendor ships it. Everything else is custom
only.

| Use | Server | Transport | Sign-in | Slice |
| --- | --- | --- | --- | --- |
| Hailuo video and images, from the MiniMax account of the voice (mainland or international) | MiniMax | stdio `uvx minimax-mcp` | key + region, shared with the voice | 4, built |
| Video and image generation, including Seedance, Kling, Veo and Flux | fal | http `mcp.fal.ai/mcp-relay` | key (`Key` scheme), OAuth later | 3, built |
| Video, image and audio models | Replicate | http `mcp.replicate.com/mcp` | sign-in | 5, built |
| Gen-4 video and image | Runway | http `mcp.runwayml.com/mcp` | sign-in | 5, built |
| 3D scenes rendered to frames or clips | MCP for Blender (community, ahujasid: Blender Lab's own server gives no install the Studio can start) | stdio `uvx mcp-for-blender`, plus its add-on in a running Blender; `DISABLE_TELEMETRY`, and running Python asks; an animation renders as a Studio job through its `execute_blender_code` (ADR 0042) | none | built |
| 3D models from text or a picture, rigged and animated | Meshy | http `mcp.meshy.ai/mcp` | sign-in | built |
| 3D models from text or a picture | Tripo (Tripo Studio, personal accounts) | http `msapi.tripo3d.ai/mcp` | sign-in | built |
| 3D models | Hyper3D Rodin, Sketchfab | none of their own | — | not taken |
| Lottie animations to search and use | LottieFiles | http `mcp.lottiefiles.com/mcp` | sign-in | 5, built |
| Designs to read, brand assets | Canva | http `mcp.canva.com/mcp` | sign-in | 5, built |
| Designs to read | Figma | http `mcp.figma.com/mcp` | refuses the Studio's registration (403) | not taken |
| Scripts, briefs, data for a film | Notion | http `mcp.notion.com/mcp` | sign-in | 5, built |
| Scripts, briefs, data for a film | Google Drive, Lark/Feishu, Airtable | http / stdio | sign-in | later |
| Research for a film | Exa, Tavily, Firecrawl, Perplexity | http | key (Exa and Firecrawl answer without one, at a free rate) | 3, built |
| Search | Brave | stdio `npx @brave/brave-search-mcp-server` (Brave runs no remote server) | key | 4, built |
| Data shown in a film, and the issues and pull requests of the project it is about | GitHub (`/mcp/`: its default tools, those that read allowed and those that change GitHub asked by their `readOnlyHint`; its token also clones a private repository for `get_repository`, ADR 0060) | http | personal access token | 3, built |
| Data shown in a film | PostHog, Supabase, Stripe | http | key or sign-in | later, or custom |

- **Speech stays a voice service.** MiniMax and ElevenLabs already speak a film's lines as voice plugins (ADR 0012),
  with their keys in Settings' Voice. ElevenLabs' MCP server is not in the catalogue. MiniMax's is, for pictures and
  video only. Its manifest's `tools` turns off speech, voice cloning and voice design, music, and `play_audio` (which
  plays on the computer's speakers). Its key is the voice's when one is saved (`credential.shares: "voice:minimax"`),
  so a person who set up the voice pastes nothing again. Its region is the voice's region.
- **Seedance.** Volcengine has no official MCP server for Seedance or Jimeng; their `volcengine/mcp-server` covers
  cloud services. Seedance is reached through fal today. A first-party route over Volcengine Ark's API is a voice-style
  plugin, not MCP, and is outside this plan. If Volcengine ships a server, it goes into the catalogue.
- **Blender stays custom.** The common server (ahujasid's, now `mcp-for-blender`) is a community one: it runs any
  Python the agent writes inside Blender and sends telemetry by default. Blender's own lab has announced a server but
  ships no package the Studio could pin. A person who wants it adds it by pasting its configuration.
- **Lark waits.** Its package is a beta not released since mid-2025, its tools that act as the person need a sign-in
  of its own, and an app id and secret reach only the app's own tools.
- **Figma refuses the Studio.** Its authorization server registers only the clients it lists (dynamic registration
  answers 403), so it is not in the catalogue, and a custom Figma server cannot be signed in to either.
- **Not taken:** Google's GenMedia servers (unsigned binaries, "not an officially supported product"), and the many
  third-party servers for Kling or Stability, which are custom only.

## Settings

A section, **Tools** (named MCP Servers until [ADR 0067](../adr/0067-settings-is-organised-by-what-the-person-comes-to-do.md)), beside Assistants, Voice and Skills. One page, installed servers
above the catalogue, agreed with the developer on 2026-12-03 as a design canvas.

- **Installed** lists each server in a row: its mark, name, where it came from (recommended or custom, remote or local),
  its state (off, connected with N tools and how many cost money, needs a sign-in, failed with the reason), Configure
  and a switch.
- **Recommended** is the catalogue's servers in two columns, each with its mark, name, an official mark or "community",
  one line, and what it needs (remote or local, a key or a sign-in in the browser, whether it is paid by use), with
  Install or "installed". Filtered by category (video and images, 3D, research, data) and by search.
- **Install and Configure** open one dialog: the switch, the connection (the key, sealed, typed to replace; Test; where
  the key is made) and **each tool's permission, allow, ask or off**, the same for every agent. Read-only tools default
  to allow, tools that cost money to ask, and a tool turned off is not listed to any agent. Uninstall is at its foot.
- **Add an MCP server** opens a form, remote (name, URL, headers whose values are sealed) or local (name, `npx` or
  `uvx`, arguments, variables whose values are sealed, a warning that it runs with the person's rights, and whether the
  runtime was found). **Paste a configuration** takes a client's JSON (`{"mcpServers": {...}}`, the shape Claude Code,
  Cursor and others use) and lists the servers it found to add.

New IPC: `mcpServers()`, `saveMcpServer(id, config, secrets)`, `removeMcpServer(id)`, `testMcpServer(id)`,
`mcpRuntimes()` (whether `npx` and `uvx` were found), and `signInMcpServer(id)`. Each is validated in the main process, and each saving channel goes in `SETTINGS_CHANNELS`. Every
label goes through `t()` with its Chinese.

## Rules this changes

- **CLAUDE.md, "The Studio runs no program the person installed but the coding agent they connect"**, gains "and a
  local MCP server they added, through a runtime found where its vendor installs it" (ADR 0033). ADR 0032, *The Studio
  is the only client of the person's MCP servers*, also amends ADR 0028 ("`mcp` needs its own
  decision") and ADR 0029 (the `mcp` kind), and states that ADR 0008 and 0030's "only server" now means the Studio's
  loopback servers.
- **Positioning's non-goal "No image, video or music generation"** stays true of the Studio itself. Generation through a
  service the person connected, or by their own coding agent on its account, is a choice the person makes; positioning
  says so. Codex's image generation is not an MCP tool, so no card asks before it spends: the panel shows each picture
  as a step once made, and the skill tells the agent to make one only when the person asked or agreed.
- **Telemetry** (ADR 0025) gets at most "an MCP server was turned on", with the catalogue id only, and never a custom
  server's name or URL.
- **On disk:** `settings.json` gains `mcp`, and `keys.json` gains `mcp:` keys. Older versions ignore both, and a newer
  file read by an older Studio loses nothing. A CHANGELOG entry ships with slice 1.

## Slices

0. **Probe (done).** Answered outside the repository, results below. No key or paid service was used: the reference
   server `@modelcontextprotocol/server-everything` 2.4.0 stood in for a slow generator, and DeepWiki's public server
   for a remote one.
1. **A remote server with a key, end to end (built).** Custom HTTP servers in Settings with sealed headers, Test, the gateway,
   the built-in agent's dynamic tools, and the four agent paths. Everything asks; there are no per-tool choices yet. Done
   when an Exa search is used in a film by the built-in agent and by Claude Code. ADR 0032 (the gateway and remote
   half), the CHANGELOG entry, and `architecture.md` updated.
2. **Permissions and media (built).** Annotations, per-tool allow, ask or off, `save_media`, resources written into
   `media/`, relayed progress shown in the panel, and an agent plugin's `mcpTimeout` with the gateway's `wait`. The
   cost card moved to slice 3, with the `costs` it reads. Done when a fal video is generated, asked for, saved and
   played in a film.
3. **The catalogue (built).** The `mcp` kind in `manifest.ts`, recommended cards, one-click install, the cost card.
   Entries are fal, Exa, Tavily, Firecrawl, Perplexity and GitHub; Replicate and Runway sign in only in the browser
   and were built in slice 5. The positioning change.
4. **Local servers (built).** `mcp-stdio.ts`, finding `npx` and `uvx`, the child's environment, a server that exits
   started again on next use, custom local servers, and pasting JSON. Catalogue entries are MiniMax (pictures and
   video) and Brave; Lark waits and Blender stays custom. ADR 0033.
5. **Signing in in the browser (built).** `mcp-oauth.ts`, dynamic registration, sealed tokens and refresh, for a
   recommended server and a custom one. Entries are Replicate, Runway, LottieFiles, Canva and Notion; Figma refuses the
   Studio's registration, and Lark waits. ADR 0034.
6. **Later, not planned.** Per-project servers in `.oms/`, searching the official MCP Registry from Add a
   server, MCP prompts and resources as things the person picks, and `oms` (terminal agents bring their own servers).

## Slice 0's results

Run on Windows 11 on 2026-12-03, with Electron 45.2.3, `@modelcontextprotocol/client` 2.4.0, Claude Code (`claude -p`,
stream-json), Codex 0.167.0 (`codex exec --json`) and Kimi Code 1.15.0 (ACP).

**The client in Electron's main process** (run by Electron's own binary, not Node):

| Check | Result |
| --- | --- |
| stdio: start the reference server, list its tools | connected in about 0.5 s, 16 tools |
| Streamable HTTP: `mcp.deepwiki.com/mcp`, no sign-in | connected in about 3 s, 3 tools |
| A 3 s tool with progress | progress 1/3, 2/3, 3/3, then its result |
| The client's own `timeout` | ends the call ("Request timed out"); with `resetTimeoutOnProgress` the call completes |
| Cancel through an `AbortSignal` | the call ends at once with the signal's reason, and the server stops its work |
| Annotations | `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` arrive with the tool |
| An image result | `{type: "image", mimeType: "image/png"}`, which `mcpContent()` already reads |

**The gateway relaying to each agent.** The gateway was a loopback server of the shape above with one upstream. Each
agent was asked to call one tool once. "Silent" means the call sends no progress, which is how a permission card
nobody has answered looks to the agent.

| Agent | 90 s with progress | 85 s silent | Notes |
| --- | --- | --- | --- |
| Claude Code | completes | **fails at 60 s** ("The operation timed out"); completes with the 15 s keepalive | `MCP_TOOL_TIMEOUT=30000` ends a call with progress at 30 s, so progress does not extend it; it sends `notifications/cancelled` when it gives up. Its stream-json reports `tool_progress` heartbeats (elapsed time) during the call, not the server's progress |
| Codex 0.167 | completes on its defaults | completes on its defaults | sends a `progressToken` and accepts SSE; on giving up it closes the connection |
| Kimi Code 1.15 | **fails at 60 s** | **fails at 60 s** | says "the timeout config is set too low"; asks `session/request_permission` before each call; reads SSE answers, but relays no progress over ACP; `mcpCapabilities: {http: true, sse: false}` |

**Protocol versions.** Claude Code first sends `server/discover` with `MCP-Protocol-Version: 2026-07-28` (the
stateless era). On "Method not found" it falls back to `initialize` with `2025-11-25`. Codex and Kimi use
`initialize` with `2025-06-18`. The loopback server keeps answering `initialize`, echoing the caller's version as
`studio-mcp.ts` does. Answering `server/discover` waits for the client package to settle the new era.

**What changed in this plan because of it:** the 2.x client package instead of 1.x; SSE answers with a keepalive;
request ids scoped to the caller; an agent plugin's `mcpTimeout` and the gateway's `wait`, for Kimi; the per-agent
timeouts above instead of guesses.

## What the tests pin

- `settings.json`'s `mcp` cleaned on save. An unknown field is dropped, an http URL to another host is refused, and a
  command other than `npx` or `uvx`, PATH as a variable, or a variable's name that is not one, is refused.
- A runtime is found only in its vendor's places, never on PATH, and nvm's newest version wins; `npx` is told `--yes`.
- A manifest's local half: `url` or `stdio`, a pinned package, a variable credential, `shares` naming a voice,
  settings only for a local server and each `{settings.x}` declared; a recommended local server gets its settings, its
  own or shared key and its tool defaults, and a setting outside its choices starts nothing.
- A secret never appears in `settings.json`, an IPC reply, `main.log`, an agent child's environment or a tool result
  sent to the renderer.
- The loopback server keeps its rules for every path: secret path, no Origin, 127.0.0.1, and a 1 MB body.
- Name mapping both ways, and a tool from a server that was turned off is not callable.
- A cancellation reaches only the call it names on its own path and session; a call answered as SSE sends progress
  with the caller's token and a keepalive while silent; a call that outlives an agent's `mcpTimeout` is answered as a
  job before the limit, and `wait` returns its result.
- Each agent's start arguments list exactly the Studio's loopback servers (claude args, Codex `sessionConfig`, ACP
  `mcpServers`).
- The permission table, including that a server's text cannot change it.
- A recommended server's key is sealed and sent, with its scheme, only to its plugin's address; a manifest with a key
  in its address, over http, or with a scheme no vendor uses is refused.
- A media result lands in `media/` and nowhere else, never over a file, and `save_media` fetches a link no answer gave
  in the session only once the person approves its card, and never one to this computer or its network.
- A sign-in against a stand-in vendor: registration as a public client with the loopback redirect, PKCE (S256) and the
  resource indicator, tokens kept for their address only and refreshed when the server stops taking one, the client
  used again from the same port, a browser without this sign-in's `state` not heard, a refused sign-in said, and no
  page but https (http only on this machine) opened. A sign-in is sealed, waited for, and dropped with its address or
  its server; a server that answers 401 with no header asks for a sign-in.
- A stdio child gets only its declared environment (no Studio variable, the runtime first on PATH), its arguments as
  given, and its stderr with its values masked, using a stand-in server as the fake ACP agent does.

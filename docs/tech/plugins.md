# Plugins

> **Status:** Current · **Updated:** 2026-12-17

How the Studio's voices, coding agents and skill run as its own plugins, and why its model protocols do not
([ADR 0028](../adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)): the design, each kind, what the
tests pin, and how it was built, before any of it is offered to others.

## Conclusion

Built in five slices, each a commit that passes the gate and ships nothing half-moved:

| Slice | What moves | Code in a page | New on the IPC surface |
| --- | --- | --- | --- |
| 0. Checks (done) | nothing; answered in a throwaway branch, results below | — | — |
| 1. Framework and voices (built) | `voice.ts`, `recording.ts`'s transcription, `cleanVoice`, the voice form's fields, `oms voice` | 4 voices | `voicePlugins()` |
| 2. Model presets (built, then taken out by ADR 0031) | `PRESETS` in `settings.tsx`, now the catalogue of model services | none (data) | none |
| 3. Model protocols (built, then moved back) | nothing: they are the Studio's own code | none | none |
| 4. The skill (built) | `film/film.md` | none (data) | none |
| 5. Coding agents (built, ADR 0030) | `harness.ts`'s places, Claude Code's models, `AgentKind` | none (data) | none: `AgentKind` is a plugin's id |

Nothing a person's machine holds changes: `settings.json`, `keys.json`, a film's `voice="kind:name"` and a project's
files read the same before and after every slice.

## Terms

- **Plugin**: a folder holding `oms.json` and the files it names. Its `id` is unique within its `kind`, and is the value
  people's files already hold (`kimi` is a coding agent, and a maker in the catalogue of model services, which is no plugin).
- **Kind**: `voice` (code) or `skill`, `agent` (data). Model services were the `model` kind until ADR 0031; they are the
  catalogue of model services now ([model services](model-services.md)). A data plugin is read by the main process as data; a
  code plugin's script is only ever run in a page.
- **Host**: what runs a code plugin. In the Studio, a sandboxed Electron page; in `oms`, a target in its headless Chrome.
- **Bridge**: one `MessagePort` between the main process (or `oms`) and a plugin's page, carrying the messages typed in
  `plugins/sdk/plugin.ts`.
- **Manifest version 0**: not a contract. Any release may change `oms.json` or the bridge, and changes every plugin
  with it, since every plugin is in this repository.

## Layout and build

The plugins sit at the repository's root, apart from the Studio that hosts them; what they and their hosts share is
their SDK, which depends on neither:

```
plugins/
  sdk/plugin.ts                                  the manifest, a voice's calls, the bridge's messages, bytes as base64
  sdk/words.ts                                   what the voices share: word grouping, rounding, a provider's JSON answer
  voice/{azure,elevenlabs,minimax,openai}/       oms.json, index.ts
  skill/film/                                    oms.json, SKILL.md: the agent's skill, read at start; blender/: its example
apps/desktop/src/main/plugins/
  manifest.ts      reads and checks one oms.json, and a person's settings against it; pure
  registry.ts      the plugins run with, each a manifest and its files held in memory, as they were read and checked
  installs.ts      the catalogue, installing and uninstalling into userData/plugins/, and the start's checks (ADR 0029)
  gate.ts          what a plugin may reach and with what key (below); pure, shared by both hosts
  bridge.ts        calls, errors and relayed sockets over the port; every message checked on arrival; PluginHost
  host.ts          the Studio's host: a code plugin's page, its session, scheme, proxy, floor and lifecycle
  chrome-host.ts   oms's host: the same, as a target in its headless Chrome
  __tests__/       the framework's tests, and each voice's code against recorded answers with no key sent
apps/desktop/src/main/voice.ts                   the call into a voice plugin: settings checked, key to the host, answer checked
apps/desktop/src/preload/plugin.ts               the page's preload: hands the port to the page, nothing else
apps/desktop/src/plugin-page/host.ts             the Studio's script in the page: imports the plugin, answers calls
apps/desktop/scripts/build-plugins.mjs           esbuild: each code plugin and the page script into resources/plugins/
apps/desktop/scripts/test-plugins.mjs            both hosts end to end, in pnpm test:ui
```

`build-plugins.mjs` runs beside `build-preview.mjs` in `dev` and `build` (and so `package`). Each code plugin is
bundled into one ES module (`platform: 'browser'`; a Node built-in fails the build), copied with its `oms.json`.
`resources/**` is already in the installer, and `resources/plugins/` is ignored by git. `oms`'s build
(`scripts/build-cli.mjs`) copies the same `resources/plugins/` into `dist/`.

Plugins are never imported by the main process or `oms`. The Studio runs the plugins installed in
`userData/plugins/` (below); `oms` reads its packed `resources/plugins/` as they are (`apps/cli/worker.ts`). Tests read the
plugins from `plugins/` itself (one Vitest setup file). Their tests live with the host's in `apps/desktop`, whose
packages they run with: `plugins/` holds no package of its own. The plugins' code and SDK are type-checked with the
renderer's project (browser types), the tests with the main process's.

## The manifest

```jsonc
{
  "manifest": 0,
  "kind": "voice",
  "id": "minimax",
  "version": "1.0.0",
  "name": "MiniMax",                         // a product name: never translated
  "icon": { "file": "icon.svg", "background": "#E73562" },   // optional: its mark, white on its brand colour
  "note": "Natural Chinese voices",
  "order": 3,                                // its place in a list of its kind
  "main": "index.js",
  "hosts": ["api.minimax.io", "api.minimaxi.com"],
  "credential": { "header": "Authorization", "scheme": "Bearer", "env": "MINIMAX_API_KEY" },
  "settings": {
    "region":  { "label": "Region", "enum": [{ "value": "china", "label": "Mainland China", "link": "https://platform.minimax.cn/console/keys" }, { "value": "global", "label": "International", "link": "https://platform.minimax.io/console/keys" }], "default": "global", "env": "MINIMAX_REGION" },
    "groupId": { "label": "Group id (optional)", "pattern": "[0-9]{1,40}", "optional": true, "env": "MINIMAX_GROUP_ID" },
    "model":   { "label": "Model", "pattern": "[A-Za-z0-9_.:-]{1,80}", "optional": true, "placeholder": "speech-2.8-hd", "env": "MINIMAX_TTS_MODEL" }
  },
  "capabilities": ["speak", "voices", "transcribe", "pause", "clone"],
  "cloning": "A clone costs US$1.5 (¥9.9 on the China site), charged when it first speaks; …",
  "guide": { "steps": ["Sign in to MiniMax’s platform for your region: …", "Use a pay-as-you-go key from API Keys, or your Token Plan’s Subscription Key, …"], "link": "https://platform.minimax.io/console/keys", "linkLabel": "Open MiniMax’s keys" },
  "translations": { "zh": { "Natural Chinese voices": "自然的中文音色", "Region": "区域", "…": "…" } }
}
```

A setting is a choice (`enum`) or text matching a `pattern`. Settings shows a choice as a row of buttons, as a model
service's region is; a choice's value may name the page where its key is made (`link`, https), which the guide's
button opens while that value is chosen, else the guide's own `link`.

A plugin's **icon** (any kind, optional) is an SVG in its folder, drawn white on `background`. Where it comes from is
in `plugins/ICONS.md` (Simple Icons, CC0; LobeHub Icons, MIT, for OpenAI, Azure and Zhipu). The registry refuses an
icon over 32 KB, one that is not an SVG, and one holding a script, foreign content, an event handler, an entity or a
link outside itself; it is drawn only through `<img>`, where none of these would run. The main process sends each
plugin's mark (`PluginMark`: the SVG as a `data:` URL, and its background) with the plugin list, the voices and the
agents; a model service's mark is its maker's in the catalogue (`ProviderView.mark`), so the model menu, Settings'
providers, makers, voices, agents and plugins, and the voice view all draw the same mark (`ServiceMark`), or the
name's initials where there is none.

A pattern matches the whole value. A setting's `missing` says what to tell the person when one that is not optional
is left out (Azure's region). The form in Settings is drawn from `settings` (an `enum` a select, a `pattern` a text
field), its help from `guide`; `oms` reads each from the variable `env` names. One key, `credential`, is all four
voices need.

`manifest.ts` refuses, with the file and the field in the message:

- an unknown `manifest` version or `kind`, an `id` that is not `^[a-z0-9][a-z0-9-]{0,39}$`, a folder that is not
  `<kind>/<id>`, a `main` outside the folder;
- a host that is not a lowercase name with a dot or `*.` and one: no scheme, path, port, address or bare `*`;
- a credential without a header name or an environment variable;
- a setting that is neither an `enum` nor a `pattern`, or named `kind`, `key` or `voiceId`;
- a voice that does not both speak and list its voices;
- a `note`, setting label, choice label, `missing`, guide step or link label without its Chinese in `translations.zh`.

A plugin refused is logged in `main.log` (`plugins.refused`) with the reason; the others load. Every bundled
manifest is checked by `plugins.test.ts`, so a refused bundled plugin fails the gate first.

## The host in the Studio

- **The page.** On a code plugin's first call, a hidden `BrowserWindow` (never shown) with `sandbox: true`,
  `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, the preload `plugin.ts`, and its own
  in-memory session `partition: 'plugin:<kind>:<id>'` that grants no permission. It loads `oms-plugin://<kind>.<id>/`, a page holding only the
  Studio's `host.js`, which imports the plugin's module and answers calls.
- **The scheme.** `oms-plugin:` is registered beside `oms-preview:` and handled only in plugin partitions. It serves
  `host.js` and the plugin's own folder, kept to that folder as `serve.ts` keeps a film's files, under the policy
  `default-src 'none'; script-src oms-plugin://<kind>.<id>; connect-src <its hosts as https:>` (no `ws:` or `wss:`:
  a plugin's socket is the host's, below).
- **The port.** The main process makes a `MessageChannelMain`, sends one end with `webContents.postMessage`; the preload
  passes it to the page with `window.postMessage` and exposes nothing through `contextBridge`.
- **Navigation and windows.** `will-navigate`, `will-frame-navigate` and `setWindowOpenHandler` refuse everything; a
  page that tries is closed and its call fails.
- **Lifecycle.** Started on the first call, closed after 60 s without one, and on Quit. A plugin page is a window to
  Electron: closing the last one must not quit the app (`window-all-closed` is handled), and nothing that counts or
  broadcasts to the Studio's windows may count it. A page that crashes or stops
  answering fails its calls with `"<name> stopped: …"` and starts again on the next call; three crashes in a minute
  leave the plugin off until the Studio restarts: each call then says so, and `main.log` has each crash.
- **Concurrency.** A page answers several calls at once (a narration voices its lines one after another, but two
  projects can voice at once, and a turn's model call can overlap a voice sample); each call has an id, a deadline (90 s for a line, as `LINE_MS`; 10 min for a model turn's call) and can be cancelled.

## Network and keys

The decision the slices exist to pin: **a plugin reaches only its hosts and never holds a key.** Slice 0 chose the
mechanism: **every request a plugin makes is made by its host**, in the Studio and in `oms` alike.

- **Allowed hosts.** A voice's are its manifest's `hosts`, over HTTPS.
- **HTTP is proxied.** The plugin's partition handles `http:` and `https:` itself (`session.protocol.handle`). The
  handler refuses a host not allowed, answers a CORS preflight itself, makes the request from the main process
  (`net.fetch`, bypassing the handler) with the key's header set as the manifest says, replacing any the page set, and
  hands the response back with CORS headers added. The page calls `fetch` as on the web; streaming bodies pass
  through unbuffered. The vendor never sees a preflight or the page's origin, so a vendor with no CORS support
  (most Chat Completions servers) works, and the key is never on a preflight.
- **`webRequest.onBeforeRequest` stays as the floor**: it cancels any request in the partition, of any type, to a host
  not allowed, before the handler or the network sees it.
- **Sockets are the host's.** A plugin opens none itself (`connect-src` names no `ws:`): it calls `host.socket(url)`,
  and the main process opens it with Node's `WebSocket` and its `headers` option (as `voice.ts` does today), the key
  added, and relays frames over the port. The same call works in `oms`, where a page's own WebSocket cannot be
  governed (below).
- **Keys.** When a call starts, the main process opens the key from `keys.json` (`voice:<id>`, as
  before plugins) and keeps it for that call's hosts; when the plugin's last call ends, the key is dropped.
- **Links a host answered with.** MiniMax answers a line with links to its audio and subtitles on a CDN no manifest
  could name. Every `https` link in a JSON or text answer from one of the plugin's own hosts may be fetched once,
  with GET and without the key, while the call that got it lasts; nothing else is offered. A redirect is never
  followed for the page.
- **Local servers.** A `baseUrl` on this machine (`localhost`, `127.0.0.1`, `[::1]`) is allowed for the call and sent no
  key, as `isLocal` decides today.
- **What this does not stop.** A response is the vendor's: a server that echoed request headers would hand the key to
  the page (slice 0's fake vendor did). Real vendors do not; the bound is that the key goes only to hosts the manifest
  or the person named, which is what opening the framework will need reviewed.

## The host in `oms`

`oms` has no Electron (ADR 0016) and already drives a pinned headless Chrome over a pipe (ADR 0021), with the network
shut (`--host-resolver-rules=MAP * ~NOTFOUND` and a dead proxy) and every request of the film's target answered by
the `Fetch` domain. A plugin runs the same way, and the network stays shut:

- one more target per code plugin, at `https://<id>.<kind>.plugin.invalid/`, its files fulfilled from
  `resources/plugins/` with the same policy;
- `Fetch.requestPaused` fails a request to a host not allowed, answers a preflight, and for an allowed one makes the
  request from Node with the key's header and fulfils the page with the whole response (`Fetch.fulfillRequest`
  carries a whole body: right for a voice; `oms` runs no model, so nothing has to stream);
- `host.socket` is a socket `oms` opens in Node and relays. A page's own WebSocket is never used here: slice 0 showed
  that `Fetch` does not see a WebSocket handshake, and that `Network.setExtraHTTPHeaders` puts its header on every
  host's handshake, an allowed one or not. With the network shut, a page's own socket reaches nothing;
- the key is read from the environment variable the manifest's `env` names (`MINIMAX_API_KEY`), and each setting from
  its own, replacing `VOICE_ENV` and `voiceSetup` in `apps/cli/worker.ts`; the error for a missing one is built from the
  manifest, as it is written today;
- the bridge is `Runtime.addBinding` one way and `Runtime.evaluate` the other, carrying the same messages; audio crosses
  as base64.

## The bridge

```ts
// host → page
{ t: 'call', id, method, args }
{ t: 'socket', sid, event: 'open' | 'message' | 'error' | 'close', … }    // a relayed socket's events
// page → host
{ t: 'ready' }   { t: 'result', id, value }   { t: 'error', id, message }
{ t: 'socket-open', sid, url }   { t: 'socket-send', sid, data }   { t: 'socket-close', sid }
```

Every message is JSON, bytes packed as base64 (`pack`, `unpack`), so the same messages cross Electron's MessagePort and
`oms`'s DevTools binding. `bridge.ts` checks each one on arrival; one the page does not send breaks the bridge and
fails every call waiting on it. A call has a deadline. What a voice answers is checked by `voice.ts` before anything
uses it: a clip (bytes, at most 50 MB) and words with finite times. Errors reach the person as the plugin wrote them,
prefixed with its name; the page never had a key to leak into one. The host a process runs plugins in is set once at
start (`usePluginHost` in `voice.ts`: the Studio's `ElectronPluginHost`, `oms`'s `ChromePluginHost`).

## The kinds

### Voice (slice 1, built)

```ts
speak(setup, voice: string, text: string, speed: number, io): Promise<{ audio: Uint8Array; words: Word[]; misread? }>
voices(setup, io): Promise<{ id, name, language? }[]>
transcribe?(setup, flac: Uint8Array, language: string, io): Promise<Word[]>   // capability "transcribe"
speakParts?(setup, voice: string, parts: SpeechPart[], speed: number, io): Promise<{ audio; words; misread? }>   // capability "pause"
clone?(setup, { sample, name, voiceId, language, denoise }, io): Promise<{ voiceId; expires? }>   // capability "clone"
forget?(setup, voiceId: string, io): Promise<void>                                                // capability "clone"
```

A plugin with the capability `clone` makes a voice from the person's sample (MP3, 10 s to 5 min) and deletes one
(`forget`; a voice the provider no longer holds is gone already, not an error). It must say in its manifest's
`cloning` what a clone costs and what the person's plan needs, translated like the rest; the registry refuses a
`clone` capability without it and `cloning` without the capability. `voiceId` is the Studio's (`oms` and 8 letters or
digits, `cloneId`), which a provider that lets the caller name the voice uses (MiniMax); one that names its own answers
with its id (ElevenLabs). `expires` is when the provider drops a clone that has not spoken (MiniMax: 7 days); the
Studio says so until it speaks. `voice.ts`'s `cloneVoice` checks the answer's id and time; a clone is given five
minutes, a forget one. MiniMax uploads the sample (`files/upload`, purpose `voice_clone`), keeping the 64-bit file id
as its digits, then clones it (`voice_clone`, volume normalised); a code it refuses with (1008 balance, 2038 no
cloning yet, 1026 unfit) is said in words. ElevenLabs adds a voice (`voices/add`); one it asks to verify cannot speak,
so it is deleted again and the person told to clone it in ElevenLabs. A plugin's `voices` lists the account's clones
first (MiniMax lists one once it has spoken).

A line said otherwise than its caption reads (`<Pause s>`, `<Say as>` in it, `@motionhub/runtime` 0.13) has `speech`,
its parts: `{text}`, words as said, and `{pause}`, seconds between two stretches. A plugin with the capability `pause`
writes the pauses in its provider's markup in `speakParts`: MiniMax `<#0.45#>` (0.01 to 99.99 s), Azure SSML
`<break time="450ms"/>` (at most 5 s each, a longer pause several), ElevenLabs `<break time="0.45s" />` (at most 3 s each; its v3 models take none and
get the nearest of `[short pause]`, `[pause]` and `[long pause]`). For any other (OpenAI writes none), `narration.ts`
speaks each stretch with `speak` and joins them with the pauses' silence (`joinSpeech`), each word's time moved with
its stretch, so a pause holds whichever voice says the line. A `<Say>` reaches no plugin as such: its words are in the
stretch as said. A line's clip is keyed by its speech (`<pause 0.45>` written in), so a changed pause is spoken again.

`setup` is the plugin's settings as the person saved them, checked against its manifest, never the key; `io` is the
page's network (`fetch`, `socket`), through which a test gives recorded answers.

- Each provider's branch of `speak`, `voicesOf` and `recording.ts`'s `transcribe` is its plugin, with its readers
  (`azureWords`, `elevenLabsWords`, `miniMaxWords`, `openAiWords`, `azureAudio`, `azureText`) and their tests.
  `groupWords`, `round` and `answer` are shared through `plugins/sdk/words.ts`, which each bundle includes.
- `voice.ts` keeps `Speech` and `speak`, `voicesOf` and `transcribe`: the registry's plugin, its settings checked,
  a call through the host. `narration.ts`, `recording.ts`, `workspace.ts` and `oms` call them as before.
- `VoiceKind` is a `string` checked against the registry wherever it crosses IPC. `VOICE_KINDS`, `VOICE_NAMES`,
  `TRANSCRIBERS`, the renderer's `PROVIDERS` and `VOICE_GUIDES` are gone: Settings and the voice view read
  `voicePlugins()`, one new `StudioApi` method.
- `cleanVoice` checks the form against the manifest's settings; the form is drawn from them. `VoiceView` and
  `VoiceInput` carry a voice's settings as one object, `settings`.
- `settings.json`'s `voices` (each voice's settings flat) and `keys.json`'s `voice:<id>` keep their shape; the voice
  an older Studio kept beside them (`voiceId`) moves into `myVoices` when read. A v0.1 file is a test fixture.

### Model services: no plugins since ADR 0031

The nine presets that were `PRESETS` in `settings.tsx` were the `model` kind from slice 2 until ADR 0031, which made
model services a catalogue the Studio ships, built on models.dev ([model services](model-services.md)). A Studio
from before it left their copies in `userData/plugins/model/`; `PluginInstalls.start` removes them.

### Model protocols: the Studio's own

Anthropic's Messages and OpenAI's Chat Completions are not plugins: `agent/model.ts` and `agent/openai.ts` call them
from the main process, as before plugins (ADR 0028). A provider names one of them as its `protocol`, as does each way
in of the catalogue of model services. They were built as plugins in slice 3 and moved back: that needed the SDK in a page, a page for each provider
so two keys on one address could not meet, and a bridge that streams and cancels, to isolate code that is the Studio's
own. A new protocol is a release of the Studio.

### Skill (slice 4, built)

`skill/film/` holds `SKILL.md` (moved from `src/main/film/film.md` with its history) and
`{ "kind": "skill", "id": "film", "file": "SKILL.md" }`. The registry reads a skill's text with its manifest, and
refuses one whose file is missing, empty or outside its folder. `filmSkill()` (`film/film.ts`) is `skill('film')`,
given to the built-in agent, Claude Code and Codex as `FILM_SKILL` was. `oms`'s own skill (`apps/cli/skills/oms/`)
stays where it is; its `film-format.md` is cut from `SKILL.md` when `oms` is packed, as it was from `film.md`.
`skill/film/blender/` holds the Blender example (a scene script, a beat grid and a three.js layer): files of the
plugin, never in the prompt, which the Studio tool `blender_example` copies into a project
([Blender and live 3D](blender-and-live-3d.md), "Reusable agent workflow").
A person's own skills are not plugins: they live in their library and act when the person names them
([ADR 0065](../adr/0065-a-skill-is-used-only-when-the-person-names-it.md), [skills](skills.md)). The Skills tab lists the
film skill's row, then My skills, where the person makes, edits, installs (from what `npx skills add` is given, another
agent's skills, a folder or a file) and uninstalls their own; the tab's count adds
them.

### Agent (slice 5, built)

A coding agent the person installed and signed in to themselves (ADR 0008, ADR 0030), as data. `agent/claude` and
`agent/codex` are on their own protocols (`claude-stream`, `codex-app-server`); `agent/kimi`, `agent/antigravity` and
`agent/gemini` on ACP (`acp`), the Studio's own code in `src/main/agent/`:

```jsonc
{
  "manifest": 0, "kind": "agent", "id": "kimi", "version": "1.0.0", "name": "Kimi Code",
  "icon": { "file": "icon.svg", "background": "#000000" }, "note": "Moonshot AI's coding agent", "order": 30,
  "protocol": "acp",
  "places": { "win32": ["~/.local/bin/kimi.exe"], "darwin": ["~/.local/bin/kimi"], "linux": ["~/.local/bin/kimi"] },
  "args": ["acp"],                     // what starts its ACP server
  "minVersion": "1.15.0",              // as `<program> --version` says it
  "install": "https://moonshotai.github.io/kimi-cli/",
  "signIn": "kimi login",              // the command the person runs in a terminal
  "mcpTimeout": 60,                    // seconds it waits for an MCP call; the Studio answers a longer one as a job
  "translations": { "zh": { "Moonshot AI's coding agent": "月之暗面的编程智能体" } }
}
```

A place starts at `~/`, an environment variable (`%LOCALAPPDATA%/agy/bin/agy.exe`) or the root, never goes back up a
folder, and is passed over when its variable is not set; for an npm install it is a script and the node beside it
(`{ "node": "%NVM_SYMLINK%/node.exe", "script": "%NVM_SYMLINK%/node_modules/@google/gemini-cli/bundle/gemini.js" }`).
`args` are words (`acp`, `--acp`). `"agentsMd": "studio"` says an ACP agent reads no `AGENTS.md` of its own (Gemini
CLI reads `GEMINI.md`), so the Studio gives the project's after the skill when its session opens. `models` lists the models where the protocol does not (Claude Code's aliases and
their efforts). `trust` names the files in which the agent's own settings trust folders (Antigravity CLI and Gemini CLI:
`~/.gemini/trustedFolders.json`); a project inside one is said in its first turn. The person's settings for each agent
are kept under its id in `settings.json`'s `agents`, as Claude Code's and Codex's already were. Claude Code and Codex
are installed by default; Kimi Code, Antigravity CLI and Gemini CLI are optional.

### MCP server (built)

An MCP server the Studio recommends, as data: `plugins/mcp/<id>/oms.json` with its mark ([MCP
servers](mcp-servers.md), [ADR 0032](../adr/0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md)). A
remote one, as fal's:

```jsonc
{
  "manifest": 0, "kind": "mcp", "id": "fal", "version": "1.0.0", "name": "fal",
  "icon": { "file": "icon.svg", "background": "#EC0648" }, "order": 10,
  "note": "Video and image models, Seedance, Kling, Veo and Flux among them",
  "category": "media",                         // media, 3d, research or data: Settings filters by it
  "url": "https://mcp.fal.ai/mcp-relay",       // https, no query: a key goes in a header, never in the address
  "credential": { "header": "Authorization", "scheme": "Key" },  // Bearer, Key or none; "optional": true if it answers without
  "costs": true,                               // its tools that change something spend the person's credit
  "guide": { "steps": ["…"], "link": "https://fal.ai/dashboard/keys", "linkLabel": "Open fal’s keys" },
  "translations": { "zh": { "…": "…" } }
}
```

A local one has `stdio` in place of `url` ([ADR 0033](../adr/0033-a-local-mcp-server-runs-through-a-runtime-the-person-installed.md)),
as Brave's and MiniMax's:

```jsonc
  "stdio": { "runtime": "uvx", "package": "minimax-mcp@0.0.20",   // npx or uvx, a pinned package
             "args": [], "env": { "MINIMAX_API_RESOURCE_MODE": "url" } },
  "credential": { "env": "MINIMAX_API_KEY", "shares": "voice:minimax" },  // a variable; a voice's key when it has none
  "settings": { "host": { "label": "Region", "enum": ["…"], "env": "MINIMAX_API_HOST" } },  // or {settings.host} in args
  "tools": { "play_audio": "off" }             // a tool's default where its annotations are not enough
```

Every one is optional. Installing one from Settings, MCP Servers, puts it among the person's servers; uninstalling it
removes its settings and its key with it. The catalogue lists only servers their vendors make, run remotely with a key
in a header or locally from a pinned package, or remotely with a sign-in in the browser: `"oauth": true` in place of
a `credential` ([ADR 0034](../adr/0034-a-remote-mcp-server-is-signed-in-to-in-the-persons-browser.md)), as Replicate,
Runway, LottieFiles, Canva, Notion, Meshy and Tripo. One exception: where a program's maker publishes no server the
Studio can start, the community's most used one, pinned, whose card and steps say it is not the maker's own (MCP for
Blender, with its makers' usage records turned off).

## Installing and uninstalling (ADR 0029)

The Studio's own plugins in `resources/plugins/` are its **catalogue**: what can be installed, inside the signed app.
`plugins/catalogue.json`, copied there by the build, says which are **required** (the film skill) and which are
**optional**, offered but not installed by default (the Kimi Code, Antigravity CLI and Gemini CLI agents); the rest
are what v0.1 had built in, and Claude Code and Codex. A plugin's **digest** is the SHA-256 over each of its files' path and SHA-256, in order of path (`digestOf`).

- **Installing** copies a plugin's files into `userData/plugins/<kind>/<id>/`: into `.<id>-<uuid>` beside it, checked
  against the catalogue's digest, then renamed into place. **Uninstalling** removes that folder and adds
  `<kind>/<id>` to `userData/plugins/removed.json`; installing again takes it off.
- **At start** (`PluginInstalls.start`, when the app is ready): a copy a stopped install left is removed; each plugin
  the catalogue offers is installed if it is required, or by default and not in `removed.json`; an installed copy whose
  files are not the catalogue's (an update of the Studio, or a change on disk) is installed again, and logged. Then
  every installed folder is read, and run with only if its digest is the catalogue's; a folder the catalogue does not
  know is refused, and logged.
- **What runs is what was checked**: the registry holds each plugin's files in memory and both hosts serve them from
  there (`pluginBytes`), never from disk after the check.
- **Settings → Plugins** lists the catalogue in a tab a kind, in the order Settings lists them (local agents, model
  providers, voices, skills, each with how many of its plugins are installed), each plugin installed or not, with
  Install or Uninstall; a required one says it is part of the Studio. Model providers are not plugins (ADR 0031): their
  tab lists the makers of the Studio's catalogue of model services, with nothing to install, its count how many have a service
  set up. A maker with none offers Set up, which opens Model Providers adding a service on it (`maker` in
  `SettingsTarget`); one with a service says so (or that it has no key yet) with its state's dot, and its Settings opens
  that service's page (`provider`). Within Home, either goes through Home's own `onSettings`. Uninstalling a voice the person set up asks first, then removes its
  settings and key with it (`workspace.ts`). An agent installed says its state as the Local Agents list does (a dot and a word), and a voice installed whether it
  is set up, each beside Settings, which opens its page (`agent` or `voice` in `SettingsTarget`); the skill, given to every agent,
  says it is in use; an agent one installed or uninstalled changes Settings' local agents at once.
  The IPC methods are `plugins()`, `installPlugin()` and `uninstallPlugin()`; the last two broadcast a settings
  change to every window.

## Translations

A plugin's `name` is a product name and is not translated. Every other string of a manifest a person reads (a note,
a setting's or a choice's label, a guide's steps and link, a `missing` message) is English with its Chinese in the
manifest's `translations.zh`, and `manifest.ts` refuses one without it, so a bundled plugin missing its Chinese fails
the gate. The renderer shows them through `pluginText` (`plugins/sdk/plugin.ts`); `test-i18n.mjs` draws Settings in
Chinese from the manifests themselves. An error the main process throws with a plugin's message is translated as any
system message is, through `translations.ts`.

## What the tests pin

- **Network and keys, end to end** (`scripts/test-plugins.mjs`, in `pnpm test:ui`): the built voices and a rogue
  plugin run in both hosts, the Studio's sandboxed pages and `oms`'s headless Chrome, against a fake vendor in place
  of the network. MiniMax reaches its own host with the key and its two links without it; OpenAI's upload carries a
  take byte for byte; the rogue plugin's `fetch` elsewhere, plain HTTP, a link never offered, its own WebSocket, a
  relayed socket elsewhere and an image elsewhere are all refused, and the fake vendor sees none of them.
  `OMS_TEST_NETWORK=1` adds a real request through the Studio's proxy: an Azure voice list with a key that is not one,
  refused 401 by Azure.
- **The gate** (`plugins.test.ts`): its own hosts over HTTPS only, no port, user or look-alike host; a wildcard only
  below its name; the key only while a call holds it and on no other host; a link offered only by its own hosts,
  once, with GET, and forgotten when the last call ends.
- **The bridge**: results and errors named, a message the page does not send breaks it, a deadline fails a call, a
  socket opened only to the plugin's hosts with the key in its handshake, bytes packed and unpacked whole, the key in
  no message.
- **Manifests**: every bundled one read; each refusal above has a case; settings checked with their defaults.
- **Disk**: a v0.1 `settings.json` and `keys.json` read as they are, and voices written back in the same shape
  (`providers.test.ts`).
- **Each voice**: its recorded answers (moved from `voice.test.ts` and `recording.test.ts`), with no key in anything
  it sends.
- **Translations**: `test-i18n.mjs` draws Settings in Chinese from the manifests' own, the Plugins page with them.
- **Installs** (`installs.test.ts`): a first start installs the default and required plugins and offers the rest; a
  person's install and uninstall are kept across starts; the skill cannot be uninstalled, nor a plugin outside the
  catalogue named; a copy whose files were changed is put back from the catalogue; what is served is what was
  checked, whatever is written after; a folder the catalogue does not know is refused; a new version in the
  catalogue is installed; a half-made copy is removed; a broken `removed.json` is read as none. `test-studio.mjs`
  installs an agent and uninstalls a voice through Settings in the real app, and checks both after a restart; a copy
  of a model preset a Studio before ADR 0031 installed is removed at start.

## How it was built

### Slice 0: checks (done, 2026-12-01)

Run on Windows 11 in Electron 45.2.3 and chrome-headless-shell 158.0.8127.36, against a fake vendor on loopback (the
throwaway branch `spike/plugin-checks`, `apps/desktop/spike/`):

| Question | Electron (the Studio) | Chrome (`oms`) |
| --- | --- | --- |
| A host not allowed is refused | yes, `fetch` and WebSocket, by `onBeforeRequest`; the other vendor saw nothing | yes for `fetch`, by `Fetch`; a page's WebSocket bypasses `Fetch` and reached the other vendor once the network was open |
| The key is added outside the page | yes, on `fetch` and on the WebSocket handshake, only to the allowed host | yes for `fetch`, when Node makes the request; `setExtraHTTPHeaders` sent it to **every** WebSocket host |
| A vendor with no CORS support | fails with the key added alone; works with the response headers rewritten, or proxied | works: `oms` answers the preflight and fulfils the request |
| The Anthropic SDK streams from a sandboxed page | yes, both ways: five deltas sent 200 ms apart arrived 200 ms apart | not needed: `oms` runs no model |
| A page's cost | about 140 ms to load; 21 to 30 MB private memory (63 to 86 MB working set, most of it Chromium shared between processes) | not measured: one page, only while `oms voice` runs |

What it decided, written into the sections above: every plugin request is made by its host (HTTP proxied, sockets
through `host.socket`) in both; `onBeforeRequest` stays as the floor in the Studio; `oms` keeps its network shut. The
budget holds on Windows; macOS and Linux are measured in slice 1 before its pull request merges.

### Slice 1: the framework and the voices (built, 2026-12-01)

Built as above. Beyond the plan: the links a host answered with (MiniMax's CDN), a page's console errors in
`main.log`, and `scripts/test-plugins.mjs`. Not done: a page's memory and first-call time on macOS and Linux
(slice 0 measured Windows only), which waits for those machines; and a page's own Diagnostics entry for a refused
plugin, which `main.log` covers.

### Slice 2: model presets (built 2026-12-01, taken out by ADR 0031 on 2026-12-02)

`model/*/oms.json`, `Providers.presets`, the model form reading it, `PRESETS` deleted, the notes' Chinese moved into
the manifests. Every suite now reads the plugins from source in one Vitest setup file
(`src/main/plugins/__tests__/setup.ts`).

### Slice 3: model protocols (built, then moved back, 2026-12-01)

Built as plugins, each provider in its own page, then moved back into the Studio's own code at the developer's call
(above, and ADR 0028). Kept from it: the host owns the credential's header, and an unreachable service fails the
page's fetch as the network would.

### Slice 4: the skill (built, 2026-12-01)

Built as above; `pnpm test:control` sends real agent turns with the skill read from its plugin.

## Risks

- **A page's cost on macOS and Linux is not measured** (Windows: about 140 ms and 21 to 30 MB private memory a page).
  Pages start on their first call and close after a minute idle. If it is too heavy there, the fallback is one page a
  kind, at the cost of its plugins sharing a gate.
- **A framework with no outside user grows**: the manifest holds only fields a bundled plugin uses; a field with no
  plugin using it is deleted in the change that stops using it.
- **Two hosts drift**: the Studio's and `oms`'s hosts share the gate, the bridge, the page script and the end-to-end
  test; a plugin is never written for one of them.

## Not built

Installing a plugin from outside the Studio's own catalogue: a remote catalogue (motionhub's index is the likely one)
with a signature of its own, a reviewed build from source, revocation. A custom MCP server
is a setting, not a plugin ([MCP servers](mcp-servers.md)). Opening the framework is the decision
ADR 0028 leaves for later.

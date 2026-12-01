# Plugins

> **Status:** Plan · **Updated:** 2026-12-01

How the Studio's voices, model presets, model protocols and skill move into its own plugin framework
([ADR 0028](../adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)): the design, what each kind
becomes, and the order of work, before any of it is offered to others.

## Conclusion

Five slices, each one pull request that passes the gate and ships nothing half-moved:

| Slice | What moves | Code in a page | New on the IPC surface |
| --- | --- | --- | --- |
| 0. Checks (done) | nothing; answered in a throwaway branch, results below | — | — |
| 1. Framework and voices | `voice.ts`, `recording.ts`'s transcription, `cleanVoice`, the voice form's fields, `oms voice` | 4 voices | `voicePlugins()` |
| 2. Model presets | `PRESETS` in `settings.tsx` | none (data) | `modelPresets()` |
| 3. Model protocols | `agent/model.ts`, `agent/openai.ts`, `test-connection.ts` | 2 protocols | none |
| 4. The skill | `film/film.md` | none (data) | none |

Nothing a person's machine holds changes: `settings.json`, `keys.json`, a film's `voice="kind:name"` and a project's
files read the same before and after every slice.

## Terms

- **Plugin**: a folder holding `oms.json` and the files it names. Its `id` is unique within its `kind`, and is the value
  people's files already hold (`openai` is a voice, a protocol and a model preset: three plugins).
- **Kind**: `voice`, `protocol` (code) or `model`, `skill` (data). A data plugin is read by the main process as data; a
  code plugin's script is only ever run in a page.
- **Host**: what runs a code plugin. In the Studio, a sandboxed Electron page; in `oms`, a target in its headless Chrome.
- **Bridge**: one `MessagePort` between the main process (or `oms`) and a plugin's page, carrying the messages typed in
  `src/shared/plugin.ts`.
- **Manifest version 0**: not a contract. Any release may change `oms.json` or the bridge, and changes every plugin
  with it, since every plugin is in this repository.

## Layout and build

```
apps/desktop/plugins/
  voice/{azure,elevenlabs,minimax,openai}/       oms.json, index.ts, __tests__/
  protocol/{anthropic,openai}/                   oms.json, index.ts, __tests__/
  model/{anthropic,openrouter,openai,deepseek,gemini,minimax,ollama,lmstudio,custom}/oms.json
  skill/film/                                    oms.json, SKILL.md (now src/main/film/film.md)
apps/desktop/src/main/plugins/
  manifest.ts      reads and checks one oms.json (below); a pure function, tested on every bundled manifest
  registry.ts      every plugin in resources/plugins/, by kind and id, read once at start
  host.ts          a code plugin's page: session, scheme, network, keys, lifecycle
  bridge.ts        calls, events, cancel and errors over the port; every message checked on arrival
apps/desktop/src/preload/plugin.ts               the page's preload: hands the port to the page, nothing else
apps/desktop/src/plugin-page/host.ts             the Studio's script in the page: imports the plugin, answers calls
apps/desktop/src/shared/plugin.ts                manifest and bridge types, shared by main, page and oms
apps/desktop/src/main/film/chrome.ts             gains a plugin target beside the film's (oms, and nothing else)
apps/desktop/scripts/build-plugins.mjs           esbuild: each code plugin and the page script into resources/plugins/
```

`build-plugins.mjs` runs beside `build-preview.mjs` in `dev`, `build` and `package`. Each code plugin is bundled into
one ES module (`platform: 'browser'`, no Node built-ins: the build fails on one), copied with its `oms.json`; data
plugins are copied as they are. `resources/**` is already in the installer. `oms`'s build
(`scripts/build-cli.mjs`) copies the same `resources/plugins/` into its package.

Plugins are never imported by the main process or `oms`: the registry reads them from `resources/plugins/` at start,
so the Studio's own plugins take the path a later plugin will.

## The manifest

```jsonc
{
  "manifest": 0,
  "kind": "voice",
  "id": "minimax",
  "version": "1.0.0",
  "name": "MiniMax",
  "note": "Natural Chinese voices",
  "main": "index.js",                       // code kinds only
  "hosts": ["api.minimax.io", "api.minimaxi.com"],
  "credentials": {
    "key": { "header": "Authorization", "scheme": "Bearer", "env": "MINIMAX_API_KEY" }
  },
  "settings": {
    "region":  { "label": "Site", "enum": ["global", "china"], "default": "global", "env": "MINIMAX_REGION" },
    "groupId": { "label": "Group id", "pattern": "^\\d{1,40}$", "optional": true, "env": "MINIMAX_GROUP_ID" },
    "model":   { "label": "Model", "pattern": "^[\\w.:-]{1,80}$", "optional": true, "env": "MINIMAX_TTS_MODEL" }
  },
  "capabilities": ["speak", "voices", "transcribe"],
  "translations": { "zh": { "Natural Chinese voices": "自然的中文音色", "Site": "站点", "Group id": "Group ID", "Model": "模型" } }
}
```

`manifest.ts` refuses, with the file and the field in the message:

- an unknown `manifest` version or `kind`, an `id` that is not `^[a-z0-9][a-z0-9-]{0,39}$`, or two plugins with one
  kind and id;
- for a code kind: a `main` outside the folder, no `hosts` (unless the kind takes its hosts from settings, below), a
  host that is not a lowercase name or `*.` and a name (no scheme, path, port, IP or bare `*`), a credential without
  a header;
- a setting that is neither an `enum` nor a `pattern` (each value a form or an environment gives is checked against
  it, as `cleanVoice` checks today), a `label` or `note` without its `zh` translation.

A plugin refused is logged in `main.log` and listed in Settings → Diagnostics with the reason; the others load. A
refused bundled plugin is a bug the tests catch first (every bundled manifest is checked in `plugins.test.ts`).

## The host in the Studio

- **The page.** On a code plugin's first call, a hidden `BrowserWindow` (never shown) with `sandbox: true`,
  `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, the preload `plugin.ts`, and its own
  in-memory session `partition: 'plugin:<kind>:<id>'`. It loads `oms-plugin://<kind>.<id>/`, a page holding only the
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
  leave the plugin off until the Studio restarts, said in Diagnostics.
- **Concurrency.** A page answers several calls at once (a narration voices its lines one after another, but two
  projects can voice at once, and a turn's model call can overlap a voice sample); each call has an id, a deadline (90 s for a line, as `LINE_MS`; 10 min for a model turn's call) and can be cancelled.

## Network and keys

The decision the slices exist to pin: **a plugin reaches only its hosts and never holds a key.** Slice 0 chose the
mechanism: **every request a plugin makes is made by its host**, in the Studio and in `oms` alike.

- **Allowed hosts.** A voice's are its manifest's `hosts`. A protocol's come from the provider it is called for: the
  host of the `baseUrl` the person set (`api.deepseek.com`, `localhost:11434`), added for the call and dropped after.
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
- **Keys.** When a call starts, the main process opens the key from `keys.json` (the voice's `voice:<id>`, the
  provider's id, as today) and keeps it for that call's hosts; when the plugin's last call ends, the key is dropped.
- **Local servers.** A `baseUrl` on this machine (`localhost`, `127.0.0.1`, `[::1]`) is allowed for the call and sent no
  key, as `isLocal` decides today.
- **What this does not stop.** A response is the vendor's: a server that echoed request headers would hand the key to
  the page (slice 0's fake vendor did). Real vendors do not; the bound is that the key goes only to hosts the manifest
  or the person named, which is what opening the framework will need reviewed.

## The host in `oms`

`oms` has no Electron (ADR 0016) and already drives a pinned headless Chrome over a pipe (ADR 0021), with the network
shut (`--host-resolver-rules=MAP * ~NOTFOUND` and a dead proxy) and every request of the film's target answered by
the `Fetch` domain. A plugin runs the same way, and the network stays shut:

- one more target per code plugin, at `https://<kind>.<id>.plugin.invalid/`, its files fulfilled from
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
// main → page
{ type: 'call', id: number, method: string, args: unknown[] }
{ type: 'cancel', id: number }
// page → main
{ type: 'event', id: number, event: unknown }        // a model's text as it streams
{ type: 'result', id: number, value: unknown }
{ type: 'error', id: number, message: string, status?: number }
```

`bridge.ts` checks each message against the kind's methods (`speak`, `voices`, `transcribe`; `call`, `test`) and each
result against its shape (`Speech`: a `Uint8Array` of at most 50 MB and words with finite times; a `Message` as the
Messages API has it) before anything uses it. A malformed one fails the call with the plugin's name. Errors reach the
person as the plugin wrote them, prefixed with its name; the page never had a key to leak into one.

## The kinds

### Voice (slice 1)

```ts
speak(setup: Setup, voice: string, text: string, speed: number): Promise<{ audio: Uint8Array; words: Word[]; misread?: Misread[] }>
voices(setup: Setup): Promise<VoiceChoice[]>
transcribe?(setup: Setup, flac: Uint8Array, language: string): Promise<Word[]>   // capability "transcribe"
```

`Setup` is the plugin's settings as the person saved them, without the key. What moves and what stays:

- Each provider's branch of `speak`, `voicesOf` and `recording.ts`'s `transcribe` moves to its plugin with its readers
  (`azureWords`, `elevenLabsWords`, `miniMaxWords`, `openAiWords`, `azureAudio`, `azureText`) and their tests.
  `groupWords` and `UNSPACED` are shared by three voices: they go to `src/shared/words.ts`, which the plugins' bundles
  include.
- `voice.ts` keeps the `Speech` and `Word` types and becomes `speak(id, voice, text, speed)`: the registry's plugin, its
  settings, a call through the host. `narration.ts`, `workspace.ts` and `oms` call it as they call `speak` today.
- `VoiceKind` becomes `string`, checked against the registry wherever it crosses IPC. `VOICE_KINDS`, `VOICE_NAMES`,
  `TRANSCRIBERS` and the renderer's `PROVIDERS` list are replaced by `voicePlugins()` (id, name, note, settings fields,
  capabilities, translated), one new `StudioApi` method.
- `cleanVoice` checks the form against the manifest's settings; the voice form draws its fields from them (an `enum` a
  select, a `pattern` a text field). Azure's "needs its region" becomes `"optional": false` with the same message.
- `settings.json`'s `voices` and `keys.json`'s `voice:<id>` keep their keys; a v0.1 file is a test fixture.

### Model preset (slice 2)

```jsonc
{ "manifest": 0, "kind": "model", "id": "deepseek", "name": "DeepSeek", "note": "Chat Completions",
  "protocol": "openai", "baseUrl": "https://api.deepseek.com", "model": "deepseek-chat", "images": false,
  "translations": { "zh": { "Chat Completions": "Chat Completions" } } }
```

The nine presets in `settings.tsx` become nine folders, in the order of an `order` field. `modelPresets()` returns them
to the model form, which keeps everything else. A preset is copied into `settings.json` when the person saves it, so a
preset changed in a later release changes nothing set up. A preset naming a protocol the registry lacks is refused at
load.

### Protocol (slice 3)

```ts
call(request: { provider: { baseUrl: string; model: string; images: boolean; local: boolean };
                system: string; tools: Tool[]; messages: MessageParam[] }): Promise<Message>  // text streamed as events
test(provider): Promise<{ ms: number }>                                                     // test-connection.ts
```

- `anthropic` is `messagesCaller` with the official SDK bundled for the browser
  (`dangerouslyAllowBrowser: true`, an `apiKey` placeholder the host's header replaces): it is safe here because the
  page has no key. Anthropic's own extras (fallbacks, effort, caching) stay inside it, keyed on the host as today.
- `openai` is `openai.ts` as it is: `toChat`, `readStream`, `chatCaller` over `fetch`.
- `agent/model.ts` keeps `caller(provider, system, tools): Call`, now a call through the host, with the `AbortSignal`
  sent as `cancel`. The loop, the tools, approvals, checkpoints and `usage.jsonl` stay in the main process; the 40-call
  limit is unchanged.
- `failure()` maps the plugin's `status` and message as it maps `ProviderError` today.
- `Protocol` in `shared/api.ts` becomes `string`, checked against the registry; stored providers say `anthropic` or
  `openai` already.

### Skill (slice 4)

`skill/film/` holds `SKILL.md` (today's `film.md`) and `{ "kind": "skill", "id": "film", "for": "agent" }`. The registry
reads it at start; `FILM_SKILL` becomes `skill('film')`, used by the built-in agent, Claude Code and Codex as today.
`oms`'s own skill (`apps/cli/skills/oms/`) stays where it is: it is installed into a terminal agent, not read by the
Studio. Choosing among several skills (an explainer, a product demo) is a product decision this plan does not take;
the kind exists so that it can be made without moving code.

## Translations

A plugin's `name` is a product name and is not translated. Its `note`, setting labels and enum labels are English in
the manifest with their Chinese in `translations.zh`; `t()` looks a plugin's strings up there before
`translations.ts`. `i18n.test.ts` loads every bundled manifest and fails on a string without its Chinese, as it fails
on a label outside `t()` today.

## What the tests pin

Pinned because a mistake there is expensive and silent (CLAUDE.md, "Test the decisions"):

- **Network**: a plugin page's request to a host not allowed is refused and never reaches that host, in the Studio
  and in `oms`, for `fetch`, a redirect and a WebSocket the page opens itself.
- **Keys**: a fake vendor on an allowed host receives the key and one on another host never does, for `fetch` and
  `host.socket`; a preflight never carries it; it is dropped when the last call ends; it is never in a bridge message
  or an error.
- **Disk**: a v0.1 `settings.json` and `keys.json` load with their voices and providers unchanged; nothing is written
  by loading.
- **Manifests**: every bundled manifest passes; each refusal above has a case.
- **Bridge**: a malformed result or an unknown method fails the call with the plugin's name; cancel stops a stream.
- **Each plugin**: its recorded answers (the `voice.test.ts` and `openai.test.ts` cases, moved) run against its module
  in Vitest, with `fetch` replaced, as they do today.
- **End to end**: `pnpm test:ui` voices a line through a local fake vendor in a real sandboxed page; `oms voice` does the
  same in its Chrome (`apps/cli/scripts/test-installed.mjs`).

## Order of work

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

### Slice 1: the framework and the voices (about 2 weeks)

1. `shared/plugin.ts`, `manifest.ts` and its tests; the four voice manifests.
2. `build-plugins.mjs`, the page script and preload, `registry.ts`; `dev`, `build`, `package` and `build-cli` run it.
3. `host.ts`: the page, the scheme, the partition, network and keys, lifecycle; the network and key tests.
4. `bridge.ts` and its tests.
5. The four voices moved, their tests with them; `shared/words.ts`.
6. `voice.ts`, `recording.ts`, `providers.ts`, `workspace.ts` on the registry; `voicePlugins()` in `StudioApi`, preload
   and IPC; the voice form drawn from settings; `VoiceKind` as a checked string.
7. `chrome.ts`'s plugin target and `oms`'s environment from manifests; `test-installed.mjs` voices a line.
8. Translations from manifests; `i18n.test.ts`.
9. `architecture.md` (Components, Providers), ADR 0012's cross-reference; the gate on three platforms.

### Slice 2: model presets (about 2 days)

`model/*/oms.json`, `modelPresets()`, the model form reading it, `PRESETS` deleted, translations.

### Slice 3: model protocols (about 1 week)

The two protocols moved with `openai.test.ts`; `model.ts` and `test-connection.ts` through the host; streaming,
cancel and `failure()` tested; a turn on each protocol in `test:ui` against a local fake server; an Anthropic turn by
hand before merging.

### Slice 4: the skill (about 1 day)

`skill/film/`, `FILM_SKILL` from the registry, `film.md` deleted, `film.test.ts` pointed at the plugin.

After slice 4 this plan is rewritten to describe what was built, and `architecture.md`'s components list the plugins.

## Risks

- **A page per plugin is too heavy on macOS or Linux**: measured in slice 1; the fallback is one page per kind holding
  its plugins as separate modules, at the cost of plugins of a kind sharing a network allowlist.
- **Proxying `https:` behaves differently from `http:`** (slice 0 proxied loopback `http:` only): slice 1's first test
  is a proxied, streamed request to a real HTTPS host.
- **A framework with no outside user grows**: the manifest holds only fields a bundled plugin uses; a field with no
  plugin using it is deleted in the change that stops using it.
- **Two hosts drift**: the Studio's and `oms`'s hosts share `shared/plugin.ts`, the page script and the end-to-end test
  each runs; a plugin is never written for one of them.

## Not in this plan

Installing a plugin from outside, a catalogue (motionhub's index is the likely one), signatures checked on load, a
reviewed build from source, revocation, MCP servers, and choosing among skills. Opening the framework is the decision
ADR 0028 leaves for later.

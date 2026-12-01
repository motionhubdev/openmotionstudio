# Plugins

> **Status:** Current · **Updated:** 2026-12-01

How the Studio's voices, model presets, model protocols and skill run as its own plugins
([ADR 0028](../adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)): the design, each kind, what the
tests pin, and how it was built, before any of it is offered to others.

## Conclusion

Built in five slices, each a commit that passes the gate and ships nothing half-moved:

| Slice | What moves | Code in a page | New on the IPC surface |
| --- | --- | --- | --- |
| 0. Checks (done) | nothing; answered in a throwaway branch, results below | — | — |
| 1. Framework and voices (built) | `voice.ts`, `recording.ts`'s transcription, `cleanVoice`, the voice form's fields, `oms voice` | 4 voices | `voicePlugins()` |
| 2. Model presets (built) | `PRESETS` in `settings.tsx` | none (data) | none: `Providers.presets` |
| 3. Model protocols (built) | `agent/model.ts`, `agent/openai.ts`, `test-connection.ts` | 2 protocols | none |
| 4. The skill (built) | `film/film.md` | none (data) | none |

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

Built in slice 1 (the kinds to come are marked):

```
apps/desktop/plugins/
  voice/{azure,elevenlabs,minimax,openai}/       oms.json, index.ts
  voice/__tests__/                               each voice's code against recorded answers, with no key sent
  protocol/{anthropic,openai}/                   oms.json, index.ts: Messages through the SDK, Chat Completions
  protocol/__tests__/                            the Chat Completions translation, stream and call
  model/{anthropic,openrouter,…,custom}/         oms.json: a preset, data only
  skill/film/                                    oms.json, SKILL.md: the agent's skill, read at start
apps/desktop/src/main/plugins/
  manifest.ts      reads and checks one oms.json, and a person's settings against it; pure
  registry.ts      every plugin under a folder, by kind and id, read once at start; a plugin's files, kept to its folder
  gate.ts          what a plugin may reach and with what key (below); pure, shared by both hosts
  bridge.ts        calls, errors and relayed sockets over the port; every message checked on arrival; PluginHost
  host.ts          the Studio's host: a code plugin's page, its session, scheme, proxy, floor and lifecycle
  chrome-host.ts   oms's host: the same, as a target in its headless Chrome
apps/desktop/src/main/voice.ts                   the call into a voice plugin: settings checked, key to the host, answer checked
apps/desktop/src/preload/plugin.ts               the page's preload: hands the port to the page, nothing else
apps/desktop/src/plugin-page/host.ts             the Studio's script in the page: imports the plugin, answers calls
apps/desktop/src/shared/plugin.ts                manifest, voice and bridge types, shared by main, page, renderer and oms
apps/desktop/src/shared/words.ts                 what the voices share: word grouping, rounding, a provider's JSON answer
apps/desktop/scripts/build-plugins.mjs           esbuild: each code plugin and the page script into resources/plugins/
apps/desktop/scripts/test-plugins.mjs            both hosts end to end, in pnpm test:ui
```

`build-plugins.mjs` runs beside `build-preview.mjs` in `dev` and `build` (and so `package`). Each code plugin is
bundled into one ES module (`platform: 'browser'`; a Node built-in fails the build), copied with its `oms.json`.
`resources/**` is already in the installer, and `resources/plugins/` is ignored by git. `oms`'s build
(`scripts/build-cli.mjs`) copies the same `resources/plugins/` into `dist/`.

Plugins are never imported by the main process or `oms`: the registry reads them from `resources/plugins/` at start
(`index.ts`, `apps/cli/worker.ts`), so the Studio's own plugins take the path a later plugin will. Tests read the
manifests from `apps/desktop/plugins/` itself.

## The manifest

```jsonc
{
  "manifest": 0,
  "kind": "voice",
  "id": "minimax",
  "version": "1.0.0",
  "name": "MiniMax",                         // a product name: never translated
  "note": "Natural Chinese voices",
  "order": 3,                                // its place in a list of its kind
  "main": "index.js",
  "hosts": ["api.minimax.io", "api.minimaxi.com"],
  "credential": { "header": "Authorization", "scheme": "Bearer", "env": "MINIMAX_API_KEY" },
  "settings": {
    "region":  { "label": "Site", "enum": [{ "value": "global", "label": "minimax.io" }, { "value": "china", "label": "minimaxi.com (mainland China)" }], "default": "global", "env": "MINIMAX_REGION" },
    "groupId": { "label": "Group id (optional)", "pattern": "[0-9]{1,40}", "optional": true, "env": "MINIMAX_GROUP_ID" },
    "model":   { "label": "Model", "pattern": "[A-Za-z0-9_.:-]{1,80}", "optional": true, "placeholder": "speech-2.8-hd", "env": "MINIMAX_TTS_MODEL" }
  },
  "capabilities": ["speak", "voices", "transcribe"],
  "guide": { "steps": ["Sign in to MiniMax’s platform: …", "Create a key under API Keys. …"], "link": "https://www.minimax.io/…", "linkLabel": "Open MiniMax’s keys" },
  "translations": { "zh": { "Natural Chinese voices": "自然的中文音色", "Site": "站点", "…": "…" } }
}
```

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
{ t: 'call', id, method, args }          { t: 'cancel', id }
{ t: 'socket', sid, event: 'open' | 'message' | 'error' | 'close', … }    // a relayed socket's events
// page → host
{ t: 'ready' }                           { t: 'event', id, event }        // a model's text as it streams
{ t: 'result', id, value }               { t: 'error', id, message, status? }
{ t: 'socket-open', sid, url }           { t: 'socket-send', sid, data }  { t: 'socket-close', sid }
```

Every message is JSON, bytes packed as base64 (`pack`, `unpack`), so the same messages cross Electron's MessagePort and
`oms`'s DevTools binding. `bridge.ts` checks each one on arrival; one the page does not send breaks the bridge and
fails every call waiting on it. A call has a deadline, and a stop (`AbortSignal`) ends it at once and tells the page.
An error comes back as a `PluginError`: the plugin's own words, named, and the provider's status where there was one.
What a kind answers is checked by its caller before anything uses it: `voice.ts` a clip (bytes, at most 50 MB) and
words with finite times, `agent/model.ts` a message whose parts are text or tool calls naming a tool. The page never
had a key to leak into an error.

A call says what it may reach with (`Access`): its key, and for a protocol the provider it is for. The host this
process runs plugins in is set once at start (`usePluginHost`: the Studio's `ElectronPluginHost`, `oms`'s
`ChromePluginHost`); tests use an in-process one (`src/main/plugins/__tests__/direct-host.ts`) or a fake.

## The kinds

### Voice (slice 1, built)

```ts
speak(setup, voice: string, text: string, speed: number, io): Promise<{ audio: Uint8Array; words: Word[]; misread? }>
voices(setup, io): Promise<{ id, name, language? }[]>
transcribe?(setup, flac: Uint8Array, language: string, io): Promise<Word[]>   // capability "transcribe"
```

`setup` is the plugin's settings as the person saved them, checked against its manifest, never the key; `io` is the
page's network (`fetch`, `socket`), through which a test gives recorded answers.

- Each provider's branch of `speak`, `voicesOf` and `recording.ts`'s `transcribe` is its plugin, with its readers
  (`azureWords`, `elevenLabsWords`, `miniMaxWords`, `openAiWords`, `azureAudio`, `azureText`) and their tests.
  `groupWords`, `round` and `answer` are shared through `src/shared/words.ts`, which each bundle includes.
- `voice.ts` keeps `Speech` and `speak`, `voicesOf` and `transcribe`: the registry's plugin, its settings checked,
  a call through the host. `narration.ts`, `recording.ts`, `workspace.ts` and `oms` call them as before.
- `VoiceKind` is a `string` checked against the registry wherever it crosses IPC. `VOICE_KINDS`, `VOICE_NAMES`,
  `TRANSCRIBERS`, the renderer's `PROVIDERS` and `VOICE_GUIDES` are gone: Settings and the voice view read
  `voicePlugins()`, one new `StudioApi` method.
- `cleanVoice` checks the form against the manifest's settings; the form is drawn from them. `VoiceView` and
  `VoiceInput` carry a voice's settings as one object, `settings`.
- `settings.json`'s `voices` (each voice's settings flat beside its chosen voice) and `keys.json`'s `voice:<id>` keep
  their shape; a v0.1 file is a test fixture.

### Model preset (slice 2, built)

```jsonc
{ "manifest": 0, "kind": "model", "id": "deepseek", "version": "1.0.0", "name": "DeepSeek", "note": "Chat Completions",
  "order": 4, "protocol": "openai", "baseUrl": "https://api.deepseek.com", "model": "deepseek-chat", "images": false,
  "translations": { "zh": { "Chat Completions": "Chat Completions" } } }
```

The nine presets that were `PRESETS` in `settings.tsx` are nine folders in `plugins/model/`, in the same order and
words; a data plugin is its manifest alone, copied by the build. They reach the renderer on `Providers.presets`, the
reply Settings already has, so no IPC method was added and the form has them as it opens. A preset is copied into
`settings.json` when the person saves a provider from it, so a preset changed in a later release changes nothing set
up. `manifest.ts` refuses a preset whose protocol is not `anthropic` or `openai` (slice 3 reads them from the
registry), whose address is neither `https` nor plain `http` on this machine (or carries a query), whose model has
a blank, or whose note has no Chinese.

### Protocol (slice 3, built)

```ts
call(request: ProtocolRequest, io: PluginIo, context: CallContext): Promise<Message>   // text sent as events
// ProtocolRequest: { baseUrl, model, images, system, tools, messages }; the conversation in the Messages shape
// CallContext: { emit(text), signal }: what a page gives a call after its network
```

- **One page a provider.** A protocol names no hosts. A call names its provider (`Access.provider`: its id and
  origin) and runs in that provider's own page, session and gate, which reach that origin alone: HTTPS anywhere, plain
  HTTP only on this machine (`providerOrigin`). Two providers on one address with different keys never share a page,
  so neither's key can reach the other's requests.
- `anthropic` is the Messages call with the official SDK bundled for the page (about 370 KB), `dangerouslyAllowBrowser`
  on and a placeholder key: the page has no key to guard. Anthropic's own extras (fallbacks, effort, caching) stay
  inside it, keyed on the address as before. The host drops whatever the page sent in the credential's header, and the
  SDK's browser marker, and sets the key.
- `openai` is `openai.ts` moved whole: `toChat`, `readStream` and the call over the page's `fetch`, with `chatTokens`
  brought from `usage.ts`.
- The bridge carries `event` (the text as it comes) and `cancel`; a stop ends the call at once and tells the page.
  An error keeps the provider's `status`, and `failure()` words it for the person as before (`PluginError`).
- `agent/model.ts` keeps `caller(provider, system, tools): Call` and checks the answer is a message before the loop
  reads it. The loop, the tools, approvals, checkpoints and `usage.jsonl` stay in the main process.
- `Protocol` in `shared/api.ts` is a `string` checked against the registry; stored providers say `anthropic` or
  `openai` already. A preset over a protocol the Studio lacks is refused at load.
- The protocols are type-checked with Node's types (`tsconfig.node.json`): the SDK's types bring Node's globals, which
  clash with the preview's in the browser project. The build still refuses a Node import in them.

### Skill (slice 4, built)

`skill/film/` holds `SKILL.md` (moved from `src/main/film/film.md` with its history) and
`{ "kind": "skill", "id": "film", "file": "SKILL.md" }`. The registry reads a skill's text with its manifest, and
refuses one whose file is missing, empty or outside its folder. `filmSkill()` (`film/film.ts`) is `skill('film')`,
given to the built-in agent, Claude Code and Codex as `FILM_SKILL` was. `oms`'s own skill (`apps/cli/skills/oms/`)
stays where it is; its `film-format.md` is cut from `SKILL.md` when `oms` is packed, as it was from `film.md`.
Choosing among several skills (an explainer, a product demo) is a product decision not taken here: the kind lets it be
made without moving code.

## Translations

A plugin's `name` is a product name and is not translated. Every other string of a manifest a person reads (a note,
a setting's or a choice's label, a guide's steps and link, a `missing` message) is English with its Chinese in the
manifest's `translations.zh`, and `manifest.ts` refuses one without it, so a bundled plugin missing its Chinese fails
the gate. The renderer shows them through `pluginText` (`src/shared/plugin.ts`); `test-i18n.mjs` draws Settings in
Chinese from the manifests themselves. An error the main process throws with a plugin's message is translated as any
system message is, through `translations.ts`.

## What the tests pin

- **Network and keys, end to end** (`scripts/test-plugins.mjs`, in `pnpm test:ui`): the built voices and a rogue
  plugin run in both hosts, the Studio's sandboxed pages and `oms`'s headless Chrome, against a fake vendor in place
  of the network. MiniMax reaches its own host with the key and its two links without it; OpenAI's upload carries a
  take byte for byte; the rogue plugin's `fetch` elsewhere, plain HTTP, a link never offered, its own WebSocket, a
  relayed socket elsewhere and an image elsewhere are all refused, and the fake vendor sees none of them.
  The protocols, in the Studio's pages: Messages through Anthropic's SDK streams with the provider's key in place of
  its placeholder and nothing of the page's; two providers on one address at once each send their own key; a server
  on this machine gets plain HTTP and no key; an unreachable provider fails as the network would; a stop ends a
  streaming call at once. `OMS_TEST_NETWORK=1` adds real requests through the Studio's proxy with a key that is not
  one: an Azure voice list and a Messages call to Anthropic, each refused 401 by the service.
- **A call to the model** (`model.test.ts`, the plugins' code in this process through a real gate): each provider's
  own key, streamed text, a stop, failures worded for the person, an answer that is not a message refused.
  `pnpm test:control` sends real agent turns through the Chat Completions plugin to a mock model.
- **The gate** (`plugins.test.ts`): its own hosts over HTTPS only, no port, user or look-alike host; a wildcard only
  below its name; a protocol's page its one provider's origin, plain HTTP only on this machine; the key only while a call holds it and on no other host; a link offered only by its own hosts,
  once, with GET, and forgotten when the last call ends.
- **The bridge**: results and errors named, a message the page does not send breaks it, a deadline fails a call, a
  socket opened only to the plugin's hosts with the key in its handshake, bytes packed and unpacked whole, the key in
  no message.
- **Manifests**: every bundled one read; each refusal above has a case; settings checked with their defaults.
- **Disk**: a v0.1 `settings.json` and `keys.json` read as they are, and voices written back in the same shape
  (`providers.test.ts`).
- **Each voice**: its recorded answers (moved from `voice.test.ts` and `recording.test.ts`), with no key in anything
  it sends.
- **Translations**: `test-i18n.mjs` draws Settings in Chinese from the manifests' own.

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

### Slice 2: model presets (built, 2026-12-01)

`model/*/oms.json`, `Providers.presets`, the model form reading it, `PRESETS` deleted, the notes' Chinese moved into
the manifests. Every suite now reads the plugins from source in one Vitest setup file
(`src/main/plugins/__tests__/setup.ts`).

### Slice 3: model protocols (built, 2026-12-01)

Built as above. Beyond the plan: one page a provider (the plan had one a protocol, which would have shared a key
between two providers on one address), the host owning the credential header, and an in-process host for tests
(`src/main/plugins/__tests__/direct-host.ts`). `test-connection.ts` needed no change.

### Slice 4: the skill (built, 2026-12-01)

Built as above; `pnpm test:control` sends real agent turns with the skill read from its plugin.

## Risks

- **A page's cost on macOS and Linux is not measured** (Windows: about 140 ms and 21 to 30 MB private memory a page).
  Pages start on their first call and close after a minute idle, and a protocol's is one a provider in use. If it is
  too heavy there, the fallback is one page a kind, at the cost of its plugins sharing a gate.
- **Streaming over real HTTPS through the proxy** is checked against Anthropic only with a refused key
  (`OMS_TEST_NETWORK`); a real streamed answer is checked by hand before a release.
- **A framework with no outside user grows**: the manifest holds only fields a bundled plugin uses; a field with no
  plugin using it is deleted in the change that stops using it.
- **Two hosts drift**: the Studio's and `oms`'s hosts share the gate, the bridge, the page script and the end-to-end
  test; a plugin is never written for one of them.
- **The protocols are type-checked with Node's types**, so a Node global (`Buffer`) in them would pass the type-check;
  the end-to-end test runs them in a real page, where it would fail.

## Not built

Installing a plugin from outside, a catalogue (motionhub's index is the likely one), signatures checked on load, a
reviewed build from source, revocation, MCP servers, and choosing among skills. Opening the framework is the decision
ADR 0028 leaves for later.

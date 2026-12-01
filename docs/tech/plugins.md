# Plugins

> **Status:** Plan · **Updated:** 2026-12-01

How the Studio's voices, model presets, model protocols and skill move into its own plugin framework
([ADR 0028](../adr/0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)), slice by slice, before any of it
is offered to others.

## Where it ends

```
apps/desktop/plugins/            the Studio's plugins, copied to resources/plugins/ by the build
  azure/ elevenlabs/ minimax/ openai-voice/     kind voice, code
  anthropic/ openrouter/ openai/ deepseek/ …    kind model, data (the presets now in settings.tsx)
  messages/ chat-completions/                   kind protocol, code (now agent/model.ts, agent/openai.ts)
  film/                                         kind skill, data (now film/film.md)
apps/desktop/src/main/plugins/
  manifest.ts      reads and checks an oms.json; refuses an unknown kind, a missing entry, a host that is not a name
  host.ts          a plugin's sandboxed page on oms-plugin:, started on its first call, closed when idle; its hosts
                   enforced and its key added in its session's webRequest
  bridge.ts        the one message port, its messages typed in src/shared/plugin.ts and checked on arrival
apps/cli/plugins.ts                the same plugins in oms's headless Chrome, through request interception
```

`oms.json`, as far as the first slice needs it:

```json
{
  "manifest": 0,
  "id": "elevenlabs",
  "kind": "voice",
  "name": "ElevenLabs",
  "version": "1.0.0",
  "main": "index.js",
  "hosts": ["api.elevenlabs.io"],
  "credentials": { "key": { "header": "xi-api-key" } },
  "settings": { "model": { "type": "string", "optional": true } }
}
```

A voice plugin's code exports `speak(setup, voice, text, speed) → {audio: Uint8Array, words, misread?}` and
`voices(setup) → VoiceChoice[]`, and, where the provider can, `transcribe(setup, audio) → words` (which
`recording.ts` uses for a person's own take), where `setup` holds its settings and never its key. In `oms` the key is
read from the environment as it is now, and added by the host the same way. The word-time readers
(`groupWords`, `azureWords`, `miniMaxWords`, …) move with their plugin, and their tests with them.

## Slices

1. **Voices.** The four providers become plugins; `voice.ts` keeps the `Speech` shape and becomes the call into the
   host. `VoiceKind` stops being a closed union: Settings lists the voice plugins loaded. First, before anything is
   moved: whether `webRequest.onBeforeSendHeaders` adds a header to a WebSocket handshake from a sandboxed page, which
   Azure needs. If it does not, the host offers the plugin a socket it opens itself, keyed by the manifest. The tests
   that pin this slice: a request to a host not named is refused; the key never reaches the page (a plugin that echoes
   its requests is answered without it); `settings.json`'s `voices` from v0.1 load unchanged; `oms voice` speaks
   through the same plugin.
2. **Model presets.** The `PRESETS` array becomes nine data plugins; the model form lists them. Nothing is code, so
   nothing runs in a page.
3. **Model protocols.** `messages` and `chat-completions` run in pages: the conversation and tools go in as messages, the
   stream's text and the finished message come back. The agent loop, its tools and its approvals stay in the main
   process. The Anthropic SDK runs in the page with its browser guard turned off on purpose: the page holds no key.
4. **The skill.** `film.md` becomes the `film` skill plugin; the agent's system prompt is read from it. A second skill
   (a genre: an explainer, a product demo) is the test that the kind is worth having.

MCP servers wait for their own ADR.

## Open after the slices

Installing a plugin from outside, a catalogue (motionhub's index is the likely one), signatures checked on load, a
reviewed build from source, and revocation: the decision that opens the framework, which ADR 0028 leaves for later.

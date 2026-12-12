# Your own voice: recorded and cloned

> **Status:** Plan · **Updated:** 2026-12-12

How a person narrates an explainer in their own voice: recorded line by line in the Studio, or cloned once at their own
voice provider and then used like any voice, with the clone filling the lines a recording lacks.

## Conclusion

Four slices, each usable on its own, in this order:

1. **Record in the Studio**: a microphone in the Voice view, a take per line (or one take of the film), cut and levelled
   into `voice/` as a spoken narration is. No provider is needed.
2. **Import a take in the Studio**: the Voice view's door onto what `oms voice --recording` already does.
3. **Clone your voice**: a voice plugin gains a `clone` capability (MiniMax and ElevenLabs first); the person, and never
   the agent, makes a clone from their own recording after saying it is their voice. The clone is then an ordinary
   `provider:voiceId` voice, so the film format, the narration pipeline, captions and export do not change.
4. **Recording first, clone fills**: in a film voiced from a recording, a line that was never recorded or whose words
   changed is spoken by the person's clone instead of being recorded again.

Nothing here changes `@motionhub/runtime`: a filled line's clip carries the film's voice and says who spoke it, which the
preview core already accepts (`preview/core.tsx` matches a clip by its line's text and the film's voice).

## Where it starts

- A film's voice is `<Film voice="provider:name">`; `narration.ts` speaks each line into `voice/<key>.mp3` with
  `voice/<key>.json` (its words' times) and `voice/lines.json` maps lines to clips
  ([ADR 0011](../adr/0011-narration-is-synthesized-per-line-and-times-the-captions.md),
  [ADR 0012](../adr/0012-a-narration-speaks-through-the-persons-own-voice-provider.md)).
- A recording is already a voice: `recording:<name>`. `recording.ts` has `voiceRecording` (one take, transcribed by a
  voice plugin's `transcribe`, aligned character by character, a line under 75 % as written stops it) and `voiceClips`
  (a clip a line, words timed by their share of characters). Both are reached only from `oms voice`; the Voice view
  says a recording film speaks from a recording and offers nothing to make or change one.
- Voices are plugins (`plugins/voice/{azure,elevenlabs,minimax,openai}`) with `speak`, `voices`, `transcribe` and
  `pause` capabilities, run in sandboxed pages that reach only their manifest's hosts, keys sealed in `keys.json`
  ([plugins](plugins.md)).
- No window may use the microphone: the browser and plugin sessions refuse every permission, and the main window asks
  for none. The macOS build is hardened with no audio-input entitlement and no `NSMicrophoneUsageDescription`.

## Slice 1: record in the Studio

**What the person sees.** In a film whose voice is `recording:<name>` (or a new film, where the Voice view offers "Use
my own voice", which has the agent write `voice="recording:me"`), each line's row has a record button. Record the film
opens a prompter: the line large, the next one small, a level meter, a three-beat count-in, Space to stop and move on,
R to take the line again, Esc to leave. A line can be played back, kept or taken again; the last take kept wins. A
whole-film take is the same prompter running without stops, then cut by `voiceRecording`.

**How.**

- **Microphone.** The main window's session answers `media` requests with audio only, from the Studio's own renderer
  origin and nothing else (`oms-preview:`, the browser partition and plugin pages keep refusing all). On macOS:
  `NSMicrophoneUsageDescription` in `extendInfo`, the `com.apple.security.device.audio-input` entitlement for the
  hardened runtime, and `systemPreferences.askForMediaAccess('microphone')` before the first take; a refusal says where
  to turn it on. Windows and Linux need nothing from the build; a denied device is said with the OS's settings page.
- **Capture** in the renderer: `getUserMedia` with echo cancellation, noise suppression and gain control off (a voice
  for a film, not a call), a chosen input device remembered in `settings.json`, `MediaRecorder` to Opus in WebM. While
  recording, the preview is muted.
- **To disk** through one new `StudioApi` method, `saveTake(line: string | null, audio: Uint8Array)`: the main process
  checks the line is the open film's, caps the size, writes the raw take to `.oms/takes/<sha256>.webm` (the person's
  source, never deleted by the Studio), then cuts it into `voice/` as `voiceClips` does: silence trimmed at the ends,
  levelled to −16 LUFS, clip key `clipKey(voice, 'take:<hash>', text)`.
- **Word times**: by a transcriber where the person has one set up (a short request per line, logged in `usage.jsonl`),
  which also checks the take says the line (the same 75 % rule, said on the row, the take still kept); else by
  characters, marked estimated as today.
- **Agent**: nothing new. `check` already names lines not yet spoken; for a recording film it says to record them in the
  Voice view.

**Tests**: the permission handler (audio from the main renderer only; video, other origins and partitions refused);
`saveTake` refusing a line that is not the film's and an oversized take; a take cut, levelled and written under its key
with `lines.json`; the prompter's keys (jsdom); `i18n.test.ts` for every new label.

## Slice 2: import a take in the Studio

Import a take (a file chosen in a dialog) runs `voiceRecording` with the transcriber the person picks, its progress on
the Voice view, and shows `recordingReport`'s findings: lines read otherwise (each a row to take again in slice 1's
prompter), words said between lines. Import clips (a folder) runs `voiceClips`. The Voice view stops saying the Studio
cannot import one, and `sound-and-captions.md` is corrected.

## Slice 3: clone your voice

**What the person sees.** Settings → Voices → My voice → Clone my voice: which provider (those set up whose plugin can
clone), a passage to read for 30 to 90 seconds in the prompter (or a recording they choose), a consent statement to
tick, what it costs and that the sample leaves the computer for that provider, then a sentence to hear in the clone.
The clone is listed under that provider's voices as theirs, picked for a film like any other, and can be deleted at the
provider from the same place.

**How.**

- **Plugin capability `clone`**, and its calls in `plugins/sdk/plugin.ts`:
  `clone(settings, { name, samples: Uint8Array[], language, denoise }, io): { voiceId, expires? }` and
  `forget(settings, voiceId, io)`. The manifest check requires `voices` and `speak` beside it.
  - **MiniMax**: upload the sample as a file for voice cloning, then the voice-clone call with a voice id the Studio
    makes (`oms-<random>`); a clone not used in synthesis within its grace period is dropped by MiniMax, so hearing the
    sentence right after cloning keeps it (and is when MiniMax charges for the clone). The Studio says both.
  - **ElevenLabs**: Instant Voice Cloning (add a voice with the samples); needs a paid plan, which the guide says.
  - Azure Personal Voice and OpenAI's custom voices are gated by their makers' approval: not offered until a person can
    get one without it.
  - The exact endpoints, limits (length, size, formats) and prices are checked against each maker's documentation when
    the slice is built, and each plugin is tested against recorded answers as the voices are now.
- **Only the person clones.** It is a Settings action through a new `StudioApi` method, `cloneVoice(input)`, which the
  main process refuses without the consent flag; no agent tool clones, and `list_voices` only marks a clone as the
  person's own.
- **Consent**: the person states the voice is theirs, or that they hold its owner's written permission. The statement,
  when, and the sample's SHA-256 are kept with the clone; the sample itself is not.
- **What is kept**: `settings.json` gains `clones` (`{ provider, voiceId, name, language, createdAt, consentAt,
  sampleHash, expires? }`); no key and no audio. A sample recorded in the wizard is a file the person saves where they
  choose (default: the workspace), so it can be cloned again at another provider; the Studio keeps no voice of anyone's
  in its own data.
- **Usage**: each clone is a line in `usage.jsonl` of the project it was made from, or none outside a project; the
  anonymous count gains `voice_cloned` with the provider only (ADR 0025's fixed list).

**Tests**: each plugin's `clone` and `forget` against recorded answers with no key sent; `cloneVoice` refused without
consent; `settings.json` read and written with `clones` and an old file read as it is; a clone listed by `list_voices`
as the person's own.

## Slice 4: recording first, the clone fills

**What the person sees.** In a recording film, the Voice view's lines not recorded or changed since their take show
"Fill with my voice", one line or all. A filled line is marked as the clone's, plays in place, and is replaced by a
take the moment one is recorded. The agent's `voice_lines` on a recording film fills the same lines when the person has
chosen a clone for it, and otherwise says to record them.

**How.**

- **Which clone**: the person's choice in the Voice view, kept per project in `.oms/voice.json` (`{ fill:
  "minimax:oms-…" }`); Settings' My voice offers it as the default for new projects.
- **The clip**: spoken by the clone through `narration.ts`'s own path, written with `voice` set to the film's
  (`recording:<name>`, so the preview core plays it), a new field `by: "minimax:oms-…"`, and key
  `clipKey(filmVoice, 'fill:<clone>', text)`, so a take and a fill of the same words never share a clip.
- **Sound**: both are levelled to −16 LUFS already; a fill is cut at its silences as a take is. The Voice view says the
  two may differ in room and tone, which a person hears before exporting.
- **Elsewhere**: a filled clip plays on any computer like any clip in `voice/`; filling more needs the clone, which
  lives in the person's provider account.

**Tests**: which lines `voice_lines` fills in a recording film, and that it leaves takes alone; a fill's clip key and
`by`; a take replacing a fill; `check`'s notes for a film with takes and fills.

## Decisions to record

When slice 1 lands, an ADR: **the renderer may use the microphone, audio only, in the main window** (the first device a
window of the Studio's reaches). When slice 3 lands, an ADR: **a voice is cloned only by the person, at their own
provider, after a consent statement, and the Studio keeps no voice sample**; it amends ADR 0012 ("no voice runs inside
the Studio" stands: a local cloning model, such as a speech server the person runs, is a later provider, not this plan).

## Order and files

| Slice | Main | Renderer | Plugins | Docs |
| --- | --- | --- | --- | --- |
| 1 | `index.ts` (permission, macOS ask), `recording.ts` (`saveTake`), `shared/api.ts` | `voice-view.tsx`, a prompter | — | ADR, `architecture.md`, `design.md`, CHANGELOG |
| 2 | — | `voice-view.tsx` | — | `sound-and-captions.md`, CHANGELOG |
| 3 | `voice.ts` (`clone`, `forget`), `workspace.ts` (`clones`), `shared/api.ts` | `settings.tsx` (My voice) | `sdk/plugin.ts`, `minimax`, `elevenlabs`, manifest check | ADR, [plugins](plugins.md), CHANGELOG |
| 4 | `narration.ts` (fill), `agent/tools.ts` (`voice_lines`, `check`) | `voice-view.tsx` | — | `sound-and-captions.md`, CHANGELOG |

Build config for slice 1: `electron-builder.yml` (`NSMicrophoneUsageDescription`) and the macOS entitlements file.
Each slice ends driven in the app with the run-desktop skill and a real export listened to; slices 1 and 3 also on a
signed macOS build, where a missing entitlement only shows.

## Open questions

- Whether to record while the scene plays, so a take is paced to its picture (the prompter shows the scene beside the
  line, the narration muted): wanted for explainers, but slice 1 works without it.
- Whether a light noise reduction (ffmpeg's `afftdn`) is offered on a take, off by default.
- Whether a project's raw takes in `.oms/takes/` should instead be beside `voice/`, where git keeps them.

# Your own voice: recorded and cloned

> **Status:** Plan · **Updated:** 2026-12-12

How a person narrates an explainer in their own voice: recorded line by line in the Studio, cleaned of noise and
fillers, or cloned once at their own voice provider and then used like any voice, with the clone filling the lines a
recording lacks; and where the voices a person uses, their own and the AI voices they like, are kept.

## Conclusion

Five slices, each usable on its own, in this order:

1. **Record in the Studio**: a microphone in the Voice view, a take per line (or one take of the film), cut, cleaned
   and levelled into `voice/` as a spoken narration is. No provider is needed.
2. **Import a take in the Studio**: the Voice view's door onto what `oms voice --recording` already does.
3. **My voice**: the voices a person uses, in one list at the top of Settings' Voice Services: their recording, their
   clones and the AI voices they starred. It replaces each provider's single `voiceId`.
4. **Clone your voice**: a voice plugin gains a `clone` capability (MiniMax and ElevenLabs); the person, never the
   agent, clones from a sample after a consent statement, and the sample is kept in My voice. The clone is an
   ordinary `provider:voiceId` voice, so the film format, the narration pipeline, captions and export do not change.
5. **Recording first, clone fills**: in a film voiced from a recording, a line never recorded or whose words changed
   is spoken by the person's clone instead of being recorded again.

Beside them, an export whose narration is synthesized or cloned carries an AI-content label in its metadata
(below).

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
  ([plugins](plugins.md)). Each provider keeps one chosen `voiceId` in `settings.json`.
- No window may use the microphone: the browser and plugin sessions refuse every permission, and the main window asks
  for none. The macOS build is hardened with no audio-input entitlement and no `NSMicrophoneUsageDescription`.

## The Voice view, made over

Today's Voice view (`voice-view.tsx`, `design.md`'s workspace) was made for a provider's voice: its head counts lines
voiced and waiting; each line's row holds ▷, its text, its length or Waiting, and @; the side holds the film's voice,
an always-open picker and Voice N lines. A recording film's view only says the Studio does not speak over it. With
takes, cleaning, clones and fills, a line has a source and things to do, so the view is made over, a part with each
slice:

```
┌ ← Picture   Voice   12 lines · 7 recorded · 2 filled · 1 AI · 2 to record · 1:48   [All|To do|Issues] ┐
├──────────────────────────────────────────────┬─────────────────────────┤
│ Scene 1  0.0–12.4 s           ▷ Play scene   │ 1 Narration             │
│  ▷ Heat moves downhill…     Take 3.2 s  ~~ ⋯ │   [My recording|AI voice]│
│  ▷ unless you push it.      Filled 1.9 s   ⋯ │   recording:me           │
│  ▷ That is a fridge.        To record   ● R  │   fills: minimax:oms-…   │
│ Scene 2  …                                   │   [Change voice…]        │
│  ▷ …            Read otherwise 62 %  ⚠     ⋯ │ 2 Microphone             │
│                                              │ 3 [● Record 2 lines]     │
│                                              │ 4 Cleaning               │
│                                              │ 5 Findings               │
└──────────────────────────────────────────────┴─────────────────────────┘
```

- **Head**: lines counted by source (recorded, filled, AI, to record) and the narration's length; filters All, To do
  (waiting or changed) and Issues (read otherwise, cut short, misread), so a long film's work is found at once.
- **A line's row**: its state as a tag (Take, Filled, AI, To record, Words changed, Read otherwise, Cut short), a row
  with an issue lit. On hover, beside ▷ and @: Record (or Record again), Fill with my voice, its takes to choose from
  (the one chosen is used, not merely the last), and Before / After to hear its cleaning. A take's row draws a thin
  waveform with a mark at each cut. The words stay the film's: they change through the agent, never in the view.
- **The prompter** takes the script's column in place (not a dialog), the side staying in reach; Esc returns to the
  script with the line just taken lit.
- **The side**, in order: (1) Narration: My recording or AI voice, the voice, and for a recording the clone that fills;
  Change voice… opens the picker as a drawer (My voice first, with its stars, then each provider's voices), no longer
  always open; (2) Microphone, for a recording: the device, its level and whether the room's noise floor is measured,
  linking to My voice; (3) the one action for the source, with its cost: Record N lines, Voice N lines or Fill N lines;
  (4) Cleaning for the film: shorten pauses, fillers, noise reduction; (5) Findings: words a voice misread (as now),
  lines read otherwise, words said between lines, fillers cut, each opening its row.
- **Keys**: J and K move between lines, Space plays the line, R records it, F fills it.
- **Later**: Again on an AI voice's line, a variant number in its clip key, to hear another reading and keep one.

| Slice | The view gains |
| --- | --- |
| 1 | the head's counts and filters, the picker as a drawer, Narration's two sources, the row's states and Record, the prompter, Microphone, Cleaning, Findings, the keys |
| 2 | Import a take and Import clips in the side, their findings in Findings |
| 3 | My voice's group and stars in the picker |
| 5 | Filled, Fill with my voice for a line or all, the clone that fills |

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
  for a film, not a call), the input device chosen in My voice, `MediaRecorder` to Opus in WebM. While recording, the
  preview is muted.
- **To disk** through one new `StudioApi` method, `saveTake(line: string | null, audio: Uint8Array)`: the main process
  checks the line is the open film's, caps the size, writes the raw take to `.oms/takes/<sha256>.webm` (ignored by
  git, the person's source, never deleted by the Studio), then cleans and cuts it into `voice/` as `voiceClips` does:
  levelled to −16 LUFS, clip key `clipKey(voice, 'take:<hash>:<cleaning>', text)`, so a take cleaned otherwise is
  another clip.
- **Word times**: by a transcriber where the person has one set up (a short request per line, logged in `usage.jsonl`),
  which also checks the take says the line (the same 75 % rule, said on the row, the take still kept); else by
  characters, marked estimated as today.
- **Agent**: nothing new. `check` already names lines not yet spoken; for a recording film it says to record them in the
  Voice view.

**Cleaning a take.** Each is shown on the row, heard before and after, and undone by choosing the raw take; the raw
file is never changed.

- **Silence** trimmed at the ends, and a pause inside a line longer than 0.8 s shortened to 0.5 s (on by default).
- **Noise reduction**: ffmpeg's `afftdn` with the room's noise floor measured in My voice's five seconds of silence
  (off by default, a switch per film).
- **Fillers** (啊, 额, 呃, 嗯, um, uh, er), on by default where the take has word times: a filler heard that the line
  does not hold is cut, joined with a 15 ms crossfade, and listed on the row. Transcribers often drop fillers from
  their words, so the gap between two words that holds voice (ffmpeg's `silencedetect` finding none) is taken as one
  too. How well each transcriber (MiniMax, ElevenLabs, OpenAI) hears fillers is measured on recorded takes in Chinese
  and English before the default is decided; without a transcriber, fillers are not touched and the row says why.
- A filler written in the line (`<Line>嗯，这就是……</Line>`) is the script's, and kept.

**Tests**: the permission handler (audio from the main renderer only; video, other origins and partitions refused);
`saveTake` refusing a line that is not the film's and an oversized take; a take cut, levelled and written under its key
with `lines.json`; fillers found from words and from voiced gaps, a written filler kept, the cuts' filter graph; the
prompter's keys (jsdom); `i18n.test.ts` for every new label.

## Slice 2: import a take in the Studio

Import a take (a file chosen in a dialog) runs `voiceRecording` with the transcriber the person picks, its progress on
the Voice view, then the same cleaning, and shows `recordingReport`'s findings: lines read otherwise (each a row to
take again in slice 1's prompter), words said between lines. Import clips (a folder) runs `voiceClips`. The Voice view
stops saying the Studio cannot import one, and `sound-and-captions.md` is corrected.

## Slice 3: My voice

**What the person sees.** Settings' Voice Services (语音服务, its name kept) opens with **My voice** above the
providers: one list of the voices the person uses, each row its source (recording, clone or AI voice), its provider and
name, an optional note ("for product explainers"), Hear, Make default and Remove. Below the list: the microphone (the
input device, its level, five seconds of the room's silence for its noise floor, warnings for clipping, a level too
low or a room too live). In the Voice view's picker, My voice is the first group, every voice has a star that adds it
to My voice without leaving the film, and a new project's default voice is chosen from the list.

**How.**

- `settings.json` gains `myVoices`: `{ voice: "provider:id" | "recording:<name>", source: "recording" | "clone" | "ai",
  note?, default? }[]`, and the microphone's device and noise floor. It replaces each provider's `voiceId`: on first
  read, each provider's chosen voice becomes an entry, in the providers' order, the first the default. Changelog:
  nothing is lost; a downgraded Studio no longer sees which voice each provider had chosen.
- `list_voices` lists My voice first, marked as the person's own, each with its note, so "my usual voice" or "my clone"
  names one.
- No "recently used": what a person stars is what they mean.

**Tests**: `settings.json` read with providers' `voiceId` and written with `myVoices`; starring from the picker;
`list_voices`' order and marks.

## Slice 4: clone your voice

**What the person sees.** My voice → Clone a voice: which provider (MiniMax or ElevenLabs, set up), whose voice it is
(mine, or someone's whose written permission I hold, named), a passage to read for 30 to 90 seconds in the prompter (or
a file they choose), what it costs and that the sample leaves the computer for that provider, then a sentence to hear in
the clone. The clone joins My voice, marked as a clone and, for someone else's voice, with their name. Removing it
deletes it at the provider and removes its sample.

**How.**

- **Plugin capability `clone`**, and its calls in `plugins/sdk/plugin.ts`:
  `clone(settings, { name, samples: Uint8Array[], language, denoise }, io): { voiceId, expires? }` and
  `forget(settings, voiceId, io)`. The manifest check requires `voices` and `speak` beside it.
  - **MiniMax**: upload the sample as a file for voice cloning, then the voice-clone call with a voice id the Studio
    makes (`oms-<random>`). A clone not used in synthesis within MiniMax's grace period is dropped, so hearing the
    sentence right after cloning keeps it (and is when MiniMax charges for the clone); My voice warns of a clone near
    its end. The Studio says both.
  - **ElevenLabs**: Instant Voice Cloning (add a voice with the samples); needs a paid plan, which the guide says.
  - The exact endpoints, limits (length, size, formats) and prices are checked against each maker's documentation when
    the slice is built, and each plugin is tested against recorded answers as the voices are now.
- **Only the person clones.** It is a Settings action through a new `StudioApi` method, `cloneVoice(input)`, which the
  main process refuses without the consent statement; no agent tool clones, and `oms` neither clones nor records (a
  clone is an ordinary voice to `oms voice`, with the provider's key in its environment).
- **Consent**: the person ticks the statement (their own voice, or the named owner's written permission), and the
  passage they read opens with it said aloud, so the sample carries it. The statement, its wording, when, and the
  sample's SHA-256 are kept with the clone.
- **The sample is kept in My voice**: `userData/my-voice/<sha256>.<ext>`, the app's own state, never in a project. It
  is what a clone can be made again from at the other provider or after MiniMax drops one; My voice lists it, plays it,
  saves a copy where the person chooses, and deletes it, the clones made from it saying so first.
- `settings.json`'s `myVoices` entry for a clone adds `{ provider, voiceId, owner?, sample, consent: { text, at },
  expires? }`; no key.
- **Usage**: each clone is a line in `usage.jsonl` of the project it was made from, or none outside a project; the
  anonymous count gains `voice_cloned` with the provider only (ADR 0025's fixed list).

**Tests**: each plugin's `clone` and `forget` against recorded answers with no key sent; `cloneVoice` refused without
the statement; a sample written to `my-voice/` and removed with its last clone only after asking; the consent kept.

## Slice 5: recording first, the clone fills

**What the person sees.** In a recording film, the Voice view's lines not recorded or changed since their take show
"Fill with my voice", one line or all. A filled line is marked as the clone's, plays in place, and is replaced by a
take the moment one is recorded. The agent's `voice_lines` on a recording film fills the same lines when the person has
chosen a clone for it, and otherwise says to record them.

**How.**

- **Which clone**: the person's choice in the Voice view, kept per project in `.oms/voice.json` (`{ fill:
  "minimax:oms-…" }`), from My voice's clones; a project without one takes My voice's default clone.
- **The clip**: spoken by the clone through `narration.ts`'s own path, written with `voice` set to the film's
  (`recording:<name>`, so the preview core plays it), a new field `by: "minimax:oms-…"`, and key
  `clipKey(filmVoice, 'fill:<clone>', text)`, so a take and a fill of the same words never share a clip.
- **Sound**: both are levelled to −16 LUFS already; a fill is cut at its silences as a take is. The Voice view says the
  two may differ in room and tone, which a person hears before exporting.
- **Elsewhere**: a filled clip plays on any computer like any clip in `voice/`; filling more needs the clone, which
  lives in the person's provider account.

**Tests**: which lines `voice_lines` fills in a recording film, and that it leaves takes alone; a fill's clip key and
`by`; a take replacing a fill; `check`'s notes for a film with takes and fills.

## An AI voice is labelled in the export

China's measures for labelling AI-generated content (in force since 2025-09-01) and the EU AI Act's Article 50
(applying from August 2026) ask for synthetic audio to be marked. Every export whose narration holds a provider's or a
clone's speech, the export's own and `oms render`'s, writes an implicit label into the MP4's metadata: that the audio
holds AI-synthesized speech, made with OpenMotionStudio, and by which provider. A visible label (a corner mark or a
closing card) is an option in the export dialog, off by default. A narration wholly from the person's recording carries
none. What each rule requires of the label's wording and place is confirmed with someone who knows the law before the
label is built; it is one ADR, apart from this plan, since it touches every export.

## Decisions to record

- When slice 1 lands: **the renderer may use the microphone, audio only, in the main window** (the first device a
  window of the Studio's reaches).
- When slice 4 lands: **a voice is cloned only by the person, at their own provider, after a consent statement said
  in the sample; the sample is kept in the app's own data until they delete it**. It amends ADR 0012; "no voice runs
  inside the Studio" stands, and a local cloning model (a speech server the person runs) is a later provider, not
  this plan.
- With the label: **an export with AI speech is labelled in its metadata**.

## Order and files

| Slice | Main | Renderer | Plugins | Docs |
| --- | --- | --- | --- | --- |
| 1 | `index.ts` (permission, macOS ask), `recording.ts` (`saveTake`, cleaning), `shared/api.ts` | `voice-view.tsx`, a prompter | — | ADR, `architecture.md`, `design.md`, CHANGELOG |
| 2 | — | `voice-view.tsx` | — | `sound-and-captions.md`, CHANGELOG |
| 3 | `workspace.ts` (`myVoices`), `agent/tools.ts` (`list_voices`) | `settings.tsx` (My voice), `voice-view.tsx` (picker) | — | `design.md`, CHANGELOG |
| 4 | `voice.ts` (`clone`, `forget`), `workspace.ts` (clones, `my-voice/`), `shared/api.ts` | `settings.tsx` | `sdk/plugin.ts`, `minimax`, `elevenlabs`, manifest check | ADR, [plugins](plugins.md), CHANGELOG |
| 5 | `narration.ts` (fill), `agent/tools.ts` (`voice_lines`, `check`) | `voice-view.tsx` | — | `sound-and-captions.md`, CHANGELOG |
| Label | `film/capture.ts`, `apps/cli` | `export-dialog.tsx` | — | ADR, CHANGELOG |

Build config for slice 1: `electron-builder.yml` (`NSMicrophoneUsageDescription`) and the macOS entitlements file.
Each slice ends driven in the app with the run-desktop skill and a real export listened to; slices 1 and 4 also on a
signed macOS build, where a missing entitlement only shows. `design.md` changes with each slice as it lands, not
before.

## Later

- Recording while the scene plays, so a take is paced to its picture (the prompter beside the scene, the narration
  muted).
- A personal pronunciation list (names, terms, abbreviations) given to each new film's `<Film say>`.
- My voice as an entry of Home's rail, when it holds more than voices (the pronunciation list, styles, where each
  voice is used).

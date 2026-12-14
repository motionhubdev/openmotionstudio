# Your own voice (technical)

> **Status:** Plan · **Updated:** 2026-12-14

How the Studio records, cleans, imports, clones and fills a narration in the person's own voice, keeps My voice, and
labels AI speech in an export: what reaches the disk and where, the IPC surface, the audio pipeline, the plugins'
calls, the agent's tools, and the slices. What is built and why is [your own voice](../prd/your-own-voice.md).

## Conclusion

- **No format change in `@motionhub/runtime`.** A recording is already a voice (`recording:<name>`); a take and a fill
  are clips in `voice/` with the film's voice, which `preview/core.tsx` plays as it plays any clip. A clone is an
  ordinary `provider:voiceId`.
- **The renderer captures, the main process does everything else.** The main window may use the microphone, audio only;
  bytes reach the main process through new `StudioApi` methods, which write, clean, transcribe, cut and level.
- **One cleaning path** (`recording.ts`) for a line's take, an imported take's lines and a sample: trim, shorten pauses,
  cut fillers, reduce noise, level to −16 LUFS; the raw file is never changed.
- **Voice plugins gain `clone` and `forget`** (MiniMax, ElevenLabs), called only from Settings with the consent
  statement, which the main process requires.
- **`settings.json` gains `myVoices` and `microphone`** and loses each provider's `voiceId`; samples live in
  `userData/my-voice/`.
- **An export with AI speech** gets metadata written at its final mux.

## Where it starts

- `narration.ts`: `voiceFilm` speaks each line through a plugin into `voice/<key>.mp3` and `voice/<key>.json`
  (`Clip`: text, said?, voice, seconds, words) and writes `voice/lines.json` (`Narration`: voice, lines id → key);
  `normalised` levels to −16 LUFS, −1.5 dBTP, MP3 48 kHz 128 kbit/s; `clipKey(voice, model, text)`.
- `recording.ts`: `voiceRecording` (one take, transcribed in 300 s chunks, cached by hash, `alignLines` character by
  character, `HEARD_ENOUGH` 0.75, cut a little wide of the words) and `voiceClips` (a file a line, words timed by
  character share). Reached only from `apps/cli/worker.ts` (`oms voice --recording | --clips`).
- `voice.ts`: `speak`, `speakParts`, `voicesOf`, `transcribe` through the plugin host; plugins in
  `plugins/voice/*/` with capabilities `speak`, `voices`, `transcribe`, `pause` ([plugins](plugins.md)).
- `providers.ts` (`ProviderStore`): `settings.voices[kind]` holds a provider's settings and one `voiceId`; keys in
  `keys.json` as `voice:<kind>`.
- `preview/core.tsx` reads `project/voice/lines.json` and each clip, and uses one whose text matches the line and whose
  `voice` is the film's (a recording is matched by its caption alone).
- Permissions: `browser.ts` and `plugins/host.ts` refuse all in their sessions; the main window's session sets no
  handler. macOS is hardened with no audio-input entitlement and no `NSMicrophoneUsageDescription`.
- `statistics.ts` holds the fixed list of anonymous events (ADR 0025).

## What reaches the disk

| What | Where | Kept by git | Written by |
| --- | --- | --- | --- |
| A raw take (Opus in WebM, or an imported file's copy) | `<project>/.oms/takes/<sha256>.<ext>` | no | `recordTake`, `importTake` |
| The takes of each line | `<project>/.oms/takes/takes.json` | no | `recordTake`, `useTake` |
| The film's voice choices: the clone that fills, the cleaning | `<project>/.oms/voice.json` | no | `setNarration` |
| A take's, a fill's, an AI line's clip | `<project>/voice/<key>.mp3`, `<key>.json` | yes | as now, plus takes and fills |
| Which clip each line is | `<project>/voice/lines.json` | yes | as now |
| A transcript of a take, by hash, provider and language | `userData/transcripts/<hash>-<kind>-<lang>.json` | — | `recording.ts` (as `oms`'s cache) |
| A clone's sample | `userData/my-voice/<sha256>.<ext>` | — | `recordSample`, `importSample` |
| My voice, the microphone | `userData/settings.json` (`myVoices`, `microphone`) | — | `ProviderStore` |
| Keys | `userData/keys.json`, unchanged | — | as now |
| Usage | `<project>/.oms/usage.jsonl`: `{at, take…}`, `{at, fill…}`, `{at, clone…}` lines | no | `usage.ts` |

Nothing else is written; the raw takes and samples are never deleted by the Studio but by the person's Remove.

**`takes.json`**: `{ lines: { [lineId]: { takes: { hash, ext, at, seconds, text }[], chosen?: hash } } }`. `text` is
the line's words when taken, so a take whose line changed shows Words changed.

**`voice.json`**: `{ fill?: "minimax:oms-…", cleaning: { pauses: true, fillers: true, denoise: false } }`.

**A clip's JSON** gains optional fields the runtime ignores: `take` (the raw take's hash), `cuts` (`{ at, seconds,
kind: "filler" | "pause" | "end" }[]` in the raw take's time, for the waveform's marks and Before / After), `by` (the
clone that spoke a fill). Its key is `clipKey(voice, model, text)` with model `take:<hash>:<cleaning>` (a cleaning
string such as `p1f1n0`), `fill:<clone>`, or the provider's model as now: a take cleaned otherwise, or a fill and a take
of the same words, never share a clip.

**`settings.json`**:

```jsonc
"myVoices": [
  { "voice": "recording:me", "source": "recording", "default": true },
  { "voice": "azure:zh-CN-XiaoxiaoNeural", "source": "ai", "note": "product" },
  { "voice": "minimax:oms-k3v9q2m8", "source": "clone",
    "clone": { "provider": "minimax", "voiceId": "oms-k3v9q2m8", "owner": null,
               "sample": "<sha256>", "consent": { "text": "…", "at": "2026-12-20T10:00:00Z" },
               "expires": "2026-12-27T10:00:00Z" } }
],
"microphone": { "device": "<deviceId>", "floor": -62.5 },
"voices": { "minimax": { "region": "china" } }   // a provider's settings; voiceId no longer kept here
```

On first read, each `voices[kind].voiceId` becomes an `ai` entry, in the plugins' order, the first the default, and is
dropped from `voices`. Changelog: nothing is lost; a Studio of an earlier version no longer sees each provider's chosen
voice. The device id is the browser's, stable per origin; a missing device falls back to the default and says so.

## The IPC surface

New `StudioApi` methods (`shared/api.ts`, channels in `CHANNELS`), each validated in the main process: a line id must be
the open film's, a hash must name a file the Studio wrote, sizes are capped, and every path comes from a dialog the main
process opened.

| Method | Does | Slice |
| --- | --- | --- |
| `microphoneAccess(): Promise<'granted' \| 'denied' \| 'restricted' \| 'not-determined'>` | macOS `askForMediaAccess('microphone')`, else `granted` | 1 |
| `recordTake(line: string \| null, audio: Uint8Array, type: string): Promise<TakeDone>` | a take of a line (or of the film, `null`) written, cleaned, cut, levelled; the film rebuilt | 1 |
| `takes(): Promise<LineTakes[]>` | each line's takes, chosen take, state and cuts | 1 |
| `useTake(line: string, hash: string): Promise<TakeDone>` | the line's clip made from another of its takes | 1 |
| `takeAudio(line: string, hash: string, version: 'raw' \| 'clean'): Promise<string>` | a data URL for Before / After | 1 |
| `setNarration(input: { fill?: string \| null; cleaning?: Cleaning }): Promise<void>` | `.oms/voice.json`; cleaning changed re-cuts every take from its raw file | 1, 5 |
| `measureRoom(audio: Uint8Array): Promise<{ floor: number; warnings: string[] }>` | the noise floor of five seconds of silence, kept in `microphone` | 1 |
| `importTake(kind?: VoiceKind): Promise<RecordedFilm>` | a dialog for one file, then `voiceRecording` and the cleaning | 2 |
| `importClips(): Promise<{ lines: number; seconds: number }>` | a dialog for a folder, then `voiceClips` and the cleaning | 2 |
| `myVoices(): Promise<MyVoice[]>`, `saveMyVoice(entry)`, `removeMyVoice(voice)` | the list, its notes, stars and default | 3 |
| `saveMicrophone(input: { device?: string })` | the device chosen | 3 |
| `recordSample(audio: Uint8Array, type: string)`, `importSample()` | a sample into `my-voice/`, checked: 10 s to 5 min, level, clipping | 4 |
| `sampleAudio(hash)`, `saveSampleCopy(hash)`, `removeSample(hash)` | hear, save a copy through a dialog, delete (refused while a clone names it unless confirmed) | 4 |
| `cloneVoice(input: CloneInput): Promise<MyVoice>` | refused unless `consent.accepted` and its text is the Studio's statement; the plugin's `clone`; the entry added | 4 |
| `forgetClone(voice: string): Promise<void>` | the plugin's `forget`, then the entry removed | 4 |
| `forgetMyVoice(): Promise<{ kept: string[] }>` | every clone forgotten, every sample removed, what stays on disk listed | 4 |
| `fillLines(lines: string[] \| 'all'): Promise<VoicedFilm>` | the chosen clone speaks the lines without a usable take | 5 |
| `onTakeProgress(listener)` | steps of cleaning, transcribing, cutting, filling | 1 |

`sampleVoice`, `voiceChoices` and `voiceFilm` stay. Caps: a line's take 10 MB (about five minutes at 256 kbit/s), a
film's take 120 MB, a sample 20 MB.

## Microphone

- **Permission**: the session the Studio's windows use gets `setPermissionRequestHandler` and
  `setPermissionCheckHandler` that allow `media` only when the asker is a Studio window's own `webContents` (the main
  window or a project editor, by identity), its URL the renderer's (`file:` of `out/renderer/index.html`, or the dev
  server in a dev build), and the request's `mediaTypes` exactly `['audio']`. Every other permission and asker is
  refused, as now. The browser partition and plugin sessions keep their refuse-all handlers.
- **macOS**: `NSMicrophoneUsageDescription` ("OpenMotionStudio records your voice for a film's narration when you
  press Record.") in `electron-builder.yml`'s `extendInfo`; a `build/entitlements.mac.plist` with Electron's defaults and
  `com.apple.security.device.audio-input`, named by `entitlements` and `entitlementsInherit`; `microphoneAccess()`
  before the first capture. Denied says to turn it on in System Settings → Privacy & Security → Microphone.
- **Windows, Linux**: nothing in the build; `NotAllowedError` and `NotFoundError` are said with where to look (Windows'
  microphone privacy settings; the sound server on Linux).
- **Capture** (`renderer/src/recorder.ts`): `getUserMedia({ audio: { deviceId, echoCancellation: false,
  noiseSuppression: false, autoGainControl: false, channelCount: 1, sampleRate: 48000 } })`; `MediaRecorder` with
  `audio/webm;codecs=opus` at 256 kbit/s (transparent for speech, and built in); an `AnalyserNode` for the level meter
  and clipping (a sample at full scale). The preview's audio is muted while a take runs. A device lost mid-take stops
  it and keeps what was captured, saying so.

## The audio pipeline

One function in `recording.ts`, `cleanTake(ffmpeg, raw, text, cleaning, words?, floor?)`, used by a line's take, by an
imported take's lines (after `voiceRecording`'s alignment, in place of its plain cut) and by a sample (trim and
denoise only).

1. **Decode** the raw take to 48 kHz mono WAV in a temporary folder.
2. **Words**: when a transcriber is set up (the person's first that has `transcribe`, or the one they chose), the take
   as 16 kHz FLAC is transcribed (cached by hash in `userData/transcripts/`, a line in `usage.jsonl`), then
   `alignLines([line], heard)` gives the words, how much was heard as written and what was said otherwise. Under
   `HEARD_ENOUGH` the take is kept and cut but marked Read otherwise. With no transcriber, words are timed by character
   share and marked estimated, and fillers are not touched.
3. **Spans to cut**, in the raw take's time:
   - *Ends*: before the first word less 0.12 s, after the last plus 0.2 s; without words, ffmpeg's `silencedetect`
     (noise at the floor plus 10 dB, at least 0.15 s).
   - *Fillers* (`fillers`): a heard word in the language's filler list (zh: 啊 呃 额 嗯 哦 那个; en: um uh er erm hmm;
     each list a constant beside `languageOf`) that the line does not hold; and a gap between two words longer than
     0.25 s in which `silencedetect` finds under 20 % silence (voiced, but no word heard: a filler the transcriber
     dropped). A filler written in the line is the script's and kept.
   - *Pauses* (`pauses`): silence inside the line over 0.8 s shortened to 0.5 s, the cut in its middle.
4. **The filter graph**: optional `afftdn=nr=12:nf=<floor>` (`denoise`, the floor clamped to −80…−20 dB, −50 without a
   measure), then each kept span as `atrim` with 15 ms `afade` in and out, joined by `concat`, then `normalised`'s
   `loudnorm=I=-16:TP=-1.5:LRA=11`, MP3 48 kHz 128 kbit/s, written as `<key>.partial.mp3` and renamed.
5. **The clip's words** shifted by the time cut before each, clamped to the clip; `cuts` kept for the view.
6. **The film rebuilt** so the line is timed by its new length, as `voiceFilm` does.

Before the default of `fillers` is fixed, `scripts/` gains a measurement over recorded takes in Chinese and English
(with fillers marked by hand) of what MiniMax, ElevenLabs and OpenAI transcribe and what the voiced-gap rule finds; it is
run by hand with keys, never in CI.

## Cloning

`plugins/sdk/plugin.ts` adds the capability `clone` (the manifest check requires `voices` and `speak` beside it) and:

```ts
clone(settings, input: { name: string; samples: Uint8Array[]; type: string; language: string; denoise: boolean }, io)
  : Promise<{ voiceId: string; expires?: string }>
forget(settings, voiceId: string, io): Promise<void>
```

`voice.ts` gains `cloneVoice` and `forgetClone`, checking the answer (a voice id of at most 200 printable characters; an
ISO expiry) as it checks speech; deadlines 5 min and 60 s. The voice id a plugin uses where the provider asks for one is
made by the Studio: `oms` followed by 8 random lower-case letters and digits.

- **MiniMax** (`plugins/voice/minimax`): upload the sample as a file with purpose `voice_clone`, then the voice-clone
  call with the file's id and the voice id, noise reduction as asked and volume normalisation on; `forget` deletes a
  cloned voice. A clone not used in synthesis within its grace period is dropped by MiniMax; the plugin answers its
  expiry, and the Studio's Hear it (one `speak`) keeps it, which is also when the clone is charged. Its `voices` lists
  cloned voices beside the system ones.
- **ElevenLabs** (`plugins/voice/elevenlabs`): add a voice (Instant Voice Cloning) with the sample as a file and
  background-noise removal as asked; `forget` deletes the voice. A plan that cannot clone answers an error the guide
  explains.
- Both are within their manifests' hosts. Each request's endpoint, fields, limits (MiniMax: 10 s to 5 min, 20 MB, mp3,
  m4a or wav, at the time of writing) and prices are checked against the makers' documentation when the slice is built,
  and each plugin is tested against recorded answers with no key sent, as the voices are now. The sample is converted
  by the main process to what the provider takes (WAV 48 kHz mono) before it is handed over.

**Consent**: `CloneInput` is `{ provider, sample, name, owner: string | null, language, denoise, consent: { accepted:
true; text: string } }`. The main process refuses a call whose text is not the statement the Studio shows for that
owner, in the person's language (`shared/translations.ts`), and writes the text and the time with the entry. The
passage read for a sample opens with the same statement.

## Filling

- `fillLines` and the agent's `voice_lines` on a recording film speak, through the clone in `voice.json`'s `fill` (else
  My voice's default clone), each line with words and no usable take (none, or one whose `text` is not the line's), by
  `narration.ts`'s own path, with the clip's `voice` the film's (`recording:<name>`) and `by` the clone.
- A take recorded for a line replaces its fill in `lines.json`; the fill's clip is removed by the existing cleanup of
  clips no line uses.
- With no clone chosen, `voice_lines` on a recording film says to record the lines in the Voice view or choose a clone.

## The agent and `oms`

- `list_voices`: My voice first, each `(yours: recording | clone | starred, "<note>")`, then each provider's voices.
- `voice_lines`: as above for a recording film; unchanged otherwise.
- `check`: for a recording film, lines to record, lines whose words changed since their take, lines read otherwise,
  and fills, each named.
- The film skill (`plugins/skill/film/SKILL.md`): a film the person narrates is `voice="recording:me"`; rewording a
  recorded line means recording it again or a fill, so ask first.
- No agent tool records, clones or fills on its own.
- `oms`: `oms voice` takes a clone like any voice (the provider's key in its environment); `--recording` and `--clips`
  run the same cleaning with flags `--no-pauses`, `--no-fillers`, `--denoise`; `oms check` reports as `check` does;
  `oms render` writes the label. `oms` neither records nor clones.

## The export's label

When any clip a line uses has a `voice` that is not a recording, or has `by`, the final mux of `film/capture.ts` (and
`oms render`'s) adds `-movflags +use_metadata_tags` and:

- `-metadata comment="Contains AI-synthesized speech (<provider names>), made with OpenMotionStudio"`;
- `-metadata AIGC=<JSON>` with the fields China's GB 45438-2025 names for an implicit label (label, producer, produce
  id), its exact shape confirmed before it is built.

Show an AI voice label in the export dialog overlays a small mark (a PNG the Studio draws, in a corner) on every
segment's encode, or adds a two-second closing card; off by default. The Remotion export is not labelled in this plan:
its dialog says so. An ADR records the label before it lands.

## Security and privacy

- The microphone is reachable from the Studio's own windows only, audio only, and only while a take or a room check
  runs; the browser, plugin pages and a film's frame keep refusing every permission.
- Audio crosses IPC as bytes; paths never come from the renderer. Hashes and line ids are checked against what the main
  process holds.
- Keys stay sealed and are opened for each call; no key or audio is logged. Errors from a provider are passed with the
  key removed, as now.
- A sample leaves the computer only in `cloneVoice`, to the provider the person chose; a take only in a transcription,
  to the transcriber they set up. Both are said before they happen.
- Statistics: `take_recorded` `{ lines }`, `voice_cloned` `{ provider }`, `lines_filled` `{ lines }` join the fixed
  list, with numbers and a plugin id only.

## Errors

Never swallowed, each said where the person is: microphone denied or missing (with where to turn it on), a device lost
mid-take (what was kept), a transcriber's failure (the take kept with estimated words, and why), ffmpeg's last line, a
sample too short, long, quiet or clipped (before anything is sent), a provider's refusal of a clone (its message, the key
removed), a clone expired or deleted at its provider (the entry marked, fills kept, filling more refused with why).

## Tests

Pinned, per the stage's rule, where a mistake would be silent and expensive:

- **Permission handler**: audio from a Studio window allowed; video, audio and video, another URL, the browser
  partition, a plugin page, a film's frame refused.
- **IPC**: `recordTake` refusing a line not the film's, a size over its cap, an unknown type; `useTake` and
  `takeAudio` refusing a hash the project does not hold; `cloneVoice` refusing without consent or with another text.
- **Disk**: `takes.json`, `voice.json` and a clip's new fields written and read; a raw take never rewritten; clip keys
  differing by cleaning and between a take and a fill; `settings.json` read with providers' `voiceId` and written with
  `myVoices`, and an older file read as it is.
- **Cleaning**: the spans for a set of words (fillers heard, a filler written, a voiced gap, long pauses, ends); the
  filter graph for those spans; words shifted by the cuts.
- **Plugins**: MiniMax's and ElevenLabs' `clone` and `forget` against recorded answers, no key in what they send; the
  manifest check of `clone`.
- **Agent**: `list_voices`' order and marks; which lines `voice_lines` fills, and that it leaves takes; `check`'s notes.
- **Renderer** (jsdom): the prompter's keys; the head's filters; a row's states.
- **Export**: the mux's arguments with and without AI speech.
- `i18n.test.ts` for every new label; `pnpm test:ui` drives Voice with a fake microphone
  (`--use-fake-device-for-media-stream --use-file-for-fake-audio-capture`) through a take and its cleaning.

Each slice ends driven in the app with the run-desktop skill and an export listened to; slices 1 and 4 also on a signed
macOS build, where a missing entitlement only shows.

## Slices

| Slice | Main | Renderer | Plugins, build | Docs |
| --- | --- | --- | --- | --- |
| 1 Record | `index.ts` (permission, `microphoneAccess`), `recording.ts` (`recordTake`, `cleanTake`, takes), `narration.ts` (keys), `usage.ts`, `statistics.ts`, `shared/api.ts` | `recorder.ts`, `voice-view.tsx` (head, rows, prompter, side, picker as a drawer) | `electron-builder.yml`, `build/entitlements.mac.plist` | ADR (the microphone), `architecture.md`, `design.md`, CHANGELOG |
| 2 Import | `recording.ts` (`voiceRecording` through `cleanTake`), `index.ts` | `voice-view.tsx` | `apps/cli` flags | `sound-and-captions.md`, CHANGELOG |
| 3 My voice | `providers.ts` (`myVoices`, `microphone`, the move from `voiceId`), `agent/tools.ts` (`list_voices`) | `settings.tsx` (My voice), `voice-view.tsx` (stars) | — | `design.md`, CHANGELOG (Breaking: none; Upgrade: as above) |
| 4 Clone | `voice.ts` (`cloneVoice`, `forgetClone`), `providers.ts` (clones, `my-voice/`), `statistics.ts` | `settings.tsx` (clone flow, samples) | `sdk/plugin.ts`, `manifest.ts`, `minimax`, `elevenlabs` | ADR (cloning), [plugins](plugins.md), CHANGELOG |
| 5 Fill | `narration.ts` (fill), `agent/tools.ts` (`voice_lines`, `check`) | `voice-view.tsx` | `plugins/skill/film/SKILL.md` | `sound-and-captions.md`, CHANGELOG |
| Label | `film/capture.ts`, `apps/cli` | `export-dialog.tsx` | — | ADR (the label), CHANGELOG |

ADRs, each written in the slice that makes the decision: **the main window may use the microphone, audio only**;
**a voice is cloned only by the person, at their own provider, after a consent statement said in the sample, and its
sample is kept in the app's data until they delete it** (amending ADR 0012; no voice model runs in the Studio);
**an export with AI speech is labelled in its metadata**. When the slices land, this document and the product one are
rewritten to describe what was built, or folded into `architecture.md`, `design.md` and `sound-and-captions.md`.

## Risks

- Transcribers dropping fillers: measured first; the voiced-gap rule is the fallback; the default waits for the result.
- A cut audible in a take: 15 ms fades, a cut never inside a word's time, and Before / After on every line.
- A fill heard as different from the takes around it: both levelled alike; the view says so; recording again replaces it.
- A provider changing its cloning API or terms: each is one plugin, versioned and updated through the catalogue.
- The label's wording changing with the rules: metadata written in one function, its fields in one constant.

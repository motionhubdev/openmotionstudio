# Your own voice (technical)

> **Status:** Plan, built but the visible label · **Updated:** 2026-12-14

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
- **`settings.json` gains `myVoices`** and loses each provider's `voiceId`, and its preferences gain `microphone`;
  samples live in `userData/my-voice/`.
- **An export with AI speech** gets metadata written at its final mux.

## Where it starts

- `narration.ts`: `voiceFilm` speaks each line through a plugin into `voice/<key>.mp3` and `voice/<key>.json`
  (`Clip`: text, said?, voice, seconds, words) and writes `voice/lines.json` (`Narration`: voice, lines id → key);
  `normalised` levels to −16 LUFS, −1.5 dBTP, MP3 48 kHz 128 kbit/s; `clipKey(voice, model, text)`.
- `recording.ts`: `voiceRecording` (one take, transcribed in 300 s chunks, cached by hash, `alignLines` character by
  character, `HEARD_ENOUGH` 0.75, cut a little wide of the words) and `voiceClips` (a file a line, words timed by
  character share). Reached only from `apps/cli/worker.ts` (`oms voice --recording | --clips`). *(Before M1; since #5
  both keep each line as a take and clean it, as below.)*
- `voice.ts`: `speak`, `speakParts`, `voicesOf`, `transcribe` through the plugin host; plugins in
  `plugins/voice/*/` with capabilities `speak`, `voices`, `transcribe`, `pause` ([plugins](plugins.md)).
- `providers.ts` (`ProviderStore`): `settings.voices[kind]` holds a provider's settings and one `voiceId`; keys in
  `keys.json` as `voice:<kind>`.
- `preview/core.tsx` reads `project/voice/lines.json` and each clip, and uses one whose text matches the line and whose
  `voice` is the film's (a recording is matched by its caption alone).
- Permissions: `browser.ts` and `plugins/host.ts` refuse all in their sessions; the windows' sessions set no handler,
  so Electron granted every request, a film's frame's included, until slice 1 gave them `permissions.ts`. macOS is
  hardened with no audio-input entitlement and no `NSMicrophoneUsageDescription`.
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
| A clone's sample, and the list of them | `userData/my-voice/<sha256>.<ext>`, `samples.json` | — | `recordSample`, `importSample` (`my-voice.ts`) |
| My voice | `userData/settings.json` (`myVoices`) | — | `ProviderStore` |
| The microphone: its device, its room's floor | `userData/settings.json` (`preferences.microphone`) | — | `savePreferences` |
| Keys | `userData/keys.json`, unchanged | — | as now |
| Usage | `<project>/.oms/usage.jsonl`: `{at, transcriber, seconds}` and `{at, fill…}` lines | no | `usage.ts` |

Nothing else is written; the raw takes and samples are never deleted by the Studio but by the person's Remove.

**`takes.json`**: `{ lines: { [lineId]: { takes: { hash, ext, at, seconds, text, restored?: number[] }[], chosen?: hash
} } }`. `text` is the line's words when taken, so a take whose line changed shows Words changed; `restored` holds the
start times of cuts the person put back, which `cleanTake` then leaves (and which join the clip key's cleaning string).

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
"preferences": { "microphone": { "device": "<deviceId>", "floor": -62.5 } },   // with the app's other preferences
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
| `recordTake(line: string, audio: Uint8Array, type: string): Promise<TakeDone>` | a take of a line written, cleaned, cut, levelled; the film rebuilt | 1 |
| `recordFilmTake(audio: Uint8Array, type: string, marks: LineMark[]): Promise<FilmTakeDone>` | a whole take of the film kept, then each line's stretch (where Space marked it in the prompter) decoded as that line's take and made its clip as `recordTake` does; a line that cannot be is listed with why | 1 |
| `takes(): Promise<LineTakes[]>` | each line's takes, chosen take, state and cuts | 1 |
| `useTake(line: string, hash: string): Promise<TakeDone>` | the line's clip made from another of its takes | 1 |
| `takeAudio(line: string, hash: string, version: 'raw' \| 'clean'): Promise<string>` | a data URL for Before / After | 1 |
| `restoreCut(line: string, hash: string, at: number, restored: boolean): Promise<TakeDone>` | a cut put back or taken out again, the clip made again | 1 |
| `discardTake(line: string, hash: string): Promise<void>` | the take dropped from `takes.json` (its raw file stays) | 1 |
| `showTake(line: string, hash: string): Promise<void>` | the raw take shown in the file manager | 1 |
| `cleaning(): Promise<Cleaning>`, `setCleaning(cleaning: Partial<Cleaning>): Promise<Cleaning>` | `.oms/voice.json`'s `cleaning`; a change re-cuts every line's chosen take from its raw file (the fill is set beside it in slice 5) | 1 |
| `measureRoom(audio: Uint8Array, type: string): Promise<RoomMeasure>` | the noise floor (mean level, dBFS) of five seconds of silence and what to do about it; the window keeps it in `preferences.microphone` | 1 |
| `importTake(): Promise<RecordedFilm \| null>` | a dialog for one file, then `voiceRecording` through the person's first voice provider that transcribes (refused with none), each line's stretch a take and cleaned; null when cancelled | 2 |
| `importClips(): Promise<ClipsDone \| null>` | a dialog for a folder, then `voiceClips`: each line's clip a take and cleaned, the lines with none listed as `missing`; null when cancelled | 2 |
| `myVoices(): Promise<MyVoice[]>`, `saveMyVoice(entry)`, `removeMyVoice(voice)` | the list, its notes, stars and default | 3 |
| `recordSample(audio: Uint8Array, type: string)`, `importSample()` | a sample into `my-voice/`, checked: 10 s to 5 min, level, clipping | 4 |
| `sampleAudio(hash)`, `saveSampleCopy(hash)`, `removeSample(hash)` | hear, save a copy through a dialog, delete (refused while a clone names it unless confirmed) | 4 |
| `cloneVoice(input: CloneInput): Promise<MyVoice[]>` | refused unless `consent.accepted` and its text is the Studio's statement; the plugin's `clone`; the entry added | 4 |
| `forgetClone(voice: string): Promise<MyVoice[]>` | the plugin's `forget`, then the entry removed | 4 |
| `voiceSamples(): Promise<VoiceSample[]>` | the samples kept, newest first | 4 |
| `forgetMyVoice(): Promise<{ failed: { voice, reason }[] }>` | every clone forgotten, every sample removed; a clone that could not be forgotten stays listed with why | 4 |
| `fillLines(lines: string[] \| 'all'): Promise<VoicedFilm>` | the chosen clone speaks the lines without a usable take | 5 |
| `onTakeProgress(listener)` | steps of cleaning, transcribing, cutting, filling | 5 |

`sampleVoice`, `voiceChoices` and `voiceFilm` stay. Caps: a line's take 10 MB (about five minutes at 256 kbit/s), a
film's take 120 MB, a sample 20 MB.

## Microphone

- **Permission** (built, `main/permissions.ts`): each window's session (Home's and every project editor's, each its own
  partition) gets request, check and device handlers through `mayUse`. Only the window's main frame at the interface's
  URL (`file:`, or the dev server in a dev build) is given anything: `media` when it asks for audio alone, and the
  clipboard write and full screen it already used. A frame inside it (a film's preview on `oms-preview:`), any other
  page, the camera, the screen and every other permission are refused. Before this, those sessions had no handler and
  Electron granted every request. The browser partition and plugin sessions keep their refuse-all handlers; a stage is
  headless Chrome, which grants nothing unasked.
- **macOS** (built): `NSMicrophoneUsageDescription` in `electron-builder.yml`'s `extendInfo`, and
  `build/entitlements.mac.plist` (electron-builder's defaults and `com.apple.security.device.audio-input`), which
  electron-builder signs the app with; its helpers keep the defaults. Chromium asks macOS on the first capture; no
  `microphoneAccess` IPC is needed. A refusal is `NotAllowedError`, said with where to allow it (`microphoneTrouble`).
- **Windows, Linux**: nothing in the build; `NotAllowedError` and `NotFoundError` are said with where to look (Windows'
  microphone privacy settings; the sound server on Linux).
- **Capture** (built, `renderer/src/recorder.ts`): `getUserMedia({ audio: { deviceId: { exact }, echoCancellation: false,
  noiseSuppression: false, autoGainControl: false, channelCount: 1 } })`, a device that is gone falling back to the
  default with a notice; `MediaRecorder` with
  `audio/webm;codecs=opus` at 256 kbit/s (transparent for speech, and built in); an `AnalyserNode` for the level meter
  and clipping (a sample at full scale). The preview's audio is muted while a take runs. A device lost mid-take stops
  it and keeps what was captured, saying so.

## The audio pipeline

One function in `recording.ts`, `cleanTake`, used by a line's take, by a whole take's and an imported recording's lines
(each line's stretch made its own take first; an imported recording's by `voiceRecording`'s alignment, reaching 0.6 s
past its words short of its neighbours', its words the transcript's in that stretch, so nothing is transcribed twice),
by an imported clip and by a sample (trim and denoise only).

1. **Decode** the raw take to 48 kHz mono WAV in a temporary folder.
2. **Words**: when a transcriber is set up (the person's first that has `transcribe`, or the one they chose), the take
   as 16 kHz FLAC is transcribed (cached by hash in `userData/transcripts/`, a line in `usage.jsonl`), then
   `alignLines([line], heard)` gives the words, how much was heard as written and what was said otherwise. Under
   `HEARD_ENOUGH` the take is kept and cut but marked Read otherwise. With no transcriber, words are timed by character
   share and marked estimated, and fillers are not touched.
3. **Spans to cut**, in the raw take's time:
   - *Ends*: before the first word less 0.12 s, after the last plus 0.2 s; without words, ffmpeg's `silencedetect`
     (noise at the floor plus 10 dB, at least 0.15 s).
   - *Fillers* (`fillers`): a heard word that is only filler sounds (`FILLER_SOUNDS` in `recording.ts`: zh one to
     three of 啊 呃 额 嗯 唔 哦 噢 诶 欸 哎 呣; en um, uh, er, erm, ah, hmm, mm, mhm and their stretched spellings)
     beyond as many as the line itself writes (`heardFillers`); and each stretch of voice between two heard words
     longer than 0.25 s once the silences `silencedetect` hears in the gap (−40 dB, 0.15 s) are taken out, cut 30 ms
     inside the words and silences around it (`voicedGaps`: a filler the transcriber dropped, its pause kept). 那个,
     "like" and "you know" are words as well as fillers and are never cut.
   - *Pauses* (`pauses`): silence inside the line over 0.8 s shortened to 0.5 s, the cut in its middle.
4. **The filter graph**: optional `afftdn=nr=12:nf=<floor>` (`denoise`, the floor clamped to −80…−20 dB, −50 without a
   measure), then each kept span as `atrim` with 15 ms `afade` in and out, joined by `concat`, then `normalised`'s
   `loudnorm=I=-16:TP=-1.5:LRA=11`, MP3 48 kHz 128 kbit/s, written as `<key>.partial.mp3` and renamed.
5. **The clip's words** shifted by the time cut before each, clamped to the clip; `cuts` kept for the view.
6. **The film rebuilt** so the line is timed by its new length, as `voiceFilm` does.

The default of `fillers` waits for a measurement, `apps/desktop/scripts/measure-fillers.mjs`, run by hand with keys and
never in CI. It reads a folder of takes, each `<name>.wav` (or `.m4a`, `.mp3`, `.flac`, `.webm`) with what was read in
`<name>.txt` and the fillers marked by hand in `<name>.labels.txt` (Audacity's label export: start, end, text, tab
separated), transcribes each take with the voice plugins (`--by minimax,elevenlabs,openai`, keys from the variables
their `oms.json` names; `openai-prompted` tries Whisper with a prompt full of fillers), and scores the filler words, the
voiced gaps and both against the marks: a mark is found when a cut covers half of it, a cut is wrong when under half of
it is a mark. Transcripts are cached beside the takes in `.transcripts/`; the result is `fillers-results.md` there.
`--passages` prints the twelve passages to record (read and explained, Chinese and English) and how to mark them. It
runs the very rules `cleanTake` will use, so a change to them is measured again before it ships.

## Cloning

`plugins/sdk/plugin.ts` adds the capability `clone` (the manifest check requires `voices` and `speak` beside it) and:

```ts
clone(settings, input: { sample: Uint8Array; name: string; voiceId: string; language: string; denoise: boolean }, io)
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
  by the main process to MP3 (192 kbit/s, mono) before it is handed over.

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
- `-metadata AIGC=<JSON>`: the implicit label of China's GB 45438-2025 (in force since 1 September 2025), one field
  whose name holds "AIGC" and whose value is `{"Label":"1","ContentProducer":"OpenMotionStudio","ProduceID":"<the
  export's id>","ReservedCode1":"","ContentPropagator":"","PropagateID":"","ReservedCode2":""}` (Label 1: generated by
  AI; the propagator's fields are left for a platform that republishes the file). The standard allows one implicit
  label a file, so the Studio writes it once, at the final mux, and replaces any the film's media carried.

The proposal waits on three questions for someone who knows the law (M0 0b): whether a desktop tool the person runs
with their own provider key is the "service provider" GB 45438 and the EU AI Act's Article 50(2) mean, or the
provider whose API made the speech is; whether a person's clone of their own voice narrating their own film is a
"deep fake" under Article 50(4), which then asks the person (not the Studio) for a visible disclosure at first exposure;
and the value of `ContentProducer` (the Studio's name, or the voice provider's code). Until they are answered the
metadata is written as proposed, since it costs a viewer nothing, and the visible label stays the person's choice. The
EU's Code of Practice on marking AI-generated content asks for a machine-readable mark beside a visible one; C2PA
manifests and audio watermarks are out of this plan.

Built as [ADR 0054](../adr/0054-an-export-with-synthesized-speech-is-labelled-in-its-metadata.md): the metadata above,
written by `aiSpeechIn` and `aiLabel` in `film/capture.ts` with `-map_metadata -1` so it is the file's only label. Show
an AI voice label (a corner mark or a closing card) is not built: the bundled ffmpeg draws no text, so it needs an
image overlaid on every segment's encode, and it waits on 0b. The Remotion export's README says its render carries no
label.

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

## Delivery

Twelve pull requests in three milestones, after two preparations (M0), on two tracks that can run side by side: **audio** (main process, plugins,
`oms`) and **interface** (renderer). Each pull request passes the gate, changes the documents it makes wrong and writes
its changelog entry, and is driven in the app (run-desktop) before review. Estimates are one developer's working days,
to be corrected after the first pull request.

### M0: before the code (in parallel with M1)

| # | Pull request | Track | Days | Done when |
| --- | --- | --- | --- | --- |
| 0a | `scripts/measure-fillers.mjs` and a dozen takes in Chinese and English with their fillers marked by hand | audio | 2 | MiniMax, ElevenLabs and OpenAI are measured on fillers heard and missed, and the voiced-gap rule's hits and false cuts; the default of Remove fillers is decided |
| 0b | The label's wording and fields, confirmed by someone who knows the law | product | — | GB 45438-2025's implicit fields and the EU's wording settled; blocks #11 only |

### M1: record your own narration (slices 1 and 2)

Started as one thin slice through #1 and #2 rather than #1 alone, so that a take reached the preview before either was
filled out; both are now built: the permission handlers, macOS's entitlement and description, `recorder.ts` (devices,
level, clipping, a lost device, the 290 s stop), `measureRoom`, the microphone card in the Voice view, and in
`recording.ts` `cleanTake` (ends, pauses, fillers when a transcriber is set up, denoise; `planCuts` is the pure part),
`recordTake`, `useTake`, `restoreCut`, `discardTake`, `takeAudio`, `lineTakes`, `setCleaning`. The default of Remove
fillers is on until 0a's measure says otherwise. Not built yet: a line in `usage.jsonl` for a take's transcription.
#3 is built in `voice-takes.tsx` and `voice-view.tsx` except what waits on other milestones: the picker as a drawer with
My voice's stars (M2) and Fill (M3); the keys are J, K, Enter, R and Esc (Space stays the film's play).
#4 is built in `prompter.tsx`: Record N lines opens it on the lines left; a line at a time (Space keeps and goes on while
the take saves, R, P, Backspace, Esc) or a whole take, which is cut by the marks Space makes as each line is read
rather than by aligning a transcript, so it needs no transcriber. The main process takes the takes in turn: one saving
while the next is read waits rather than being refused.
#5 is built: Made elsewhere in the side imports a recording (`importTake`, with no choice of transcriber: the first
keyed one, as a take's) or a folder of clips (`importClips`). Both go through the takes, so an imported line can be
opened, its cuts put back and another take chosen. A line not heard at all in a recording is listed and left as it
was, instead of the whole import being refused as before; a line read otherwise is cut and marked Read otherwise. A
clip is not transcribed by `oms` (its fillers stay), but is in the Studio when a transcriber is set up, as a recorded
take is. `oms voice --recording | --clips` take the project's `.oms/voice.json`, `--no-pauses`, `--no-fillers` and
`--denoise` over it.

| # | Pull request | Track | Days | Depends on | Done when |
| --- | --- | --- | --- | --- | --- |
| 1 | **Microphone**: the permission handlers, `NSMicrophoneUsageDescription`, `build/entitlements.mac.plist`, `recorder.ts` (capture, level, clipping, device loss), `measureRoom` | both | 3 | — | a take is captured on macOS (signed build), Windows and Linux; every other asker refused, pinned by tests; ADR on the microphone |
| 2 | **Takes and cleaning**: `recordTake`, `takes`, `useTake`, `takeAudio`, `restoreCut`, `discardTake`, `showTake`, `setNarration`; `.oms/takes/`, `takes.json`, `voice.json`, the clip's new fields and keys; `cleanTake` (ends, pauses, fillers, denoise, levelling, words shifted); the film rebuilt | audio | 5 | 0a for the default only | a take of each line becomes a clip the preview plays and the export mixes; the raw file is never changed; disk, IPC and cleaning tests |
| 3 | **The Voice view made over**: head counts and filters, a line's states and actions, a line opened (takes, Original / Cleaned, cuts restored), the side's five cards, the picker as a drawer, the keys; Use my own voice for a film with none | interface | 5 | 2's API (mocked until it lands) | every state on the design canvas is reached in the app; jsdom tests of filters, states and keys; `design.md` rewritten for the view |
| 4 | **The prompter**: a line at a time and a whole take, count-in, Space, R, P, Backspace, Esc, the level, device loss; a whole take through `voiceRecording` and `cleanTake` | both | 3 | 1, 2, 3 | a 12-line film is recorded in one sitting and exported; `pnpm test:ui` drives a take with Chromium's fake microphone |
| 5 | **Import**: Import a take and Import clips in the side, their findings; `oms voice --recording | --clips` through `cleanTake` with `--no-pauses`, `--no-fillers`, `--denoise` | both | 2 | 2 | a phone's take is imported and its lines read otherwise listed; `sound-and-captions.md` corrected |

**M1 ships** as one release: a person records their narration in the Studio. About 21 days for one developer, about
12 on two tracks.

### M2: My voice and cloning (slices 3 and 4)

#6 and #7 are built: `myVoices` in `settings.json` (`MyVoice`, the move from `voiceId` in `movedVoiceIds`, applied on
every read and kept by the next write), `myVoices`, `saveMyVoice`, `removeMyVoice` (a clone is forgotten, not removed),
`keepRecording` (a recording joins from its first take, the default when none is); `list_voices` lists My voice first
with its notes; My voice and the Microphone card in Settings' Voice Services (`my-voice.tsx`); stars in a provider's
page and in the Voice view's picker, which lists My voice first; a film with no voice is offered My voice's default
(Use my own voice first when it is the recording). `saveMicrophone` was not needed: the preferences keep the
microphone (M1). A take a provider transcribes is a line of `usage.jsonl` (`{at, transcriber, seconds}`), shown with
the project's totals.

| # | Pull request | Track | Days | Depends on | Done when |
| --- | --- | --- | --- | --- | --- |
| 6 | **My voice on disk**: `myVoices` and `microphone` in `settings.json`, each provider's `voiceId` moved into it on first read; `myVoices`, `saveMyVoice`, `removeMyVoice`, `saveMicrophone`; `list_voices` lists them first | audio | 2 | — | an older `settings.json` read and rewritten with nothing lost; changelog's Upgrade says what an older Studio no longer sees |
| 7 | **My voice in Settings**: the list (tags, notes, default, Hear, Remove), the microphone card with Measure the room, the providers below; stars in the picker | interface | 3 | 6, 3 | the Settings screen on the design canvas, in both languages, light and dark |
| 8 | **Clone in the plugins**: `clone` and `forget` in `plugins/sdk/plugin.ts` and the manifest check; MiniMax and ElevenLabs, each against answers recorded once with a real key, no key in what they send; `cloneVoice`, `forgetClone` in `voice.ts`; the plugins' versions raised in the catalogue | audio | 4 | — | each provider's endpoints, limits and prices checked against its documentation, written in the plugin's guide |
| 9 | **The clone flow**: the five steps, the consent statement checked in the main process, the sample recorded or chosen and checked, `my-voice/`, Samples (hear, save a copy, delete), Delete everything about my voice, the expiry warning, `voice_cloned` | both | 4 | 7, 8 | a clone made at each provider from the Studio and heard; refused without consent; ADR on cloning |

#8 and #9 are built. The capability is `clone(setup, { sample, name, voiceId, language, denoise })` (one MP3 sample)
and `forget`; a manifest that clones says what a clone costs in `cloning`. MiniMax's calls carry the group id as its
speech does, and treat a delete answered 2013 as gone already. The sample is converted to MP3 at 192 kbit/s mono, not
WAV: five minutes of WAV is over MiniMax's 20 MB. Samples are `my-voice.ts` (`recordSample`, `importSample`,
`sampleAudio`, `removeSample`, `sampleForClone`, `checkCloneInput`), with `samples.json` beside them; a sample is
checked in a temporary folder (10 s to 5 min, a peak above −20 dBFS, at most 100 samples at full scale) and nothing
of a refused one is kept. The consent statements are `CONSENT_MINE`, `CONSENT_OTHER` and `CONSENT_SAID_BY_OTHER` in
`shared/api.ts`, translated as any message; `checkCloneInput` accepts either language. `providers.ts` keeps a clone
(`keepClone`, the default when none is), drops it once forgotten (`dropClone`), and clears its expiry when it speaks in
Hear or in Voice the film (`spoke`); a clone past its expiry or marked gone may be removed without Forget.
`forgetMyVoice` answers the clones it could not forget, each with why, rather than what stays: the dialog says what
stays before it runs. A clone writes no line in a project's `usage.jsonl`, since none is open in Settings.
`voice_cloned` is counted with the plugin id alone.

**M2 ships**: a person keeps their voices and clones their own. About 13 days, about 7 on two tracks.

### M3: the clone fills, and the label (slice 5 and the label)

#10 is built. `fillLines` (`recording.ts`) speaks, by `narration.ts`'s `speakClip` (Voice the film's own loop, taken
out of it), each line of a recording film with words and no chosen take of those words, the clip keyed `fill:<clone>`
with `by` the clone, and keeps the clone as `.oms/voice.json`'s `fill`. In the workspace, Voice the film, the agent's
`voice_lines` and the new `fillLines(lines, clone?)` (the Voice view's Fill card, on the lines to record and those
filled) take that path on a recording film: the clone given, else the film's fill, else My voice's default clone or
its only one, else an error saying to record or clone. `VoicedFilm.recorded` counts the lines that kept their take;
`LineTakes.filled` marks a line whose clip is a fill, shown with the Filled tag. A take recorded later replaces the
fill through `useClip`, and `keepNarration` removes the fill's clip. A fill is a usage line under the clone's voice.
`check` says on a recording film which lines are not yet recorded or were reworded. `take_recorded` and `lines_filled`
(a count of lines) join the anonymous events.

| # | Pull request | Track | Days | Depends on | Done when |
| --- | --- | --- | --- | --- | --- |
| 10 | **Fill**: `fillLines`, the clip's `by`, a take replacing a fill; `voice_lines` and `check` on a recording film; the film skill asks before rewording a recorded line; Filled and Fill in the view; `lines_filled` | both | 3 | 9 | scenario 2 end to end: the agent rewords two lines, the clone fills them, a later take replaces one |
| 11 | **The label**: metadata at the final mux of `film/capture.ts` and `oms render`; Show an AI voice label (corner mark, closing card) in the export dialog; the Remotion export's note | both | 3 | 0b | an export with a fill carries the label, one wholly recorded carries none, checked with `ffprobe`; ADR on the label |
| 12 | **Close the plan**: this document and the product one rewritten as what was built, or folded into `architecture.md`, `design.md`, `sound-and-captions.md`; `positioning.md`'s speech line | — | 1 | all | no plan left describing built work |

**M3 ships**: about 7 days, about 4 on two tracks.

### In all

About 41 developer days, or six to seven weeks for two developers on the two tracks, M0 alongside M1. The order holds
where a later milestone uses an earlier one (M2's microphone card reuses M1's recorder; M3's fill needs M2's clones);
#6 and #8 can start during M1 on the audio track once #2 is in review.

### What is checked by hand at each milestone

- A real film recorded, cleaned and exported, listened to end to end with headphones, in Chinese and in English.
- On a signed macOS build: the microphone's first ask (M1), and a clone made (M2).
- Both languages, light and dark, and the smallest window the workspace allows, for every new screen.

## Risks

- Restoring a cut and cleaning per film multiply the clips a line can have: each is a key, and clips no line uses are
  removed as now.
- Transcribers dropping fillers: measured first; the voiced-gap rule is the fallback; the default waits for the result.
- A cut audible in a take: 15 ms fades, a cut never inside a word's time, and Before / After on every line.
- A fill heard as different from the takes around it: both levelled alike; the view says so; recording again replaces it.
- A provider changing its cloning API or terms: each is one plugin, versioned and updated through the catalogue.
- The label's wording changing with the rules: metadata written in one function, its fields in one constant.

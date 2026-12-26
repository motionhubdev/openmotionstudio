# Your own voice (technical)

> **Status:** Current · **Updated:** 2026-12-26

How the Studio records, cleans, imports, clones and fills a narration in the person's own voice, keeps My voice, and
labels AI speech in an export: what reaches the disk and where, the IPC surface, the audio pipeline, the plugins'
calls and the agent's tools. What is built and why is [your own voice](../prd/your-own-voice.md).

## Conclusion

- **No format change in `@motionhub/runtime`.** A recording is a voice (`recording:<name>`); a take and a fill are clips
  in `voice/` with the film's voice, which `preview/core.tsx` plays as it plays any clip. A clone is an ordinary
  `provider:voiceId`.
- **The renderer captures, the main process does everything else.** The Studio's own interface in Home or an editor may use the microphone, audio only
  ([ADR 0057](../adr/0057-a-window-may-hear-the-microphone-and-nothing-else-new.md)); bytes reach the main process
  through `StudioApi` methods, which write, clean, transcribe, cut and level.
- **One cleaning path** (`cleanTake` in `recording.ts`) for a line's take, a whole take's and an imported recording's
  lines, and an imported clip: trim, shorten pauses, cut fillers, reduce noise, level to −16 LUFS; the raw file is never
  changed.
- **Voice plugins have `clone` and `forget`** (MiniMax, ElevenLabs), called only from Settings after the consent
  statement, which the main process checks
  ([ADR 0058](../adr/0058-a-voice-is-cloned-only-by-the-person-after-their-consent.md)).
- **`settings.json` holds `myVoices`** in place of each provider's `voiceId`, and its preferences hold `microphone`;
  samples live in `userData/my-voice/`.
- **An export with AI speech** carries a label in its metadata, written at its final mux
  ([ADR 0059](../adr/0059-an-export-with-synthesized-speech-is-labelled-in-its-metadata.md)). No visible label is drawn.

## Where it lives

- `main/recording.ts`: takes (`recordTake`, `recordFilmTake`, `useTake`, `restoreCut`, `discardTake`, `takeAudio`,
  `lineTakes`), cleaning (`cleanTake`, `planCuts`, `setCleaning`), imports (`voiceRecording`, `voiceClips`, both through
  the takes), `fillLines`, `measureRoom`, and transcription (`transcribed`, `alignLines`).
- `main/narration.ts`: `voiceFilm`, and `speakClip`, the loop that speaks one line into a clip, shared by voicing and
  filling; `keepNarration` writes `voice/lines.json` and removes clips no line uses.
- `main/my-voice.ts`: samples (`recordSample`, `importSample`, `sampleAudio`, `removeSample`, `removeSamples`,
  `sampleForClone`) and the consent check (`checkCloneInput`).
- `main/voice.ts`: `cloneVoice`, `forgetClone`, `cloneId`, beside `speak`, `voicesOf` and `transcribe`.
- `main/providers.ts` (`ProviderStore`): `myVoices`, `saveMyVoice`, `removeMyVoice`, `keepRecording`, `keepClone`,
  `dropClone`, `spoke`; `movedVoiceIds` and `cloneGone`.
- `main/workspace.ts`: the handlers of the `my-voice:*`, `film:*` take and `voice:fill-lines` channels; `fillOpenFilm`
  chooses the clone that fills.
- `main/permissions.ts`: the windows' permission handlers. `main/film/capture.ts`: `aiSpeechIn` and `aiLabel`.
  `main/statistics.ts`: the anonymous events.
- Renderer: `recorder.ts` (capture), `prompter.tsx`, `voice-view.tsx` (the view, the Microphone, Fill and Made elsewhere
  cards), `voice-takes.tsx` (a line's states and takes, the Cleaning and Findings cards), `my-voice.tsx` (My voice and
  Clone a voice in Settings).
- Plugins: `plugins/sdk/plugin.ts` (the `clone` capability), `plugins/voice/minimax`, `plugins/voice/elevenlabs`.

## What reaches the disk

| What | Where | Kept by git | Written by |
| --- | --- | --- | --- |
| A raw take (Opus in WebM from the recorder, a whole take, an imported recording, or an imported clip's copy) | `<project>/.oms/takes/<sha256>.<ext>` | no | `recordTake`, `recordFilmTake`, `importTake`, `importClips` |
| The takes of each line | `<project>/.oms/takes/takes.json` | no | every take method |
| The film's cleaning and the clone that fills | `<project>/.oms/voice.json` | no | `setCleaning`, `fillLines` |
| A take's, a fill's, an AI line's clip | `<project>/voice/<key>.mp3`, `<key>.json` | yes | `cleanTake`, `fillLines`, `voiceFilm` |
| Which clip each line is | `<project>/voice/lines.json` | yes | `keepNarration` |
| A transcript, by the file's hash, provider and language | `userData/transcripts/<hash>-<kind>-<lang>.json` (`oms`: `~/.cache/oms/transcripts/`) | — | `transcribed` |
| A clone's sample, and the list of them | `userData/my-voice/<sha256>.<ext>`, `samples.json` | — | `recordSample`, `importSample` |
| My voice | `userData/settings.json` (`myVoices`) | — | `ProviderStore` |
| The microphone: its device, its room's floor | `userData/settings.json` (`preferences.microphone`) | — | `savePreferences` |
| Keys | `userData/keys.json`, unchanged | — | as for every provider |
| Usage | `<project>/.oms/usage.jsonl`: `{at, transcriber, seconds}` for a take a provider transcribed, `{at, voice, lines, characters, speech}` for a fill | no | `usage.ts` |

Nothing else is written. The Studio never deletes a raw take: dropping a take takes it out of `takes.json` and leaves
its file. A sample is deleted only by the person (Delete on a sample, or Delete everything about my voice). A whole take
and an imported recording are kept whole in `.oms/takes/`; each line's stretch of them is decoded to WAV and kept as
that line's own take.

**`takes.json`**: `{ lines: { [lineId]: { takes: { hash, ext, at, seconds, text, heard?, said?, restored?: number[]
}[], chosen?: hash } } }`. `text` is the line's words when taken, so a take whose line changed shows Words changed;
`heard` and `said` are what the transcriber found; `restored` holds the start times of cuts the person put back, which
`cleanTake` then leaves (and which join the clip key's cleaning string).

**`voice.json`**: `{ fill?: "minimax:oms…", cleaning: { pauses, fillers, denoise } }`; the defaults, where it says
nothing, are pauses and fillers on, denoise off (`DEFAULT_CLEANING`).

**A clip's JSON** has optional fields the runtime ignores: `take` (the raw take's hash), `cuts` (`{ at, seconds, kind:
"filler" | "pause" | "end", heard?, restored? }[]` in the raw take's time, for the waveform's marks), `by` (the clone
that spoke a fill). Its key is `clipKey(voice, model, text)` with model `take:<hash, 16 characters>:<cleaning>` (a
cleaning string such as `p1f1n0`, with `w` when words were heard and `r<ms,…>` for the cuts put back),
`fill:<clone>`, or the provider's model: a take cleaned otherwise, or a fill and a take of the same words, never share a
clip.

**`settings.json`**:

```jsonc
"myVoices": [
  { "voice": "recording:me", "source": "recording", "default": true },
  { "voice": "azure:zh-CN-XiaoxiaoNeural", "source": "ai", "note": "product" },
  { "voice": "minimax:omsk3v9q2m8", "source": "clone",
    "clone": { "provider": "minimax", "voiceId": "omsk3v9q2m8", "owner": null,
               "sample": "<sha256>", "consent": { "text": "…", "at": "2026-12-20T10:00:00Z" },
               "expires": "2026-12-27T10:00:00Z" } }
],
"preferences": { "microphone": { "device": "<deviceId>", "floor": -62.5 } },   // with the app's other preferences
"voices": { "minimax": { "region": "china" } }   // a provider's settings; no voiceId
```

On every read, `movedVoiceIds` turns each `voices[kind].voiceId` into an `ai` entry, in the plugins' order, the first
the default when none is, and drops it from `voices`; the next write keeps it so. A recording joins My voice with its
first take (`keepRecording`), a clone when it is made (`keepClone`); either is the default when none is. The device id
is the browser's, stable per origin; a missing device falls back to the system's default and says so.

## The IPC surface

`StudioApi` methods (`shared/api.ts`, channels in `CHANNELS`), each validated in the main process: a line id must be
the open film's, a hash must name a take or sample the Studio listed, sizes are capped, and every path comes from a
dialog the main process opened. The take methods run one at a time in a queue (one saving while the prompter reads the
next waits rather than being refused), refuse to run beside another task, and rebuild the film after.

| Method | Does |
| --- | --- |
| `recordTake(line: string, audio: Uint8Array, type: string): Promise<TakeDone>` | a take of a line written, cleaned, cut and levelled as the line's clip; the film rebuilt |
| `recordFilmTake(audio: Uint8Array, type: string, marks: LineMark[]): Promise<FilmTakeDone>` | a whole take kept, then each line's stretch (where Space marked it in the prompter) decoded as that line's take and made its clip as `recordTake` does; a line that cannot be is listed with why |
| `importTake(): Promise<RecordedFilm \| null>` | refused with no provider that transcribes; then a dialog for one file, `voiceRecording` through the person's first keyed provider that transcribes, each line's stretch a take; null when cancelled |
| `importClips(): Promise<ClipsDone \| null>` | a dialog for a folder, then `voiceClips`: each line's clip (named by its id) a take, the lines with none listed as `missing`; null when cancelled |
| `takes(): Promise<LineTakes[]>` | each line's takes, chosen take, cuts and, for a fill, `filled` (the clone) |
| `useTake(line: string, hash: string): Promise<TakeDone>` | the line's clip made from another of its takes |
| `takeAudio(line: string, hash: string, version: 'raw' \| 'clean'): Promise<string>` | a data URL to hear a take as recorded, or as its clip (the chosen take only) |
| `restoreCut(line: string, hash: string, at: number, restored: boolean): Promise<TakeDone \| null>` | a cut put back or taken out again, the clip made again; null when the take is not the chosen one |
| `discardTake(line: string, hash: string): Promise<void>` | the take dropped from `takes.json` (its raw file stays); when it was chosen, the line's latest other take becomes its clip, or the line has none |
| `showTake(line: string, hash: string): Promise<void>` | the raw take shown in the file manager |
| `cleaning(): Promise<Cleaning>`, `setCleaning(cleaning: Partial<Cleaning>): Promise<Cleaning>` | `.oms/voice.json`'s `cleaning`; a change cuts every line's chosen take again from its raw file |
| `measureRoom(audio: Uint8Array, type: string): Promise<RoomMeasure>` | the floor (mean level, dBFS) of five seconds of silence and what to do about it; the window keeps it in `preferences.microphone` |
| `myVoices(): Promise<MyVoice[]>` | the list |
| `saveMyVoice(input: MyVoiceInput): Promise<MyVoice[]>` | a recording or an AI voice kept, or an entry's note (at most 80 characters) or default changed |
| `removeMyVoice(voice: string): Promise<MyVoice[]>` | a recording or an AI voice taken out; a clone only once its provider no longer holds it |
| `voiceSamples(): Promise<VoiceSample[]>` | the samples kept, newest first |
| `recordSample(audio: Uint8Array, type: string): Promise<VoiceSample>`, `importSample(): Promise<VoiceSample \| null>` | a sample checked (10 s to 5 min, level, clipping) and kept in `my-voice/` |
| `sampleAudio(hash: string): Promise<string>`, `saveSampleCopy(hash: string): Promise<boolean>`, `removeSample(hash: string, confirmed: boolean): Promise<VoiceSample[]>` | hear; save a copy through a dialog (false when cancelled); delete, refused while a clone was made from it unless confirmed |
| `cloneVoice(input: CloneInput): Promise<MyVoice[]>` | refused unless the consent is accepted and its text is the Studio's statement; the sample as MP3 to the plugin's `clone`; the clone kept |
| `forgetClone(voice: string): Promise<MyVoice[]>` | the plugin's `forget` (skipped for a clone already gone), then the entry removed |
| `forgetMyVoice(): Promise<{ failed: { voice: string; reason: string }[] }>` | every clone forgotten and every sample deleted; the clones that could not be forgotten stay listed, each answered with why |
| `fillLines(lines: string[] \| 'all', clone?: string): Promise<VoicedFilm>` | the clone speaks the lines without a usable take; progress on `onVoiceProgress`, as voicing's |
| `fillClone(): Promise<string \| null>` | the open film's `fill` from `.oms/voice.json`, the clone that last filled it |

`sampleVoice`, `voiceChoices` and `voiceFilm` stay; on a recording film `voiceFilm` fills as `fillLines('all')` does.
The methods that change My voice are settings channels, so every open window hears of the change. Caps: a line's take
10 MB (about five minutes at 256 kbit/s), a film's take and an imported file 120 MB, a sample 20 MB, a room measure
2 MB.

## Microphone

- **Permission** (`main/permissions.ts`, ADR 0057): each window's session (Home's and every project editor's, each its
  own partition) gets request, check and device handlers through `mayUse`. Only the window's main frame at the
  interface's URL (`file:`, or the dev server in a dev build) is given anything: `media` when it asks for audio alone,
  and the clipboard write and full screen it already used. A frame inside it (a film's preview on `oms-preview:`), any
  other page, the camera, the screen, devices and every other permission are refused. The browser partition and plugin
  sessions keep their refuse-all handlers; a stage is headless Chrome, which grants nothing unasked.
- **macOS**: `NSMicrophoneUsageDescription` in `electron-builder.yml`'s `extendInfo`, and
  `build/entitlements.mac.plist` (electron-builder's defaults and `com.apple.security.device.audio-input`), which
  electron-builder signs the app with; its helpers keep the defaults. Chromium asks macOS on the first capture; no IPC
  asks for access. A refusal is `NotAllowedError`, said with where to allow it (`microphoneTrouble`).
- **Windows, Linux**: nothing in the build; `NotAllowedError` and `NotFoundError` are said with where to look.
- **Capture** (`renderer/src/recorder.ts`): `getUserMedia({ audio: { deviceId: { exact }, echoCancellation: false,
  noiseSuppression: false, autoGainControl: false, channelCount: 1 } })`, a device that is gone falling back to the
  default with a notice; `MediaRecorder` with `audio/webm;codecs=opus` at 256 kbit/s; an `AnalyserNode` for the level
  meter and clipping (a sample at full scale). A take stops itself at 290 s (`LONGEST_TAKE`), under the 10 MB cap. The
  preview's audio is muted while a take runs. A device lost mid-take stops it and keeps what was captured, saying so.
- **Room**: the Microphone card (in the Voice view for a recording film, and in Settings' Voice) chooses the
  device and records five seconds of silence for `measureRoom`, which warns of a microphone that gave next to nothing,
  a noisy room (floor above −50 dBFS: turn on Reduce noise) and a loud sound while measuring.

## The audio pipeline

One function in `recording.ts`, `cleanTake`, makes a line's clip from a take: a line's take, each line's stretch of a
whole take or an imported recording (made its own take first), and an imported clip. A whole take is cut by the marks
Space made as each line was read, so it needs no transcriber. An imported recording is cut by `voiceRecording`'s
alignment: a line's stretch reaches 0.6 s past its first and last words, short of the midpoint to its neighbours', and
its words are the transcript's in that stretch, so nothing is transcribed twice.

1. **Words**: when a transcriber is set up (the person's first voice provider with a key that has `transcribe`), the
   take is transcribed as 16 kHz mono FLAC in 300 s chunks (cached by the file's hash in `userData/transcripts/`; a
   transcription not cached is a line in `usage.jsonl`), then `alignLines([line], heard)` gives the words, how much was
   heard as written and what was said otherwise. Under `HEARD_ENOUGH` (0.75) the take is kept and cut but marked Read
   otherwise. With no transcriber, or when the transcriber fails (the take kept and the reason given as a warning),
   words are timed by character share and fillers are not touched.
2. **Silences**: ffmpeg's `silencedetect`, at least 0.15 s below the room's floor plus 10 dB (clamped to −60…−30 dB),
   or −40 dB without a measure.
3. **Spans to cut** (`planCuts`), in the raw take's time:
   - *Ends*: before the first word less 0.12 s, after the last plus 0.2 s; without words, the same margins around the
     take's sound.
   - *Fillers* (`fillers`, only with words): a heard word that is only filler sounds (`FILLER_SOUNDS`: zh one to three
     of 啊 呃 额 嗯 唔 哦 噢 诶 欸 哎 呣; en um, uh, er, erm, ah, hmm, mm, mhm and their stretched spellings) beyond as
     many as the line itself writes (`heardFillers`); and each stretch of voice between two heard words longer than
     0.25 s once the silences in the gap are taken out, cut 30 ms inside the words and silences around it
     (`voicedGaps`: a filler the transcriber dropped, its pause kept). 那个, "like" and "you know" are words as well as
     fillers and are never cut.
   - *Pauses* (`pauses`): silence inside the line over 0.8 s shortened to 0.5 s, the cut in its middle.
   - Less the cuts the person put back (`restored`); a kept stretch under 50 ms is dropped with the cuts around it.
4. **The filter graph** (`cutClip`): mono, optional `afftdn=nr=12:nf=<floor>` (`denoise`, the floor clamped to
   −80…−20 dB, −50 without a measure), then each kept span as `atrim` with 15 ms `afade` in and out, joined by `concat`,
   then `loudnorm=I=-16:TP=-1.5:LRA=11`, MP3 48 kHz 128 kbit/s, written as `<key>.partial.mp3` and renamed. A clip
   already made for that key is reused.
5. **The clip's words** shifted by the time cut before each, clamped to the clip; `cuts` kept with the clip for the
   view.
6. **The film rebuilt** so the line is timed by its new length, as after voicing.

Remove fillers is on by default for now. The default waits for a measurement, `apps/desktop/scripts/measure-fillers.mjs`,
run by hand with keys and never in CI. It reads a folder of takes, each `<name>.wav` (or `.m4a`, `.mp3`, `.flac`,
`.webm`) with what was read in `<name>.txt` and the fillers marked by hand in `<name>.labels.txt` (Audacity's label
export: start, end, text, tab separated), transcribes each take with the voice plugins (`--by minimax,elevenlabs,openai`,
keys from the variables their `oms.json` names; `openai-prompted` tries Whisper with a prompt full of fillers), and
scores the filler words, the voiced gaps and both against the marks: a mark is found when a cut covers half of it, a cut
is wrong when under half of it is a mark. Transcripts are cached beside the takes in `.transcripts/`; the result is
`fillers-results.md` there. `--passages` prints the twelve passages to record (read and explained, Chinese and English)
and how to mark them. It runs the very rules `cleanTake` uses, so a change to them is measured again before it ships.

`oms voice --recording | --clips` run the same path, with the project's `.oms/voice.json` and `--no-pauses`,
`--no-fillers` and `--denoise` over it. `oms` transcribes no clip, so a clip's fillers stay there; the Studio
transcribes one when a transcriber is set up, as it does a recorded take.

## Cloning

`plugins/sdk/plugin.ts` has the capability `clone` (the manifest check requires `speak` and `voices` of every voice
plugin, and `cloning`, what a clone costs and what a plan needs, of exactly those that clone):

```ts
clone(setup, input: { sample: Uint8Array; name: string; voiceId: string; language: string; denoise: boolean }, io)
  : Promise<{ voiceId: string; expires?: string }>
forget(setup, voiceId: string, io): Promise<void>   // a clone the provider no longer holds is no error
```

`voice.ts`'s `cloneVoice` and `forgetClone` check the answer (a voice id of at most 200 printable characters with no
blanks; an ISO expiry) as speech is checked; deadlines 5 min and 60 s. `cloneId` makes the voice id a plugin uses where
the provider takes one: `oms` followed by 8 random lower-case letters and digits. The sample is converted by the main
process to MP3 (192 kbit/s, mono, 44.1 kHz; five minutes of WAV is over MiniMax's 20 MB) before it is handed over.

- **MiniMax** (`plugins/voice/minimax`): uploads the sample as a file with purpose `voice_clone`, then calls
  `voice_clone` with the file's id and the voice id, noise reduction as asked and volume normalisation on; both carry
  the group id as its speech does. It answers an expiry 7 days on: MiniMax drops a clone not used in synthesis by then,
  and charges for it at its first speech. `forget` calls `delete_voice` and takes an answer of 2013 (no such voice) as
  gone already. Its `voices` lists the account's clones beside the system ones.
- **ElevenLabs** (`plugins/voice/elevenlabs`): adds a voice (`voices/add`, Instant Voice Cloning) with the sample as a
  file and background-noise removal as asked; ElevenLabs gives the id. A plan that cannot clone is refused by ElevenLabs
  with its reason; a clone ElevenLabs asks to verify first cannot speak, so it is deleted again and the person is told
  why. `forget` deletes the voice.
- Both stay within their manifests' hosts, and their `cloning` text says the price (MiniMax: US$1.5, ¥9.9 on the China
  site, at its first speech; ElevenLabs: a paid plan, Starter or above).

**Consent**: `CloneInput` is `{ provider, sample, name, owner: string | null, language, denoise, consent: { accepted;
text } }`. `checkCloneInput` refuses a call not accepted, or whose text is not `CONSENT_MINE` (the person's own) or
`CONSENT_OTHER` (someone else's, by name) in English or Chinese, and checks the name (at most 40 characters), the owner
(at most 60) and the sample's hash. The text and the time are kept with the clone. The passage read for a sample opens
with the statement, and someone else's with `CONSENT_SAID_BY_OTHER` in their own voice. `voice_cloned` is counted with
the plugin id alone. A clone writes no line in a project's `usage.jsonl`, since none is open in Settings.

**After it is made**: `keepClone` adds the entry, the default when none is. `spoke` clears its expiry when it speaks in
Hear (`sampleVoice`), in voicing or in a fill. `cloneGone` takes a clone as no longer at its provider once its expiry
has passed or `clone.gone` is set; such a clone is left out of `list_voices` and the fill choices and may be removed
without Forget. `gone` is set when a clone fails to speak (Hear, Voice the film on a clone's voice, a fill) and its
provider no longer lists it (`speakingWith` in the workspace, `cloneHeld` in `my-voice.ts`, `markCloneGone`): the
failure then says so. A clone not yet spoken is not judged, since MiniMax lists one only once it has spoken, nor is
one whose provider's list fails; a fill whose clone is gone is refused with why. `forgetMyVoice` answers the clones it could not forget, each with why; the dialog says before it runs what
stays on the computer.

## Filling

- `fillLines` (`recording.ts`) speaks, by `narration.ts`'s `speakClip`, each line of a recording film with words and no
  chosen take of those words, the clip keyed `fill:<clone>` with the clip's `voice` the film's (`recording:<name>`) and
  `by` the clone, and keeps the clone as `.oms/voice.json`'s `fill`. A line recorded is never filled over; a fill
  already spoken in that clone with those words is kept. `lines.json` is written after each line, so a failure keeps
  the lines filled before it.
- The Voice view fills the lines to do all at once (Fill N lines) or one at a time (a line's Fill button, or F on the
  line chosen), each through `fillLines` with the clone chosen in Fill with your clone: the one the person chose there,
  else the film's `fill` (`fillClone`), else My voice's default clone, else its first. A filled line carries an AI tag
  beside Filled, and the head counts the lines filled by AI apart from those recorded: in a recording film a fill is
  the only AI speech a line can play, since a clip of other words or another voice is not played.
- `fillOpenFilm` (`workspace.ts`) chooses the clone for Voice the film, the agent's `voice_lines` and `fillLines(lines,
  clone?)` on a recording film: the clone given, else the film's `fill`, else My voice's default clone or its only one,
  among the clones still at their provider; else an error saying to record the lines or clone a voice in Settings.
- `VoicedFilm.recorded` counts the lines asked for that kept their take; `LineTakes.filled` marks a line whose clip is a
  fill of its current words, shown with the Filled tag.
- A take recorded later replaces the fill in `lines.json` (`useClip`), and `keepNarration` removes the fill's clip once
  no line uses it.
- A fill is a usage line under the clone's voice; `lines_filled` counts the lines spoken.

## The agent and `oms`

- `list_voices`: My voice first, each `(yours: recording | clone | starred, "<note>", the voice of <owner>, default)`,
  a clone no longer at its provider left out, then each provider's voices.
- `voice_lines`: on a recording film, fills only requested lines that need the chosen clone, reporting fills separately from preserved recordings. The same [line selection and approval rules](sound-and-captions.md) apply to agent requests as for provider narration.
- `check`: on a recording film, from its takes and clips (`recordingNotes` in `recording.ts`), names the lines not yet
  recorded, those reworded since their take, and those a clone filled; the person records them, or `voice_lines` fills
  them with their chosen clone.
- The film skill (`skills/oms/references/studio.md`): a film the person narrates is `voice="recording:me"`; rewording a
  recorded line means recording it again or a fill, so the agent asks first.
- No agent tool records or clones; it fills only through `voice_lines`, with the clone the person chose.
- `oms`: `oms voice` speaks in a clone like any voice (the provider's key in its environment); `--recording` and
  `--clips` run the same cleaning; `oms check` reports a recording film's lines as `check` does, each a warning, pointing
  to the Studio's Voice view or `oms voice --recording | --clips`; `oms render` writes the label. `oms` neither records nor clones.

## The export's label

A muted MP4 contains no speech and gets no speech label. With sound enabled, when any clip a line uses was
spoken by a voice service or filled by a clone (`aiSpeechIn`: a clip's `by`, else its
`voice`, that is not a recording), the final mux of `film/capture.ts`'s export, and so of `oms render`, adds (`aiLabel`)
`-movflags +faststart+use_metadata_tags` and:

- `-metadata comment="Contains AI-synthesized speech (<provider names>), made with OpenMotionStudio"`;
- `-metadata AIGC=<JSON>`: the implicit label of China's GB 45438-2025 (in force since 1 September 2025), one field
  whose name holds "AIGC" and whose value is `{"Label":"1","ContentProducer":"OpenMotionStudio","ProduceID":"<a new
  UUID each export>","ReservedCode1":"","ContentPropagator":"","PropagateID":"","ReservedCode2":""}` (Label 1:
  generated by AI; the propagator's fields are left for a platform that republishes the file).

Every export's final mux drops the picture's own metadata (`-map_metadata -1`), then writes the film's title as the
standard `title` tag where it has one ([film titles](../prd/film-titles.md)); so the label is written once and
replaces any a source carried, as the standard allows one implicit label a file. A narration wholly the person's
recording carries none. The export dialog offers no visible label (see [Open](#open)). The Remotion export carries no
label, and its README says so.

## Security and privacy

- The microphone is reachable from the Studio's own windows only, audio only, and is captured only while a take, a
  sample or a room check runs; the browser, plugin pages and a film's frame keep refusing every permission.
- Audio crosses IPC as bytes; paths never come from the renderer. Hashes and line ids are checked against what the main
  process holds.
- Keys stay sealed and are opened for each call; no key or audio is logged. Errors from a provider are passed with the
  key removed.
- A sample leaves the computer only in `cloneVoice`, to the provider the person chose; a take only in a transcription,
  to the person's first provider that transcribes. Both are said before they happen.
- Statistics: `take_recorded` `{ lines }`, `voice_cloned` `{ provider }`, `lines_filled` `{ lines }` are in the fixed
  list of anonymous events (`statistics.ts`, ADR 0025), with numbers and a plugin id only.

## Errors

Never swallowed, each said where the person is: microphone denied or missing (with where to turn it on), a device lost
mid-take (what was kept), a take that reached its longest, a take that clipped, a transcriber's failure (the take kept,
timed by its characters, and why), ffmpeg's last line, a silent take, a sample too short, long, quiet or clipped
(before anything is kept or sent), a provider's refusal of a clone (its message, the key removed), a clone past its
expiry (the entry marked, fills kept, filling with it refused with why), and an import with no provider that
transcribes.

## Tests

Pinned, per the stage's rule, where a mistake would be silent and expensive:

- **Permission handler** (`permissions.test.ts`): audio from a Studio window allowed; video, audio and video, another
  URL, a film's frame refused.
- **Takes** (`recording.test.ts`): a raw take kept and never rewritten, the line's clip cut to its speech and the other
  lines left; a take refused with why and nothing written; takes chosen, dropped and cuts put back without deleting a
  raw one; every take cleaned again when the cleaning changes; a transcriber's failure; a whole take cut by its marks;
  an imported recording and clips; a room measured.
- **Cleaning**: the spans for a set of words (fillers heard, a filler written, a voiced gap, long pauses, ends), and
  sound alone without words.
- **Fill**: only the lines with no take of their words are filled, by the clone, until a take replaces the fill.
- **My voice** (`providers.test.ts`, `my-voice.test.ts`): `settings.json` read with providers' `voiceId` and written
  with `myVoices`; the consent refused without acceptance or with another text; a sample kept, heard, made an MP3 and
  deleted only once confirmed, and a refused one leaving nothing.
- **Plugins** (`plugins/__tests__/voices.test.ts`, `plugins.test.ts`): MiniMax's and ElevenLabs' `clone` and `forget`
  against recorded answers, no key in what they send; the manifest check of `clone` and `cloning`.
- **Agent** (`tools.test.ts`): `list_voices`' order and marks; `check`'s notes.
- **Renderer** (jsdom): a line's state from its takes; the waveform's peaks; the recorder's level, meter and messages.
- **Export** (`capture.test.ts`): the label written for an export with synthesized speech and none for one wholly
  recorded.
- `i18n.test.ts` for every new label.

## Open

- **M0 0a: the fillers measure.** A dozen takes in Chinese and English with their fillers marked by hand, and the keys
  of MiniMax, ElevenLabs and OpenAI, so `measure-fillers.mjs` can score each transcriber and the voiced-gap rule. Until
  then Remove fillers is on by default.
- **M0 0b: the label's legal questions**, for someone who knows the law: whether a desktop tool the person runs with
  their own provider key is the "service provider" GB 45438 and the EU AI Act's Article 50(2) mean, or the provider
  whose API made the speech is; whether a person's clone of their own voice narrating their own film is a "deep fake"
  under Article 50(4), which then asks the person (not the Studio) for a visible disclosure at first exposure; and the
  value of `ContentProducer` (the Studio's name, or the voice provider's code). The EU's Code of Practice on marking
  AI-generated content asks for a machine-readable mark beside a visible one; C2PA manifests and audio watermarks are
  not built.
- **A visible AI voice label and a watermark are deferred** by the product's decision: neither a visible label (a
  corner mark or a closing card in the export dialog) nor an audio or picture watermark is built until the standards
  that ask for them are settled and enforced; they are added then. The visible label needs an image overlaid on every
  segment's encode, since the bundled ffmpeg draws no text.
- **Checked by hand, still to do**: the microphone's first ask on a signed macOS build; a real clone made, heard and
  forgotten at MiniMax and at ElevenLabs with real keys; a phone's recording imported with a real transcriber key.

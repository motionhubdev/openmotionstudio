# Remaking a reference

> **Status:** Plan · **Updated:** 2026-11-30

How a person remakes a video they admire in the Studio, end to end: what they do, what lands on the disk, what the
agent and the preview do, and the three slices that build it on the decisions of
[ADR 0027](../adr/0027-a-reference-video-is-studied-never-shown.md).

## In one paragraph

The person adds a reference video (picked, dropped, or attached in the composer). The Studio keeps it in
`.motion-studio/references/`, finds its cuts once, and lists it in the composer as something to @. The agent studies it
with `study_reference`, which answers one contact sheet of frames and the cut times; it writes the look as a project
motion and the shots as `shots.md`, asks the person to confirm the shots, then writes `film.tsx` as usual. The stage's
Reference view plays the reference beside the film on the same playhead, at an offset the person sets, and the timeline
gains a Reference lane with the cuts and the waveform. The film can never reach the reference: its build refuses the
path, the film's frame cannot load it, and an export therefore never contains it.

## The person's path

1. **Add a reference.** Three ways, the same result:
   - the composer's attach menu, **Add a reference video**, opens the system picker (MP4, MOV, WebM);
   - a video file dropped on the workspace: video is not a kind of asset (`assets.ts` takes pictures, faces and
     sounds), so a dropped video is a reference; nothing asks;
   - the stage's **Reference** button, with no reference yet, opens the same picker.

   While it is read (hashing, probing, finding cuts) the composer shows the reference as a chip with a spinner; then the
   chip shows its name, length and a poster frame, and is @-able like a scene or an asset. A file over the limits is
   refused with why: longer than 10 minutes, larger than 2 GB, not a video ffmpeg can read, or an eleventh reference
   (a project holds at most 10: they sit in the project's folder, uncounted by git; remove one first).
2. **Ask.** "Make a 15-second launch film for my product in the rhythm of this, from 0:12 to 0:27." The reference rides
   with the message as a reference (`kind: 'reference'`) with its id, name, and the time range the person typed or
   marked.
3. **The agent studies, then proposes.** Its turn shows each `study_reference` call with its contact sheet, as a still
   is shown today. It writes `motions/<name>/MOTION.md` and `shots.md`, lists the shots in its reply and asks the
   person (`ask_person`) to confirm or change them before drawing. Then it writes `film.tsx`, checks and looks at
   stills as it does now.
4. **Compare.** The stage foot gains **Reference** beside Pick, Region and Guides (key `R`). On, the stage splits: the
   reference on the left, the film on the right, each contained in its half with its label and its own time
   (`Reference 0:15.0`, `Film 0:03.0`). One playhead drives both. With more than one reference, the reference's label
   is a menu: each reference by name and length, the one shown ticked, and a remove button beside each; it shows the
   one last chosen, else the last added. With one, the label is plain text. The foot gains the offset: a field in
   seconds (`+12.0 s`) with **Set from here** (the reference's current time becomes the film's current time). A
   narrow stage stacks the two. Sound plays from the film only; the reference is muted unless its speaker is turned
   on in its label.
5. **Point and ask.** Marks work on the film's half as now. A mark's sheet gains **Like the reference here**, which
   adds the reference at the matching moment to the message.
6. **Finish.** Export is unchanged. One reference is removed from the label's menu; the project's title menu gains
   **Remove references**, which moves every reference's file to the trash. Either way `shots.md` and the project
   motion stay.

## On the disk

```
my-film/
  film.tsx
  shots.md                          the shots, the film's working note (words only)
  motions/
    launch-rhythm/MOTION.md         the look, a one-file motion (SPEC 0.7 §11, §13)
  .motion-studio/                   Studio state: ignored by git, left out of a .oms
    references.json
    references/
      3f9a1c0be2d47a65.mp4          the person's file, as given, named by the first 16 hex of its SHA-256
```

`references.json`, written whole and atomically (`.partial`, then rename), as every Studio state file is:

```json
{
  "shown": "3f9a1c0be2d47a65",
  "references": [
    {
      "id": "3f9a1c0be2d47a65",
      "name": "launch-ref.mp4",
      "file": "3f9a1c0be2d47a65.mp4",
      "seconds": 31.4,
      "width": 1920,
      "height": 1080,
      "fps": 30,
      "audio": true,
      "cuts": [2.13, 4.9, 7.47, 12.0, 15.2],
      "offset": 12
    }
  ]
}
```

- A project holds **up to 10 references**, in the order added. `shown` (beside `references`) is the id the Reference
  view shows; absent, it shows the last added.
- `id` is the hash; the same file added twice is one reference. `name` is the file's own name, shown to the person and
  the agent; two references with the same file name are told apart by their length. `cuts` are found once on import.
  `offset` is the reference's time at the film's 0, `0` until set, kept for each reference.
- Reading tolerates a missing file (no references) and refuses a malformed one with its path, as the other state files
  do. A reference whose file has gone is listed as missing and offered for removal.
- `shots.md` and the project motion are the agent's ordinary writes through `write_file`, with checkpoints and Undo
  this turn like any other.

### `shots.md`

Plain Markdown the agent writes and the person may edit. It holds no picture, only words about the reference and the
remake, so it travels in a `.oms` while the reference does not.

```markdown
# Shots

Reference: launch-ref.mp4, 12.0–27.0 s. Film: 15 s.

| # | Reference | Film | Framing | What moves | In / out | Keep | Replace |
| - | --------- | ---- | ------- | ---------- | -------- | ---- | ------- |
| 1 | 12.0–13.5 | 0.0–1.5 | centred word, black | word scales 140→100 % | cut in / hard cut | timing, scale move | the word, the colour |
```

The skill gives the columns and says the film's times are what `film.tsx` follows; the table is not parsed by the
Studio.

### The project motion

A one-file motion: front matter with `spec` (the newest the Studio's `@motionhub/cli` checks: `motion/0.5` with 0.8.1,
where one-file motions began), `name` and `tokens` (at least one colour and one face, measured from the reference's
frames, or the person's own brand when they give one), then the five sections. It describes the look, never this
film (SPEC §5): the reference's shots stay in `shots.md`. The film draws in it like any project motion, and
`checkMotion` from `@motionhub/cli` (with `hub: false`) is what says it is valid.

## The main process

### Import

A new module, `src/main/references.ts`, beside `assets.ts`:

- **Paths come only from the picker or a drop** (`webUtils.getPathForFile` in the preload, as `importDroppedAssets`
  does), validated as absolute files; the renderer never names a path inside the project.
- **Probe** with the shipped ffmpeg (`ffmpeg -i <file>`, its stderr parsed for the duration, the video stream's size
  and rate, and whether there is an audio stream; the app ships ffmpeg without ffprobe), and refuse what is not a
  video stream or over the limits.
- **Hash while copying** into `references/<id>.<ext>.partial`, then rename; a hash already present is a no-op.
- **Find the cuts** with `ffmpeg -vf "select='gt(scene,0.3)',showinfo" -an -f null -`, scaled to 320 px wide first so
  a long file stays quick, parsing `pts_time`; capped at 500 cuts. A failure leaves `cuts: []` and the reference usable.
- One import at a time, under the workspace's `working` guard like asset import, and cancelled with the project.

### IPC

New methods on `StudioApi` (`src/shared/api.ts`), each validated in the main process:

| Method | Does |
| --- | --- |
| `references()` | The open project's references, from `references.json` |
| `addReference()` | Opens the picker, imports one file, returns the reference |
| `addDroppedReferences(files)` | Imports dropped videos (at most 5) |
| `setReferenceOffset(id, seconds)` | Writes the offset; `id` must be listed, seconds finite |
| `showReference(id)` | Writes `shown`; `id` must be listed |
| `referencePeaks(id)` | The waveform, through `soundPeaks`, extended to take a file the caller resolved |
| `removeReference(id)` | Moves that reference's file to the trash and drops it from the list (and from `shown`) |
| `removeReferences()` | Moves every reference's file to the trash and empties the list |

An event, `references-changed`, tells the project's window to read the list again, as events reach it today
([ADR 0014](../adr/0014-project-sessions-outlive-editor-windows.md)).

### Serving it to the Reference view, and to nothing else

The preview session's scheme handler (`servePreview` in `film/preview.ts`) gains a third host beside `film` and
`catalogue`: **`oms-preview://reference/<id>`**, which answers only a listed id's file, with byte ranges so the
`<video>` seeks without loading the whole file (via `net.fetch` of the file's URL with the request's `Range`). The
film's page cannot reach it: `filmPolicy` allows only the film's own host for media and fetches, and a test pins that
it never names `reference`. The renderer's policy already allows `media-src oms-preview:`.

### The build refuses it

`filmOptions` (`film/film.ts`) gains an esbuild plugin that refuses any import resolving inside the project's
`.motion-studio/`: "A film cannot use the Studio's own files. A reference video is for study only; draw the shot
instead." `check` reports it as a build error. Today nothing stops such an import; the guard covers checkpoints and
history as well as references, and `oms` gets it with the shared build.

## The agent

### `study_reference`

A tool in `agent/tools.ts`, added to `STUDIO_TOOLS` so Claude Code and Codex get it from the Studio's MCP server:

```
study_reference(name?: string, from?: number, to?: number, frames?: number)
```

- No `name`: lists the references (name, length, size, whether it has sound, cut count, offset).
- With `name`: `from` and `to` default to the whole file and must lie inside it; `frames` is 1 to 12, default 8.
  Frames are taken at the cuts inside the range first (just after each cut, where a shot is settled), then evenly to
  fill.
- **It answers one picture**: a contact sheet tiled by ffmpeg (`select` at the chosen times, `scale=480:-2`,
  `drawtext` with each frame's time, `tile=4x3`), at most 1280 px wide, as JPEG, exactly as `still` answers one image
  today (`ToolOutcome.image` is one picture, and one picture costs the model less than twelve). With it, text: each
  frame's time, the cuts inside the range, and the reference's length, size and rate.
- Errors say what to do: an unknown name lists the names; a range outside the file gives its length.

### References in a message

`readReferences` (`agent/references.ts`) accepts `kind: 'reference'` with `label`, `path` (the id) and `time`; the
reference picker lists references under their own group. `describeReferences` passes them as it passes an asset.

### The skill

`film.md` (and `film-format.md` written from it) gains a section, "Remaking a reference":

1. Study the range asked, cut by cut; study again closer where a move is unclear.
2. Write the look as a one-file project motion (tokens measured from the frames or the person's brand; the five
   sections; never this film's shots).
3. Write `shots.md` with the columns above, the film's times summing to the length asked.
4. Ask the person to confirm the shots before writing the film.
5. Keep the reference's timing, structure and moves; replace every picture, word, mark, face and piece of music with
   the person's own or new ones. Never trace a frame, a logo or a character.
6. Check the film's shots against `shots.md` with stills at each shot's middle.

`craft.md`'s "Honest pictures" gains one line: a remake shows the person's product and words, never the reference's.

## The renderer

- **Composer**: the attach menu's item, the reference chip (spinner while importing, then poster, name and length),
  the picker's References group.
- **Stage** (`preview.tsx`): the Reference toggle in the Pick/Region/Guides group, the split, the two labels, the
  offset field and **Set from here**, the reference's speaker. The reference's `<video>` is in the renderer, not in the
  film's frame; it follows the film's time (seeked while paused or scrubbed, played beside the film and put back past
  0.15 s of drift, as footage is in the preview core). Before its start or past its end it holds a muted placeholder
  saying so.
- **Timeline** (`timeline.tsx`): a Reference lane under Scenes, shown when the project has a reference: ticks at each
  cut and the waveform of the reference the view shows (one lane, however many references), both shifted by its
  offset so they sit under the film's time; the lane is named after it; a click seeks.
- **Mark sheet**: **Like the reference here**.
- **Title menu**: **Remove references**, with a confirmation that names the files.
- Every label through `t()` with its Chinese in `translations.ts`; `docs/design.md` describes the view, the lane and
  the key.

## What is tested

The decisions, not the scaffolding:

- **Import**: a file over 10 minutes, over 2 GB, or without a video stream is refused, and so is an eleventh
  reference; the same file twice is one reference; `references.json` is written atomically and read back; a missing
  file is listed as missing; removing the shown reference falls back to the last added.
- **Isolation**: the scheme's `reference` host answers only a listed id and only from `references/`, never a path;
  `filmPolicy` never names `reference`; a film importing from `.motion-studio/` fails its build with the message; a
  `.oms` of a project with references holds none of them.
- **The tool**: no name lists; a range outside the file is refused with its length; frames are capped at 12; the
  answer is one JPEG at most 1280 px wide and text with each frame's time; cut-first selection.
- **References in messages**: `readReferences` accepts `reference` and rejects one without an id.
- **i18n**: every new label in `t()` with a translation (`i18n.test.ts`).
- **Driven in the app** (dev control, ADR 0023): add a reference, a turn that calls `study_reference`, the Reference
  view following the playhead with an offset, an export with no trace of the reference.

## Slices

Each runs end to end before the next.

| Slice | Builds | Done when |
| --- | --- | --- |
| **A. The agent sees it** | `references.ts` (import, probe, cuts, `references.json`), the IPC methods but peaks, the composer's attach item, drop and chip, `kind: 'reference'`, `study_reference` in the tools and MCP server, the build guard | A turn on a real model, given a dropped reference, describes its shots from the contact sheets; a film importing from `.motion-studio/` fails `check` |
| **B. It writes the breakdown** | The skill's section in `film.md` (and `film-format.md`), the line in `craft.md` | The same brief yields a valid one-file project motion, a `shots.md`, a confirmation question, and a film whose scenes follow the shots |
| **C. The person compares** | The `reference` host, the Reference view with its menu of references, offset and Set from here, the timeline lane with peaks, Like the reference here, removing one or all, `design.md` | The person scrubs the film and the reference follows at the offset; switching references keeps each one's offset; the lane's cuts sit under the film's scenes they match |

A gates B and C; B and C are independent. Each slice updates `architecture.md`, `creator-workflow.md` and
`CHANGELOG.md` for what it makes visible.

## Risks

- **Seeking a large file through the scheme.** The preview core avoids ranges by fetching whole files; a 10-minute
  reference cannot be held so. If `net.fetch` of a file URL does not honour `Range` in the scheme handler, slice C
  answers ranges itself (`stat`, `createReadStream({start, end})`, `206`).
- **A remake too close to its reference.** The skill's rules and the person's confirmation of the shots are the
  guard; the Studio cannot judge likeness. The export never contains the reference itself.
- **Picture cost.** A contact sheet is one image, but a long study is many calls; the skill asks for the range the
  brief needs, and a turn's pictures count as stills do.
- **Dropped video meaning.** If importing a person's own footage as a film asset lands later, a dropped video will
  need to ask "use in the film" or "study as a reference"; until then it has one meaning.

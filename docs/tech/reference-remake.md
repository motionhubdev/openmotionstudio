# Remaking a reference

See [audiovisual analysis and acceptance](reference-av.md) for the new tools, command workflows and measurements.

> **Status:** Current · **Updated:** 2026-12-25

How a person remakes a video they admire in the Studio, end to end: what they do, what lands on the disk, and what the
agent and the preview do, on the decisions of [ADR 0027](../adr/0027-a-reference-video-is-studied-never-shown.md).

## In one paragraph

The person adds a reference video (picked from the composer's + menu, or dropped on the assistant). The Studio keeps it
in `.oms/references/`, finds its cuts once, and attaches it to the next message. The agent studies it with
`study_reference`, which answers one contact sheet of frames with their times and the cuts; the first time, it writes
the look as a project motion and the shots as `shots.md` and asks the person to confirm the shots, then writes
`film.tsx` as usual. The stage's Reference view plays the reference beside the film on the same playhead, at an offset
the person types, and the timeline draws its cuts and waveform on a lane of its own. The film can never reach the
reference: its build refuses the Studio's folder and unauthorized video copies, the film's frame cannot load it, and a
`.oms` leaves it out.

## The person's path

1. **Add a reference.** **Add reference files** accepts videos (MP4, MOV, WebM, M4V), pictures, fonts and sounds. Home and the assistant also accept drops, pasted files and PNG screenshots. Dropping on Assets or the picture
   instead uses the [project asset flow](creator-workflow.md#project-assets). Each reference taken, new or already held, joins the
   next message as a reference chip and is @-able under **References**. A file is refused with why: longer than 10
   minutes, larger than 2 GB, not a video ffmpeg can read, or an eleventh video. Other files have a 50 MB limit.
2. **Ask.** "/video-recreate Make a 15-second launch film for my product in the rhythm of this, from 0:12 to 0:27." The reference
   rides with the message as `kind: 'reference'`, by its id.
3. **The agent studies, then proposes.** Its turn shows each `study_reference` call with its contact sheet, as a still
   is shown. When /video-recreate starts it proposes `motions/<name>/MOTION.md` and `shots.md`, lists the shots
   and asks the person (`ask_person`) to confirm them before it touches `film.tsx`; later messages with the reference
   study the moment asked and change the film directly.
4. **Compare.** The stage foot's **Reference** (key `R`), beside Pick and Region, appears once the project has
   a reference. On, the stage splits: the reference on the left, the film on the right. The reference's head is its
   name (a select when there are several), its own time, its sound (muted until turned on) and × to move it to the
   trash; under its picture, the reference's second at the film's start, written on Enter or when the field is left.
   One playhead drives both; before the reference starts or after it ends, its half says so. The view closes when the
   last reference goes.
5. **Finish.** Export is unchanged. The project's title menu moves every reference's file to the trash; `shots.md` and
   the project motion stay.

## On the disk

```
my-film/
  film.tsx
  shots.md                          the shots, the film's working note (words only)
  motions/
    launch-rhythm/MOTION.md         the look, a one-file project motion
  .oms/                             Studio state: ignored by git, left out of a .oms file
    references.json
    references/
      3f9a1c0be2d47a65.mp4          the person's file, as given, named by the first 16 hex of its SHA-256
```

`references.json`, written whole and moved in place:

```json
{
  "shown": "3f9a1c0be2d47a65",
  "references": [
    {
      "id": "3f9a1c0be2d47a65",
      "name": "launch-ref.mp4",
      "file": "3f9a1c0be2d47a65.mp4",
      "bytes": 48213907,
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

- Up to 10 video references plus non-video files, in the order added. `shown` is the one the Reference view shows; absent, the last added.
- `id` is the hash: the same file is taken once. `offset` is the reference's time at the film's start, kept for each
  reference and clamped to its length either way.
- **The list trusts no path.** It sits in a folder that can arrive from anywhere, so an entry whose `file` is not
  `<its id>.<supported extension>` is dropped: never read, trashed or served. A missing list is no references; a list
  that cannot be read is an error with its path. A reference whose file has gone is listed as `missing`.
- Every change to a project's list waits for the one before it, so the last asked is the one kept.
- `shots.md` and the project motion are the agent's ordinary writes, with checkpoints and Undo this turn.

### `shots.md`

Plain Markdown the agent writes and the person may edit: the reference's range and the film's length, then a row a
shot (its reference span, its film span, framing, what moves, in and out, what is kept, what is replaced). The film's
spans add up to the length asked; the Studio does not parse it.

### The project motion

A one-file motion: front matter with `spec` (`motion/0.5`, pinned for project motions and checked against the
versions `@motionhub/cli` accepts), `name` and `tokens` (colours quoted, faces, durations as `0.6s`, easings as
`[x1, y1, x2, y2]`), then Essence, Colour, Type, Motion and Avoid. It describes the look, never this film. Driven on
Claude Code, `checkMotion(dir, {hub: false})` found the agent's motion valid.

## The main process

### `references.ts`

- **Paths come from the picker or actual dropped or pasted files** (webUtils.getPathForFile in the preload), up to eight inputs. A pasted screenshot supplies PNG bytes.
- **Every file is checked before any is copied**: its extension, size and, for video, what `ffmpeg -i` says (duration, the picture's
  stream, skipping a cover picture, its rate, whether it has sound; the app ships no ffprobe). A WebM a browser
  recorded says `Duration: N/A`, so its length is measured from a stream copy.
- **Copied while hashing**; a copy cut short leaves nothing behind. The list is saved as each file is taken, so one
  refused later keeps those before it.
- **Cuts**: ffmpeg's scene score over 0.3 on a 320-wide copy, capped at 500; a failure leaves none.
- Adding runs under the workspace's `working` guard, like asset import.

### IPC

| Method | Does |
| --- | --- |
| `references()` | The open project's list |
| `addReferences()` | Opens the picker; the list and the ids taken |
| `addDroppedReferences(files)` | The same for dropped files |
| `pasteReference()` | Adds a clipboard PNG |
| `showReference(id)` | Sets `shown` |
| `setReferenceOffset(id, seconds)` | Sets an offset |
| `referencePeaks(id)` | Its sound's peaks through `filePeaks`, kept in `.oms/peaks/` like a sound's; none without sound |
| `removeReference(id)` | Trashes one, `shown` falling back to the last added |
| `removeReferences()` | Trashes them all |

### Serving it to the Reference view, and to nothing else

The preview scheme's **`oms-preview://reference/<id>`** answers a listed id only, never a path, in byte ranges (200,
206, 416) so a `<video>` seeks without reading the whole file. A film's page cannot reach it: `filmPolicy` names its
own host alone, and a test holds it so.

### The build refuses it

An esbuild plugin in `filmOptions` (`film/film.ts`, shared by `oms`) fails a module whose real path lies inside the
project's `.oms/` (both sides resolved, so a Windows 8.3 short name matches; case folded on macOS and Windows
only), and a video whose size and hash match a listed reference. Only the specific media path recorded for direct
use is exempt. Explicitly importing the same video as an asset reuses its authorized copy or records the imported
path; it does not authorize other copies. Renaming that asset in the Studio updates its authorized path; moving it
to the trash clears the authorization. An unreadable list stops the build rather than letting a copy through.

## The agent

- **use_reference** copies a requested original into media/ or extracts a specified video span without modifying the reference. Reuse matching files. Ask first when the requested use is ambiguous. Analysis, style matching and the optional reference workflows do not need a copy. Explicit imports via Assets still go straight to media/.

- **`study_reference(name?, from?, to?, frames?, times?)`**, built in and in `STUDIO_TOOLS` for Claude Code and Codex. No name
  lists references and project videos. A reference ID, unambiguous name or exact `media/` video path, a range inside the file and 1 to 12 frames (8 by default) answer **one JPEG**
  tiled at most 1280 wide and sent at most 1024 (ADR 0066): frames just after each cut in the range first, then each the time farthest from those chosen,
  tiled left to right and top to bottom (`tile`, no `drawtext`, so no face ships for it); with text giving each
  frame's time and the cuts.
- **References in a message**: `readReferences` takes `kind: 'reference'` only with a 16-hex id.
- **The optional reference workflows** require installation and an explicit [slash selection](slash-skills.md). `read_command` cannot load them. Film remains active. Only
  `/video-recreate` calls for a target shot plan and confirmation before editing the film. Use a project motion
  when the person wants the reference look. The other commands stop at an analysis or a reusable local motion.
- **Evidence** can be revisited by requesting specific seek times instead of a frame count. `reference_notes`
  shares revisioned observations in the reference list. `compare_reference` compares two spans at their first,
  middle and last target frames, using the source times at those fractions. Seek times are approximate.
- **Dev control**: `reference --project --file` adds one; `say --reference <name>` sends it with a message.

## The renderer

- **Composer**: the + menu item, chips by id, the picker's References group.
- **Stage**: `reference-view.tsx` beside the picture. Its `<video>` follows the film's time: moved there when paused or
  scrubbed; while both play, put back past 0.15 s of drift, and not seeked again while a play it asked for has not
  begun.
- **Timeline**: while the view is on, a Reference lane: the reference's span under the film's time, its waveform on
  the sound lanes' decibel scale and a cobalt tick at each cut; a click seeks to its start.
- Labels in `t()` with their Chinese; the pane's colours are the `--on-stage` tokens; `docs/design.md` describes the
  view, the lane and `R`.

## Limits

- The offset is typed: there is no *Set from here*, and a mark's sheet has no *Like the reference here*.
- Removing every reference sends the files to the trash. Detaching a card from a message leaves the files in the reference library.
- Only Claude Code was driven through the remake; the built-in agent (no key on the machine it was built on) and
  Codex were not.
- The Studio cannot judge how close a remake is to its reference; the skill's rules and the person's confirmation are
  the guard. Only material intentionally brought into the film as media should appear in an export.

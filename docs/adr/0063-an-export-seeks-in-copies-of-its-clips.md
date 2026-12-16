# 63. An export seeks in copies of its clips

> **Status:** Accepted · **Date:** 2026-12-16

Which file an export's Chrome decodes a film's video clip from, and what that costs.

## Context

An export draws every frame by seeking each clip on screen to its time (`preview/footage.tsx`), and a seek decodes every
frame from the key frame before the time asked. A clip as a camera, a screen recorder or a site gives it has a key frame
every few seconds: the nine clips of one five-minute film had one every 1.7 to 10 seconds, up to six hundred frames at
60 fps. Each frame of the export decoded tens to hundreds of frames of each clip it showed, all on the GPU's one video
decoder, so more Chromes did not help: that film exported in 26 minutes, and a wall of its clips drew 1.5 frames a
second, or failed with a seek that did not finish in time.

## Decision

- **Before an export draws, it makes a copy of each video clip the build names to seek in** (`seekCopies` in
  `main/film/capture.ts`): the same frames at the same times (`-fps_mode passthrough`), H.264 at CRF 18 with a key frame
  every 12 frames, no sound (a film's clips play muted; their sound is mixed from the clip itself, `mix.ts`).
- **A copy is named as its clip's build file**, which holds a hash of the clip's bytes, so a clip is copied once however
  many exports follow. The Studio keeps them in `.oms/build/seek/` and removes a copy no clip of the build names any
  more; oms keeps them in `~/.cache/oms/seek/`, shared by every film, and removes one unused for a week, as it does a
  render's kept segments.
- **Only the headless Chromes read the copies** (`filmFile`'s `seeks`): an export, and a still or a review drawn after
  one, seek in them; the preview plays the clip as recorded, and the project's own files never change.
- **A clip with an alpha channel, or one ffmpeg cannot copy, is drawn as it is**, slower, with the error logged.
- The copies take the first tenth of the export's progress.

## Consequences

- The five-minute film exported from the Studio in 6 minutes 24 seconds instead of 26 minutes, and in 9 minutes 40
  seconds the first time, its 250 MB of clips copied (each counted from the app's start, the check before the export
  included); its wall of clips drew 10 frames a second instead of 1.5, and its frames differ from those drawn from the
  clips as recorded by about what one encode at CRF 18 changes (SSIM 0.996).
- A project's `.oms/` holds about as much again as its clips, until the folder is deleted; oms's cache holds as much
  for a week after a render.
- An export's picture of a clip passes through one more encode than the preview's.

# 54. An export with synthesized speech is labelled in its metadata

> **Status:** Accepted · **Date:** 2026-12-14

What an exported MP4 says about the AI speech in it, where, and what waits on legal advice
([your own voice](../tech/your-own-voice.md), "The export's label").

## Context

China's labelling measures for AI-generated content and their standard GB 45438-2025 (in force since 1 September 2025)
ask for an implicit, machine-readable label in a file holding synthesized speech; the EU AI Act's Article 50 asks for
machine-readable marking of synthetic audio from August 2026. A film's narration is spoken by a voice service, filled by
a person's clone, or wholly their own recording. Who counts as the "service provider" for a desktop tool the person
drives with their own key, and the exact producer field, are open questions for someone who knows the law (the plan's
M0 0b).

## Decision

- **The metadata label is always written** when any clip a line uses was spoken by a voice service or filled by a clone
  (`film/capture.ts`, `aiSpeechIn` and `aiLabel`), at the final mux of the Studio's export and so of `oms render`: a
  `comment` naming the services ("Contains AI-synthesized speech (MiniMax), made with OpenMotionStudio") and one field
  `AIGC` holding GB 45438's implicit label as JSON (`Label` 1, `ContentProducer` "OpenMotionStudio", a new
  `ProduceID` each export, the propagator's fields empty), through `-movflags use_metadata_tags`. A narration wholly the
  person's recording carries none.
- **Written once, at the final mux**: the picture's own metadata is not carried over (`-map_metadata -1`), so a label a
  source carried is replaced, as the standard allows one implicit label a file.
- **No visible label yet.** The plan's Show an AI voice label (a corner mark, or a closing card) waits on 0b: the
  bundled ffmpeg has no text drawing, so it needs a drawn image overlaid on every segment's encode, and whether it is
  the person's duty or the Studio's is the open question.
- **The Remotion export is not labelled**: its README says so, and that the person should say it where they publish.

## Consequences

- Every export with a voice service's narration, not only a clone's, now carries the label; a viewer sees nothing, and
  a platform that reads the field can mark the video.
- The field's values may change once 0b is answered; an export made before keeps what it was written with.
- Metadata a film's media carried (a source's title, its own label) no longer reaches the export.

# 27. A reference video is studied, never shown

> Update: [Slash skills](../tech/slash-skills.md) now separate study, extraction and explicit recreation. The isolation decision still applies.

> **Status:** Accepted · **Date:** 2026-11-30

How a person remakes a video they admire: the Studio keeps the reference beside the project as something the agent
studies (frames, cuts, timing) and the person compares against, never as something a film can draw, play or export.

## Context

The most asked-for brief after "make me a video" is "make one like this": a launch film, a kinetic title, an explainer
whose rhythm the person wants for their own product. Today the agent cannot see a video: `still` photographs the film,
not a reference, and media import takes pictures, faces and sounds only. The person describes the reference in words,
which loses exactly what they liked: the cut points, the holds, the order of the reveals.

openmotion (nexu-io/openmotion) makes this its main workflow: a reference is broken down into a written shot list
(its `Motion.md`), the shots are rebuilt as editable scenes, and the original and the remake are compared at the same
moment. Its reference library is mostly other people's videos, which is why the rebuild matters: the remake keeps the
motion language and replaces every picture, word and mark.

## Decision

- **The person brings a reference file through the native picker** (MP4, MOV or WebM, at most 10 minutes), from the
  stage or the assistant's attach menu. The Studio fetches nothing from a URL: which video, and the right to study it,
  are the person's.
- **It is kept in `.motion-studio/references/`**, under the first 16 hex of its SHA-256, with
  `.motion-studio/references.json` naming each (`{name, file, seconds, width, height, cuts, offset}`). It is the
  Studio's state, ignored by git and left out of a `.oms` file, so a project never carries someone else's video
  further.
- **A film cannot reach it.** The build refuses an import from `.motion-studio/`, and the preview scheme does not serve
  it to the film's frame; `check` says why. An export therefore never contains a reference, by construction rather
  than by review.
- **The agent studies it with one tool, `study_reference`** (`name`, `from`, `to`, `frames` ≤ 12), in the Studio's
  tools and its MCP server for Claude Code and Codex. The main process, with the ffmpeg it ships, answers with the
  frames as JPEGs at most 640 px wide, the cut times inside the range (ffmpeg's scene score, found once on import and
  kept in `references.json`), and the reference's length and size. Frames count against the turn's pictures like
  stills. There is no trimming: `from` and `to` choose the part studied, and the file stays as the person gave it.
- **The breakdown is written down in two places**, because motionhub's format (SPEC 0.7, §5) says a `MOTION.md`
  describes a look, never a particular film:
  - **the look** (colours, faces, easing, rhythm, what to avoid) as a motion of the project's own,
    `motions/<name>/MOTION.md`, a motion in one file (§11, §13): front matter with `spec`, `name` and its `tokens`,
    and the five sections. It can be reused in other films, or published to motionhub;
  - **the shots** (time, framing, what moves, how it enters and leaves, what is kept and what is replaced) in
    `shots.md` at the project's root, the film's own working note, which the agent writes and the person may edit. It
    holds words only, so it travels in a `.oms` file while the reference does not.
  The skill says how to write both; the motion format is unchanged.
- **The person compares at the same moment**: the stage gains a Reference view that plays the reference beside the
  film, held to the film's time, served to the Studio's own window only. Its **offset** (the reference's time at the
  film's 0, so a remake of a reference's middle lines up) is kept per reference in `references.json`, and the view
  opens where it was left.
- **Sound is seen, not analysed.** The Reference view draws the reference's waveform with the timeline's own peaks
  (`soundPeaks`, ADR 0010), so the person and the cut times show where the rhythm falls. No beat or onset detection:
  ffmpeg has none that is reliable, it would need a dependency of its own, and the remake replaces the music anyway. A
  person who knows the tempo says it.

## Consequences

- A remake starts from what the reference does, seen, not described; the agent can check its scenes against the
  shots it wrote down.
- References cost disk inside the project folder, uncounted by git; Home's project menu gains "Remove references".
- The Studio's one new path from the disk to the agent is a file the person picked, read only by ffmpeg in the main
  process.
- The agent can be asked to copy a reference too closely; the skill tells it to keep timing and structure and replace
  every picture, word, mark and piece of music, and the export cannot contain the reference itself.
- `oms` has no equivalent yet: a terminal agent with a shell can extract frames itself. A later `oms reference` may
  give it the same tool.
- `shots.md` is a file name the Studio's skill now gives meaning to in a project; a person's own `shots.md` would be
  read as one.
- Beat-timed remakes depend on the person's ear or a stated tempo; analysing the reference's sound would be a decision
  of its own.

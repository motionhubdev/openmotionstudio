# Kinetic type

## Brief

A short film of words set to a track: one face (Inter) at every weight, each word landing on a beat. It suits a
slogan, a launch line, a quote or a title sequence.

- About 20 seconds, 16:9 at 1920 × 1080, 30 fps.
- Up to about thirty words, written as the person would say them.
- One face, one accent colour, paper and ink.
- The track's licence kept beside it, and whatever credit it asks for.

## Inputs

- The words, as the person would say them.
- A track of their own, if they give one, in `media/` with its licence beside it; else the sample's.

## Structure

Each scene is a whole number of bars (a bar is 2 s at 120 beats a minute).

1. **whisper** (0–4 s): the first word at weight 100, its letters breathing apart, then a hint of what follows.
2. **shout** (4–6 s): the turn, in black, its letters landing 0.25 s apart, shaking on the beat.
3. **between** (6–10 s): the word that carries the line, its weight swelling with the beat.
4. **fast** (10–14 s): one word a beat, eight in all, the ground flipping between paper, ink and the accent.
5. **breathe** (14–16 s): a short line, its letters drifting apart over the bar; the pause before the close.
6. **close** (16–20 s): the slogan at weight 800, an accent rule drawn under it, then a quiet line beneath.

## Craft

- Write the words first, and mark the one or two that carry the line: they get the black weight and the accent.
- Keep the beat: `media/kinetic.mp3` is 120 beats a minute, a beat every 0.5 s (`BEAT` in `film.tsx`). Every word
  lands on a beat, never between; `AT` holds each scene's start in seconds, on a bar.
- Let weight do the work a second face would: thin for the setup, black for the word that matters. Inter is variable
  from 100 to 900, so any weight in between is drawn, not faked.
- Spend the accent colour on one word a scene.
- A new track sets a new tempo: change `BEAT` and `AT` to it before moving any word, and keep its licence beside it.
- A scene's words are in its `<Line>` (what the captions and a voice say) and in its component (`Whisper`, `Close`,
  …), which draws them: change both. The fast scene's eight are `WORDS`, one a beat.

## Checklist

- Every word is on screen long enough to read aloud once, and none is cut by the frame's edge at any weight.
- Every hit lands on a beat of the track as heard, not only as counted: watch the whole with sound.
- The accent colour marks one word a scene; paper and ink keep their contrast.
- A still of every scene looks right on its own.
- The track's licence (`media/*-licence.txt`) is kept, and any credit it asks for is on screen.

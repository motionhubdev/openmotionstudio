# A narrated explainer

## Brief

A film that explains one thing in a few steps: a narration, captions lit word by word as it is spoken, the steps on
one side and a diagram on the other. It suits a how-it-works, a concept or a process in about four steps.

- About 20 seconds, 16:9 at 1920 × 1080, 30 fps.
- One narrated line a scene, each under about twenty words, in the words a person would say aloud.
- A voice service set up in Settings to speak it.
- Every claim one the person can name a source for.

## Inputs

- What is explained, its steps and a source for each claim, in the person's words.
- The narration, one line a scene, spoken by the voice service into `voice/` as the film is made.

## Structure

1. **sky** (4 s): the opening picture and the title; the line that says what the film explains.
2. **The steps** (about 3 s each, `DROP_SCENES`): one scene a step, the step's name lit in the list on the left, the
   diagram on the right changing by one thing.
3. **arc** (3.8 s): the whole picture again, and the closing line over it.

## Craft

- Write the narration first, one line a step. A step that needs more than one line is two steps.
- Voice it (`voice/`, with a voice service set up in Settings), and time the scenes to the lines, never the lines to
  the scenes. The film reads its voice from `<Film voice="recording:template">`; a new voice replaces it.
- The steps are `STEPS` (their names) and `DROP_SCENES` (each scene's id, length and line); a new subject redraws
  `Diagram`, which is given the step it shows.
- Each step adds or changes one thing in the diagram; the step being told is lit, the rest dimmed.
- Captions light word by word as they are spoken (`captions="words"`); keep them out of the diagram's way.
- The music bed (`media/bed.mp3`) ducks under the voice; keep the effects under it too.

## Checklist

- Every line is voiced, its caption lights in step with the words, and no caption is cut off.
- The diagram never shows more than the narration says, and nothing it says is left undrawn.
- Each claim has a source the person can name.
- The voice's credit (`voice/credits.txt`) and the music's licence are on screen where they ask for it.
- Watched whole with sound.

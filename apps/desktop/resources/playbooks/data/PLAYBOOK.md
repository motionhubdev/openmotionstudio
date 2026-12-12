# A story in numbers

## Brief

A film that tells one story through a few real figures: numbers that count up and land, a chart that builds, and the
source on screen. It suits a milestone, a trend or a comparison of up to about six figures.

- About 20 seconds, 16:9 at 1920 × 1080, 30 fps.
- Real figures only, from a source named on screen with its date, in the source's own units and rounding.
- One figure the film is about; the others lead to it.

## Inputs

- The figures, their source and its date: the data at the top of `film.tsx`, replacing the sample's.
- The question the film answers and the one figure it is about, in the person's words.

## Structure

`AT` holds each scene's start in seconds.

1. **question** (0–3 s): the question the figures answer, as a title.
2. **curve** (3–7.6 s): the whole series as a line, drawn from its start, the year it has reached counting with it.
3. **gaps** (7.6–12.4 s): the comparison, as bars grown and counted one after another.
4. **latest** (12.4–15.4 s): the one figure to keep, large.
5. **next** (15.4–20 s): what is expected next, the line carried on dashed.

The source sits at the foot of the frame throughout (`Source`).

## Craft

- Start from the source: find the figures, their date and the organisation that published them, before writing a
  word. The figures live at the top of `film.tsx` (`BILLIONS`, `PROJECTION`), with a comment naming where they come
  from; replace them there, and the chart and counters follow.
- Count each number up to its value and let it settle before the next. The type uses tabular figures, so a counting
  number never shifts.
- `CHART` sets the chart's frame and its axes' ranges: draw every chart to scale from zero, unless the film says on
  screen that it does not.
- Each scene's line (`<Line>`) says what its figure means; keep it to one sentence.

## Checklist

- Every figure matches its source, with the same units, date and rounding.
- Every bar or line is to scale, and its axis says what it measures.
- The source and its date are on screen, readable, while its figures are.
- The music's licence is kept, and any credit it asks for is on screen.
- Watched whole with sound.

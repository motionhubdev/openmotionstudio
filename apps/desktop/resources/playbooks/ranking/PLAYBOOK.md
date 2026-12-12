# A top five

## Brief

A countdown from a table: the items are data in `film.tsx`, sorted by the film, each place below the first told in a
scene of its own, last first, then the winner and the whole board. It suits any ranking of a few items with a number.

- About 20 seconds, 16:9 at 1920 × 1080, 30 fps, for five items.
- Values from a source named on screen, in the source's own units.
- Each item's line one short sentence that says why it is where it is.

## Inputs

- The items, their values, their source and its date: the `RANKING` block at the top of `film.tsx`.
- Each item's line, one short sentence the person agrees with.

## Structure

Each scene's length is in `TIME`.

1. **title** (2.6 s): the ranking's title and what it measures.
2. **place-5 … place-2** (2.6 s each): one place a scene, last first, its disc drawn to scale.
3. **first-place** (3.4 s): the winner.
4. **board** (3.6 s): every item side by side.

## Craft

- Fill `RANKING` at the top of `film.tsx`: its title, what the number is (`measure`, `unit`), its source, and each item
  with its value and a line said about it (`note`). The film sorts the items itself.
- Check each value against the source before anything else.
- The discs are drawn to scale against the largest value.
- The sound effects (`media/effects.mp3`) are timed to five items: after changing the number of items, make the effects
  again.

## Checklist

- Every value matches its source, in the same units, and the source is on screen.
- The discs are drawn to scale, and the order is the source's.
- Every name and line fits its card at the film's size.
- The music's and the effects' licences are kept, and any credit they ask for is on screen.
- Watched whole with sound.

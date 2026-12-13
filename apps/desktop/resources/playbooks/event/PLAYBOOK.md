# An event announcement

## Brief

An announcement made from one block of details at the top of `film.tsx`: the event, its date and place, its programme,
its speakers and how to come. It suits a meetup, a talk, a launch or a workshop.

- About 20 seconds, 16:9 at 1920 × 1080, 30 fps.
- Only the event's real details: nothing of the sample may reach the export.
- Up to six programme items and six speakers.

## Inputs

- The event's details: the `EVENT` block at the top of `film.tsx`, replacing the sample's whole.
- A speaker's or the venue's picture, if the person gives one, in `media/`.

## Structure

`AT` holds each scene's start in seconds.

1. **poster** (0–3.2 s): the event's name and its line.
2. **when** (3.2–6 s): the date and time.
3. **where** (6–8.8 s): the place and room.
4. **programme** (8.8–12.6 s): the programme, item by item.
5. **speakers** (12.6–15.6 s): the speakers' cards.
6. **register** (15.6–20 s): how to come.

## Craft

- Replace every sample in `EVENT` first: the event, date, place, programme and speakers are made up, and example.com is
  a placeholder.
- Take the date, time zone, place and address from the person or the event's own page, and write the date as the
  audience reads dates.
- A speaker's picture is imported from `media/` and needs its owner's permission; without one the card shows initials.
- The sound effects (`media/effects.mp3`) are timed to four programme items and three speakers: after changing either,
  make the effects again.

## Checklist

- No sample text, name or example.com address is left.
- Date, time, time zone, place and the way to register are right, and on screen long enough to read.
- Every speaker's name is spelled as they spell it, and every picture is used with permission.
- The music's and the effects' licences are kept, and any credit they ask for is on screen.
- Watched whole with sound.

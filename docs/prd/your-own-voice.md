# Your own voice

> **Status:** Plan · **Updated:** 2026-12-14

What the Studio offers a person who wants an explainer narrated in their own voice: recorded line by line, cleaned,
cloned once at their own provider to fill what they did not record, beside the AI voices they like; for whom, and why.
How it is built is [your own voice (technical)](../tech/your-own-voice.md).

## Conclusion

A person narrating an explainer can, without leaving the Studio:

- **record** the film's lines with a prompter, a line at a time or in one take, and have each take cut, its pauses
  shortened, its fillers (啊, 额, um) removed and, if they ask, its noise reduced, never touching the original;
- **import** a take recorded elsewhere, matched to the script line by line;
- **clone** their voice once at MiniMax or ElevenLabs, from a sample they read in the Studio, and use the clone like
  any voice, or to **fill** the lines they have not recorded, or whose words changed since;
- keep **My voice**: the voices they use, their recording, their clones and the AI voices they starred, at the top of
  Settings' Voice Services and first in every voice picker;
- export with **AI speech labelled** in the file's metadata, and a visible label if they want one.

The Voice view is made over around each line's source (take, filled, AI, to record), so a long film's narration is a
list of what is done and what is left. The screens are drawn on the
[design canvas](https://claude.ai/artifact/FC2PhfsHLrzid6G6M5LxR5).

## For whom, and why

The person is the positioning's creator ([positioning](positioning.md)) making explainers: a course, a product walk-
through, a channel's episode. Their voice is part of the work: it is how an audience knows them, and a synthetic voice
reads as a stranger's.

What goes wrong today:

- Recording means another tool: record, cut by line, name each clip, then `oms voice --clips` or `--recording` in a
  terminal. The Voice view says a recording film speaks from a recording and offers nothing.
- A changed line means recording again, at a different time, in a different room, which is heard.
- Fillers and long pauses stay unless the person edits audio, which the Studio leaves to other tools.
- A person who likes three AI voices finds them again among hundreds each time, provider by provider.

What they get: their own voice on every line, with the effort of a re-record only where it is worth it, and the clone
where it is not.

## Scenarios

1. **Narrate it myself.** The film is written by the agent. The person opens Voice, chooses My recording, presses
   Record 12 lines, reads each in the prompter, hears the cleaned result, re-records one, exports.
2. **Fix one line.** A week later the agent rewords two lines. They show Words changed; the person presses Fill 2
   lines, hears their clone say them, keeps them, exports. Later, in a quiet room, they record those two again, which
   replaces the fills.
3. **My clone narrates.** The person clones once (90 seconds read in the prompter), then films are narrated by the
   clone like any AI voice, through the agent or Voice N lines.
4. **I recorded already.** A take from a phone or a podcast microphone is imported; the view lists lines read
   otherwise and words said between lines, each a row to record again.
5. **My usual AI voices.** The person stars three AI voices with notes ("product", "kids' course"); the picker and the
   agent offer them first; "use my product voice" is understood.

## What it is made of

### My voice (Settings → Voice Services)

Voice Services (语音服务) keeps its name and opens with **My voice** above the providers.

- **The list**: each voice the person uses, its source as a tag (Recording, Clone, AI voice), its provider and name, a
  note, Hear, Make default (the voice a new project starts with) and Remove. A clone of someone else's voice says
  whose. A clone near MiniMax's expiry says so.
- **Microphone**: the input device, a live level, Measure the room (five seconds of silence for the noise floor), and
  warnings for clipping, a level too low, a room too live.
- **Samples**: the recordings clones were made from, each to hear, save a copy of, or delete (asking first when a
  clone was made from it).
- **Clone a voice** (below).
- **Delete everything about my voice**: every clone at its provider, every sample, the list's clones, saying what stays
  on the person's disk (takes in their projects, copies they saved).

### Cloning

Only the person clones, from Settings; the agent cannot, and nor can `oms`.

1. **Provider**: MiniMax or ElevenLabs, set up with a key (or a link to set one up). Each says what a clone costs and
   what its plan needs (ElevenLabs: a paid plan).
2. **Whose voice**: Mine, or Someone else's, with their name, whose written permission I hold.
3. **Consent**: the statement to tick, which is also the first sentence of the passage to read, so the sample says it.
4. **Sample**: read the passage (30 to 90 seconds) in the prompter, after a room check, or choose a file. The sample is
   checked for length, level and clipping before it is sent.
5. **What leaves the computer**: the sample, to that provider, under the person's account. Clone.
6. **Hear it**: a sentence in the clone (for MiniMax, also what keeps the clone and is when it is charged). Keep it, and
   it joins My voice.

### The Voice view

The view across the workspace (`voice-view.tsx`) is made over:

```
┌ ← Picture   Voice   12 lines · 7 recorded · 2 filled · 1 AI · 2 to record · 1:48   [All|To do|Issues] ┐
├──────────────────────────────────────────────┬─────────────────────────┤
│ Scene 1  0.0–12.4 s           ▷ Play scene   │ 1 Narration             │
│  ▷ Heat moves downhill…     Take 3.2 s  ~~ ⋯ │   [My recording|AI voice]│
│  ▷ unless you push it.      Filled 1.9 s   ⋯ │   recording:me           │
│  ▷ That is a fridge.        To record   ● R  │   fills: my clone        │
│ Scene 2  …                                   │   [Change voice…]        │
│  ▷ …            Read otherwise 62 %  ⚠     ⋯ │ 2 Microphone             │
│                                              │ 3 [● Record 2 lines]     │
│                                              │ 4 Cleaning               │
│                                              │ 5 Findings               │
└──────────────────────────────────────────────┴─────────────────────────┘
```

- **Head**: lines by source and the narration's length; filters All, To do (to record, words changed), Issues (read
  otherwise, cut short, misread).
- **A line**: its state as a tag (Take, Filled, AI, To record, Words changed, Read otherwise, Cut short); on hover
  Record or Record again, Fill with my voice, its takes to choose from, Before / After for its cleaning, ▷ and @. A
  take draws a thin waveform marked where it was cut. Its words are the film's, changed through the agent.
- **The prompter** takes the script's place: the previous line small, the line large, the next small, the level, a
  three-beat count-in; Space keeps and moves on, R takes again, P plays the last take, Backspace discards it, Esc returns
  to the script with the line just taken lit. Whole take switches it to one take of the film, cut by line afterwards.
- **A line opened** (⋯ or Enter): its takes, the one chosen marked; Original / Cleaned over a waveform whose cuts are
  marked by kind (filler, pause, ends), each cut restorable on its own ("that pause was meant"); Record again, Fill,
  @, and Show the raw take in its folder.
- **The side**: (1) Narration: My recording or AI voice, the voice, and for a recording the clone that fills; Change
  voice… opens the picker as a drawer, My voice first with its stars; (2) Microphone, for a recording; (3) one action
  for the source, with its cost: Record N lines, Voice N lines or Fill N lines; (4) Cleaning: Shorten pauses, Remove
  fillers, Reduce noise; (5) Findings: misread words, lines read otherwise, words between lines, fillers removed, each
  opening its line.
- **Keys**: J and K move between lines, Space plays, R records, F fills.
- **Starting**: a film with lines and no voice offers Use my own voice beside the AI voices; choosing it has the agent
  write `voice="recording:me"`.

### The export

An export holding a provider's or a clone's speech carries an AI-content label in its metadata, always; Show an AI
voice label (a corner mark, or a closing card) is in the export dialog, off. A narration wholly the person's recording
carries none.

## Rules the person can rely on

- **The original take is never changed or deleted** by the Studio; cleaning makes a new clip, undone by choosing the
  raw take.
- **Nothing is spoken, transcribed or cloned without being asked**, and each says it may cost money first.
- **A clone is made only by the person**, after the consent statement, and is theirs at their provider; the Studio keeps
  the sample in its own data until they delete it, never in a project.
- **The agent never records, clones or fills on its own**: `voice_lines` fills only with the clone the person chose for
  the film, and the film skill asks before rewording a recorded line.
- **A film plays the same elsewhere**: takes and fills are clips in `voice/`, kept by git; only recording or filling
  more needs this computer's takes or the person's clone.

## Not in this plan

- Cloning at Azure (Personal Voice) or OpenAI (custom voices): their makers approve each customer.
- A voice model running in the Studio; a speech server the person runs is a later provider (ADR 0012).
- Recording in `oms`; cloning from `oms` or by the agent.
- "Recently used" voices; what a person stars is what they mean.
- Editing audio beyond a take's cleaning (multi-track editing stays out, per the positioning).
- Later: recording while the scene plays; a personal pronunciation list given to each new film; Again for an AI line;
  My voice as an entry of Home's rail.

## Measures

Counted anonymously (ADR 0025), each with no name, path or text: `take_recorded` (lines), `voice_cloned` (provider),
`lines_filled` (lines). Success is the share of narrated exports whose narration is the person's own (recorded or
cloned), and how many films with takes also have fills (scenario 2 working).

## Order

1. Record in the Studio, with cleaning and the Voice view's new head, rows, prompter and side.
2. Import a take.
3. My voice, and the picker as a drawer with stars.
4. Clone a voice (MiniMax, ElevenLabs).
5. Fill with my voice.
6. The export's label, once its wording is confirmed against the rules (it may land beside any slice).

## Open

- The label's wording and place under China's labelling measures (GB 45438-2025) and the EU AI Act's Article 50,
  confirmed by someone who knows the law.
- Whether Remove fillers is on by default, after measuring how each transcriber hears fillers in Chinese and English.
- MiniMax's grace period and prices, checked against its documentation when slice 4 is built.

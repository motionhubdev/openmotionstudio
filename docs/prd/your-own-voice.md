# Your own voice

> **Status:** Current · **Updated:** 2026-12-14

What the Studio offers a person who wants an explainer narrated in their own voice: recorded line by line, cleaned,
cloned once at their own provider to fill what they did not record, beside the AI voices they like; for whom, and why.
How it is built is [your own voice (technical)](../tech/your-own-voice.md).

## Conclusion

A person narrating an explainer can, without leaving the Studio:

- **record** the film's lines with a prompter, a line at a time or in one take, and have each take cut, its pauses
  shortened, its fillers (嗯, 呃, um) removed and, if they ask, its noise reduced, never touching the original;
- **import** a recording made elsewhere, matched to the script line by line, or a folder of clips, one a line;
- **clone** their voice once at MiniMax or ElevenLabs, from a sample they read in the Studio, and use the clone like
  any voice, or to **fill** the lines they have not recorded, or whose words changed since;
- keep **My voice**: the voices they use, their recording, their clones and the AI voices they starred, at the top of
  Settings' Voice Services and first in the voice picker and the agent's list;
- export with **AI speech labelled** in the file's metadata.

For a film in the person's own voice, the Voice view is a list of each line's state (take, filled, to record, words
changed, read otherwise), so a long film's narration shows what is done and what is left.

## For whom, and why

The person is the positioning's creator ([positioning](positioning.md)) making explainers: a course, a product walk-
through, a channel's episode. Their voice is part of the work: it is how an audience knows them, and a synthetic voice
reads as a stranger's.

What went wrong before:

- Recording meant another tool: record, cut by line, name each clip, then `oms voice --clips` or `--recording` in a
  terminal. The Voice view said a recording film speaks from a recording and offered nothing.
- A changed line meant recording again, at a different time, in a different room, which is heard.
- Fillers and long pauses stayed unless the person edited audio, which the Studio leaves to other tools.
- A person who likes three AI voices found them again among hundreds each time, provider by provider.

What they get: their own voice on every line, with the effort of a re-record only where it is worth it, and the clone
where it is not.

## Scenarios

1. **Narrate it myself.** The film is written by the agent. The person opens Voice, chooses Use my own voice, presses
   Record 12 lines, reads each in the prompter, hears the cleaned result, records one again, exports.
2. **Fix one line.** A week later the agent rewords two lines. They show Words changed; the person presses Fill 2
   lines, hears their clone say them, exports. Later, in a quiet room, they record those two again, which replaces the
   fills.
3. **My clone narrates.** The person clones once (about a minute read in Settings), then films are narrated by the
   clone like any AI voice, through the agent or Voice N lines.
4. **I recorded already.** A take from a phone or a podcast microphone is imported; the view lists lines read
   otherwise, lines not heard, and words said between lines, each line a row to record again.
5. **My usual AI voices.** The person stars three AI voices with notes ("product", "kids' course"); the picker and the
   agent offer them first; "use my product voice" is understood.

## What it is made of

### My voice (Settings → Voice Services)

Voice Services (语音服务) keeps its name and opens with **My voice** above the providers.

- **The list**: each voice the person keeps, its source as a tag (Recording, Clone, AI voice), its provider, a note,
  Hear, Make default (the voice a film with none is offered first) and Remove, or Forget for a clone its provider still
  holds. A recording joins with its first take; an AI voice when it is starred in a provider's list or the picker; a
  clone when it is made. A clone of someone else's voice says whose. A MiniMax clone that has not spoken says by when
  to hear it before MiniMax drops it; one past that says it is no longer at its provider.
- **Clone a voice** (below), **Samples**: the recordings clones were made from, each to hear, save a copy of, or delete
  (asking first when a clone was made from it), and **Delete everything about my voice**: every clone forgotten at its
  provider, every sample deleted, saying first what stays on the person's disk (the takes in their projects, their
  clips, copies they saved).
- **Microphone**: the input device, Measure the room (five seconds of silence for the noise floor), and what to do
  about a microphone that gives nothing, a noisy room or a sound heard while measuring.

### Cloning

Only the person clones, from Settings; the agent cannot, and nor can `oms`.

1. **Where to clone it**: MiniMax or ElevenLabs, among the providers set up with a key. Each says what a clone costs
   and what its plan needs (MiniMax: charged at its first speech, dropped unless it speaks within 7 days; ElevenLabs: a
   paid plan).
2. **Whose voice**: Mine, or Someone else's, whose written permission I hold, with their name; and the consent
   statement to tick, which is also the first sentence of the passage, so the sample says it (someone else's opens with
   their own consent, in their voice).
3. **The sample**: read the passage (about a minute) with the level shown, or choose a file. The sample is checked for
   length (10 seconds to 5 minutes), level and clipping before it is kept.
4. **What leaves this computer**: the sample, to that provider, under the person's account; its name there, and
   whether the provider reduces its noise. Clone.
5. **Hear it**: a sentence in the clone (for MiniMax, also what keeps the clone and is when it is charged). The clone
   is in My voice from the moment it is made; Forget it deletes it at the provider.

### The Voice view

For a film whose voice is the person's recording, the view across the workspace (`voice-view.tsx`) shows:

- **Head**: the number of lines, how many are recorded and how many are left, and the narration's length; filters All,
  To do (to record, words changed) and Issues (read otherwise, words changed).
- **A line**: ▷ to play it in the film, its words, its state as a tag (Take, Filled, To record, Words changed, Read
  otherwise) and length, its takes (⋯), Record or Stop, and @ to ask the agent about it. Its words are the film's,
  changed through the agent.
- **A line opened** (⋯ or Enter): a waveform of the chosen take marked where the cleaning cut it; each cut by kind
  (filler, pause) to put back on its own ("that pause was meant") or cut again; each take to hear as Original, the
  chosen one also as Cleaned, to use, to show in its folder, or to drop (its file stays). A take read otherwise says
  what was heard.
- **The prompter** takes the script's place: the previous line small, the line large, the next small, the level, a
  three-beat count-in. A line at a time: Space keeps the take and moves on, R takes the line again, P plays the last
  take, Backspace drops it and goes back, Esc returns to the script. Whole take: one recording of the lines in turn,
  Space marking where each ends; the Studio cuts it by those marks into each line's take.
- **The side**: the film's voice; Microphone; Record N lines (the lines to do); Fill with your clone (Fill N lines, for
  the lines to do and those filled, with a choice of clone when there are several); Made elsewhere (Import a recording,
  Import clips); Cleaning (Shorten long pauses, Remove fillers, Reduce noise, each cutting every take again from its
  raw file); Findings (lines read otherwise or reworded, each opening its line, and the fillers cut).
- **Keys**: J and K move between lines, Enter opens one, R records the line chosen or stops its take, Esc drops a take
  being recorded, then closes a line opened, then leaves the view; Space plays the film.
- **Starting**: a film with lines and no voice offers Use my own voice beside the AI voices, first when My voice's
  default is the recording; choosing it has the agent write `voice="recording:me"`. For a film in an AI voice the side
  offers the voice picker, My voice first with its stars.

### The export

An export holding a provider's or a clone's speech carries an AI-content label in its metadata, always: a comment
naming the services and the implicit label of China's GB 45438-2025. A narration wholly the person's recording carries
none. Nothing is drawn on the picture: there is no visible label.

## Rules the person can rely on

- **The original take is never changed or deleted** by the Studio; cleaning makes a new clip, and a cut can be put
  back.
- **Nothing is spoken, transcribed or cloned without being asked**, and each says it may cost money first.
- **A clone is made only by the person**, after the consent statement, and is theirs at their provider; the Studio keeps
  the sample in its own data until they delete it, never in a project.
- **The agent never records or clones, and never fills over a recording**: `voice_lines` fills only lines with no take
  of their words, with the clone the person chose for the film, and the film skill asks before rewording a recorded
  line.
- **A film plays the same elsewhere**: takes and fills are clips in `voice/`, kept by git; only recording or filling
  more needs this computer's takes or the person's clone.

## Not built

- A visible AI voice label (a corner mark, or a closing card) and a watermark: deferred until the standards that ask
  for them are settled and enforced, and added then.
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

## Open

- Whether Remove fillers stays on by default, after measuring how each transcriber hears fillers in Chinese and English
  on a dozen takes marked by hand (M0 0a, which needs those recordings and the providers' keys).
- The label's wording and place under China's labelling measures (GB 45438-2025) and the EU AI Act's Article 50,
  confirmed by someone who knows the law (M0 0b): who the "service provider" is for a tool driven with the person's own
  key, whether a clone of their own voice is a "deep fake" asking for a visible disclosure, and the producer field.
- The visible AI voice label and a watermark, once the standards that ask for them are settled and enforced.
- Checked by hand, still to do: the microphone's first ask on a signed macOS build; a real clone at MiniMax and at
  ElevenLabs; importing a phone's recording with a real transcriber key.
- **A clone deleted at its provider is not noticed.** `CloneRecord.gone` is never set: a clone deleted in the provider's
  own console, or dropped by it, shows as kept until its expiry passes, and speaking it fails with the provider's error.
  Marking it on that error is the next step.

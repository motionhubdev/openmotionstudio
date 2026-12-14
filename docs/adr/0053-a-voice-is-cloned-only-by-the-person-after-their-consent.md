# 53. A voice is cloned only by the person, at their own provider, after their consent

> **Status:** Accepted · **Date:** 2026-12-14

Who may clone a voice in the Studio, where the clone is made, what the person agrees to first and what the Studio keeps
of it ([your own voice](../tech/your-own-voice.md)).

## Context

A person who narrates in their own voice wants the lines they did not record said in that voice. A clone of a voice is
also the easiest way to put words in someone's mouth. [ADR 0012](0012-a-narration-speaks-through-the-persons-own-voice-provider.md)
has every narration speak through a provider the person set up with their own key; a clone has to fit that, and has to
leave a record that the voice's owner agreed.

## Decision

This extends ADR 0012: a clone is one more voice at the person's own provider; the rest of 0012 stands.

- **Only the person clones, only in Settings** (Voice Services, Clone a voice). No agent tool, no `oms` command and no
  project can clone, and the agent's `list_voices` offers a clone only once it is in My voice.
- **At their own provider, under their account.** A voice plugin with the capability `clone` (MiniMax, ElevenLabs)
  makes it; its manifest says what a clone costs and what a plan needs (`cloning`), shown before the person chooses. No
  voice model runs in the Studio.
- **After a consent the main process checks.** The person ticks the Studio's statement (their own voice, or someone
  else's whose written permission they hold, by name), and the sample is read opening with it (said by the voice's
  owner). `cloneVoice` refuses a call whose consent was not given or whose text is not that statement, in English or
  Chinese; the text and the time are kept with the clone in `settings.json`'s `myVoices`.
- **The sample stays in the app's data, never in a project**: `userData/my-voice/<sha256>.<ext>`, listed in
  `samples.json`, checked for length (10 s to 5 min), level and clipping before it is kept. It leaves the computer only
  in `cloneVoice`, as MP3, to the provider chosen, and is deleted only by the person (a sample a clone was made from
  after they confirm).
- **A clone is forgotten at its provider**, never just dropped from the list while the provider holds it; Delete
  everything about my voice forgets every clone and deletes every sample, and says what stays on the computer.
- `voice_cloned` (the provider's plugin id) joins the anonymous events of [ADR 0025](0025-the-studio-counts-anonymous-usage-unless-turned-off.md).

## Consequences

- The Studio cannot know that a clone of "someone else's" voice really had their permission: it records what the person
  stated and has the owner say it in the sample, which is what the providers themselves ask for.
- A clone costs money at the provider (MiniMax charges at its first speech and drops one unused for 7 days; ElevenLabs
  needs a paid plan); the Studio says so before cloning and warns of a clone that has not spoken.
- A sample kept in userData is outside every project and every git repository; a person who wants it elsewhere saves a
  copy.

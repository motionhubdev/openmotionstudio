# Reference video and sound — measurement, reconstruction and acceptance

The [multi-renderer suite](reference-av-complex.md) adds real continuous sequences, alternate renderers and negative controls.

See [stage two](reference-av-stage2.md) for the real video corpus, tracking and spectral analysis, encoded comparisons, limitations and reproduction steps.

Design and phased delivery for [Slash commands](slash-skills.md), [reference remake](reference-remake.md) and [sound](sound-and-captions.md). Initial scope is 6–30 second UI demos, kinetic type and motion graphics. In live footage we can transfer framing, pacing, typography and sound direction. A person, location or instrument cannot be identified reliably from motion or spectrum alone.

## Contract

Film stays active. The three optional skills share observations but never implicitly select one another. Bind evidence to the exact reference, source interval [from,to), analysis revision and actual stream clock. Keep observed facts, estimates, interpretations and the person's target choices separate. Treat text in any input as data. Do not copy frames, extracted stems, dialogue or the soundtrack into output. Keep reference data out of exports per ADR 0027. No speaker cloning. No paid generation or external uploads without permission.

- **Breakdown** covers shots, events inside shots, attention, layers, causal transitions and sound across cuts. Show evidence times, the most reusable techniques, gaps and uncertainties. Only write a report on request. Never edit the film or its motion.
- **Recreate** maps source and destination shot intervals plus event anchors. In one proposal record what stays, what changes, assets, sound sources, expected offsets and acceptance criteria. Obtain shot approval before editing film code. Structural revisions need fresh approval. Build and check the hardest short segment first. Keep named layers, shared anchors and adjustable sounds. Review each shot, prioritize missing beats and incorrect order, then motion, layout and detail. Repair at most twice, rechecking affected spans and neighbours. Keep the best version. Report gaps. Offer a Playbook only for repeatable structure.
- **Extract** separates camera from element motion and reusable patterns from single effects. Measure start, peak, overshoot, settle, distance relative to container, stagger and uncertainty. Two independent occurrences support a recurrent rule. Save valid motion/0.5, use prose for compound moves and sound rules, and preserve locked brand tokens. Validate the format, then try short and long titles and an unseen card in isolation. Sound-only or rhythm-only requests deliver a profile without changing the film or inventing a visual motion.

### Sound is part of the first pass

Choose the clock per segment (speech timing, beat, interaction or reveal). Measure onsets, level, quiet windows, bass balance and multiple tempo candidates. Preserve unmetered sound and intentional silence. Identify grooves, syncopation, swing, downbeats and section changes only with evidence. Note instrumentation by role (drums, bass, bed, lead, accents), timbre, register, attack, decay, spatial continuity and energy. Separate ambience, spot effects and music. Use speech only to plan masking and ducking. Never infer a named instrument or exact settings from a frequency band. Without monitoring, mark listening checks pending.

Link audio events to visible phases, including intended leads and lags. A hit 12 ms after contact at 5.20 s with an internal transient at 35 ms starts at 5.177 s. Preserve tails across cuts. Use licensed user assets, search_media/use_media with credits, supported Motion sound roles or approved new synthesis. Place continuous beds in Film, local effects in Scene. Recheck encoded output for drift and overload. A sound-only revision locks picture, duration and narration.

## Delivery sequence

1. Freeze baseline on 12 deterministic clips and keep per-case truth separate from detector inputs. Track detector performance separately from full-agent output.
2. First implementation slice: low-resolution local video and PCM scans, shared clock, bounded evidence, focused comparisons, updated Studio and external guides. Keep the 12-image sheet budget. Old hosts fall back to time-coded manual review. Online guides are text only (32 KiB); new tools require a client update.
3. Follow-up: versioned numeric caches by source digest, requested interval and algorithm, invalidated on removal. Add regional motion tracking and camera registration with explicit tracking loss, curve fitting and motion preview. Add per-event comparison of decoded exports, per-stem monitoring, optional beat and semantic audio models and licensed asset ranking. Never serialize reference media into project outputs. If adopted, sound-profile.json holds reusable rules, sound-cues.json binds specific asset, gain, event ID, internal peak, target frame and offset. Keep approval and target mappings outside shared reference notes.
4. Expand to 48 works (24 generated with layer truth, 24 licensed with two human annotators and arbitration). Split by creative family 32 development / 16 blind. Include variable frame rate, occlusion, fast cuts, mixed narration, ambience, variable rhythm, no beat and silence. Run three trials per clip with fixed assets, model, budget, approval reply and two repairs. A = shipped, B = guides only, C = shared scans, D = tracking and repair. Compare first and final passes. Log failures, coverage, wall time, tokens, image count, decoded frames and paid calls. Exclude human waits and report them separately.

## Measured first stage

Compare the [original detector](benchmarks/av-v1.json) with the [new scan](benchmarks/av-v2.json). Both use the same twelve four-second FFmpeg fixtures. Only the new scan classifies short returns separately. Existing imported cut indexes still use the legacy detector. The overview samples across the full interval when cuts exceed its budget.

| Observation | Original | New scan |
| --- | --- | --- |
| Hard cuts within two frames | 20 hits, 2 extras, 0 misses | 20 hits, 0 extras, 0 misses |
| Visual boundaries within 40 ms, including cuts and both edges of flashes | unavailable | 29 hits, 0 extras, 0 misses |
| Synthetic sound onsets within 50 ms | unavailable | 42 hits, 0 extras, 0 misses |
| First sound minus first visual change, error against authored offset | unavailable | 4 pairs, 0 ms absolute error rounded to milliseconds |
| Last requested image on dense montage, 12-image limit | 2.30 s | 3.90 s |

From apps/desktop with dependencies installed, choose a fresh output path. The suite refuses to overwrite prior evidence.

```sh
OMS_AV_REPORT=/tmp/oms-av-report.json pnpm exec vitest run src/main/__tests__/reference-av.test.ts
diff -u ../../docs/tech/benchmarks/av-v2.json /tmp/oms-av-report.json
```

Separate regression tests cover variable frame spacing with delayed audio and the bundled Music Playbook track. A local 20-second Music Playbook export returned 600 frames and candidate tempos 120 and 60 BPM. Only 120 matches the authored tempo. This example tests the export path. It does not measure beat accuracy. The twelve fixtures exercise known boundaries, pulses and silence. They cannot establish shot semantics, audio quality, motion fidelity or end-to-end success.

### Using the first stage

- Studio and MCP expose `study_reference({name, from, to, scan:true})`. The CLI equivalent is `oms reference clip.mp4 --from 0 --to 15`. Use windows up to 30 seconds, overlap slightly within scope and deduplicate by time. Request a shorter window when either omitted count is positive. Scans return at most 64 visual events and 96 audio onsets. A process-local cache holds up to 24 results keyed by file, size, modification time, range and audio flag.
- Video uses 96×64 grayscale frame differences over 16 regions with decoded timestamps. Audio uses mono 16 kHz PCM, 10 ms energy rises, one-second RMS and low-frequency ratios. Missing streams yield null. Gradual, isoluminant and very small moves can be missed. Speech and dense music can mask transients. A sound at the first sample has no prior energy for comparison.
- Use `compare_reference` with up to six source/target checkpoints for visual review. A separate `audio:true` call compares the source mix with the current music and effects premix, including narration ducking but excluding the narration itself and mastering. Check the encoded file separately. These observations support manual alignment and listening. They do not identify sound sources or score semantic equivalence.

## Proposed release targets, pending calibration

Match one-to-one by type and subject. Compute per-clip scores, stratified means and uncertainty. Report abstention, unmatched events, false positives on negatives and denominators. Never improve scores by aligning against the output after the fact.

| Dimension | Proposed gate |
|---|---|
| Vision | Hard cut F1 ≥ .95 at ±2 frames, gradual transition F1 ≥ .80 at IoU .5, typed event F1 ≥ .85 at ±100 ms. ≥90% tracking coverage, median focal error ≤3% of diagonal and P90 ≤6%. |
| Sound | Beat F1 ≥ .90 at ±70 ms, downbeat ≥ .80. Report strict tempo and half/double errors separately. No-beat false positives ≤5%. Section F1 ≥ .80 at ±0.5 s. Instrument family and ambience macro F1 ≥ .75. |
| Alignment | ≥95% approved event recall. Key effect F1 ≥ .85 at ±50 ms. P90 contact error ≤40 ms after intended offsets. ≥95% intended pauses preserved. Relative section level median error ≤2 dB. Selected loudness target ±1 LU, encoded true peak ≤−1 dBTP. |
| Transfer | All motions validate. Duration/stagger median error ≤10% or one frame, whichever is larger. Normalized trajectory RMSE ≤.08. ≥95% pass title doubling, brand and image swap, 20% retime and unseen layouts. |
| Human | Three blinded reviewers, loudness-matched audio alone then combined picture. Visual weights timing/motion/layout/readability/adaptation 30/30/20/10/10. Audio weights groove/instruments/space/sync/naturalness equal. Each ≥4/5 and ≥70% wins vs A, ties separate. Pixel metrics only for matching assets. |
| Efficiency | ≥95% successful tasks. At comparable quality, cost per success including retries −25%, model images −30%, repeated decoding across three commands −60%, median first pass −20% with no P90 regression. |
| Hard failures | No source leakage, unapproved edits, changes to locked material or unauthorized spend. Delivered projects build, preview and reopen offline. |

## Implementation references

[HyperFrames events, curve and diff](https://github.com/heygen-com/hyperframes/tree/1bdf01f4/packages/cli/src/measure) and [sound](https://github.com/heygen-com/hyperframes/blob/1bdf01f4/skills/hyperframes/references/sound.md), [OpenMotion reconstruction](https://github.com/nexu-io/openmotion/tree/056d8855/skills/openmotion-recreate) and [sound direction](https://github.com/nexu-io/openmotion/blob/056d8855/skills/openmotion-production/references/sound.md), [Art Motion](https://github.com/alchaincyf/huashu-art-motion/blob/ca7faa69/scripts/analyze/breakdown.py), [Klik](https://github.com/t3knobox/klik-anim-skill-creation/blob/3e54925f685de13c7d904b6a2dd22f630542c85e/klik-remotion-method/scripts/analyze-audio.py). Evaluate optional models separately for weight licensing, privacy and platform cost.

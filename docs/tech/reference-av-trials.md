# Reference trials in Skills 2.3

## Method

The [previous test](reference-av-commercial.md) remains frozen. Reuse its four anonymized files and add a separate product test from the [Apple AirPods Pro 3 film](https://www.apple.com/airpods-pro/) at 34–40 seconds, 30 fps. This film is new to the reconstruction agents. It was selected by the evaluator, who saw the reference. A different brand is confirmed. Production studio attribution is unknown. The three new probes measure luma below 160, positive green minus red and vertical contrast. The source hash in holdout.json is for the local MP4 remux, not the HLS playlist. The public unencrypted master used the 1280x720h_avc_vid and Main_Audio_aud renditions. In each rendition concatenate its initialization and media segments in order and mux with FFmpeg 7.1.5 using video first, audio second and -c copy. Keep source material local.

The trial repeats the independent agent protocol with five fresh contexts on the same machine. Isolation is by instruction. Only the assigned video, skill packages, executable OMS wrapper and system tools were allowed. Agents received a common instruction to inspect the detailed scan, use original forms, fictitious branding and independent synthesis, try two actual alternatives at three or more matching poses, select a mechanism, repair a weakness and verify additional poses. The operator specified --strength 1 --micro 1 but left rendering decisions to the agents. Agents could see local trial errors, not the benchmark probes, prior outputs, scores or source projects. Submit one editable 640×360, 24 fps project with dry.wav, synth.py, report.json, trial.json and shot notes. Render centrally and score the first submissions without creative intervention. With one run each, changes in implementation and operator choices confound changes in the skills.

## Tools

- The detailed scan fits translation plus small rotation and expansion by least squares over matched blocks. It reports median residual, radial estimates by center distance, horizontal/vertical contrast and luma-weighted RMS radius. Coordinates are normalized. At least six blocks with positional variance ≥ .015 are required. Relative motion is measured across sampled frames and resets on large changes. Independent objects can dominate. Neither true depth, vanishing points nor camera calibration is recovered.
- Use `oms reference compare ref.mp4 A B --at 0.1,0.5,0.9` with clips or directories of numbered PNGs. The score averages absolute RGB, neighboring contrast and signed temporal difference errors at 96×54 with weights .5/.2/.3. Values are normalized by 255. A reversed change can exceed one. Studio uses the same calculation on aspect-fitted paired JPEG cells with compare_reference detail enabled. Keep trials on the same host. The smallest loss on selected frames can still miss a turn, collision or flash.
- The scan also emits audio.micro in complete 20 ms blocks. Opt-in shaping applies smoothed bounded gain to a separately synthesized score after coarse spectral correction. The ablation uses identical dry scores at full strength with micro disabled and enabled, measured before AAC. This tests envelope transfer. It cannot establish musical or perceptual similarity.
- In addition to all original gates, require correlation ≥ .50 for differences in log RMS at 20 ms and F1 ≥ .50 for local RMS rises ≥3 dB reaching −45 dBFS. Use local peaks within ±40 ms and one-to-one chronological matching at ±40 ms. No measurable events means insufficient evidence. Silence and voice-heavy references need separate treatment. One-second cyclic audio slips must fail the correlation test.

## Reproduce

Use a new output directory. Prepare MEDIA as in the prior trial, with airpods.mp4 added. Run from the repository root. PREVIOUS holds the four original numbered exports. Keep projects and source media outside git.

```sh
B=scripts/av-bench/commercial
python3 "$B/prepare.py" "$MEDIA" "$TASKS" "$CLI" --holdout
# After independent submissions
for i in 1 2 3 4 5; do
  "$CLI" render "$TASKS/$i/film" --out "$RENDERS/$i.mp4"
  apps/desktop/node_modules/.bin/motionhub check "$TASKS/$i"/film/motions/*/MOTION.md --format-only
done
python3 "$B/test_retest.py"
python3 "$B/retest.py" "$TASKS" "$RENDERS" "$PREVIOUS" > "$D/results.json"
python3 "$B/retest.py" review "$D/results.json" --strict
```

The report review command also works directly with docs/tech/benchmarks/commercial-trials.json.

## Findings

[Per-film measurements](benchmarks/commercial-trials.json) and [one-second diagnostics](benchmarks/commercial-windows.json) use the decoded individual exports. All five projects rendered through OMS with software Chromium and passed Motion format checks. The primary comparison runs 41 seconds with the new film last. All self comparisons passed and all one-second audio slips failed the attack test. Strict review returns 1 because two visual failures remain.

| Case | Selected implementation | Trial A / B loss | Layout r | Motion r | Outcome |
|---|---|---:|---:|---:|---|
| Amazon | Custom GLSL on Three.js, displaced glass | .1937 / .1918 | .769 | .605 | Pass |
| Build | CPU 3D rasterization, perspective and depth buffer | .1765 / .1753 | .525 | .629 | Layout and vertical contrast |
| F7 | Projected geometry and tight light diffusion | .1267 / .1392 | .787 | .703 | Pass |
| Fios | Canvas perspective projection and masks | .1837 / .1760 | .665 | .495 | Radial motion |
| AirPods | Three.js geometry with longer focal length | .0226 / .0223 | .863 | .812 | Pass |

The variants tested specific parameters or mechanisms within a chosen renderer. They did not compare every rendering backend. Amazon repaired checkpoint loss to .1735. Its previous Canvas submission still had higher motion correlation. Build improved horizontal edge correlation from .660 to .933 and lowered vertical edge correlation from .629 to .551. F7 corrected highlight spread from .607 to .785. AirPods preserves the green field and silhouette transitions with simplified surfaces. These are substitute designs.

Under the existing gates, common cases improved from 1/4 to 2/4. Under the new gates, applying the identical review to both generations yields 0/4 and 2/4. The holdout passed separately. Scores are from a single run per case.

### Regressions

Run `python3 scripts/av-bench/commercial/diagnose.py "$TASKS" "$PREVIOUS" "$RENDERS"`. Each array starts at clip time zero. Build has its highest new spatial error at 4–5 s (.189 vs .146) and highest vertical contrast error at 7–8 s. Inspect the roof silhouette, camera height and stacked rib spacing separately.

Fios radial correlation dropped from .686 to .259. At 5–6 s (70–71 s in the original) mean absolute apparent scale-step error increased from 3.0 to 6.5 percentage points. The agent tested 6.04, 8 and 9.67 s, missing most of the title rush. Six paired poses show an oversized soft title and an early cluster of gold objects. The centered zoom probe also responds to lettering. This does not isolate physical camera speed. For a follow-up, test the transition first, then check separate background and glyph tracks with a disjoint validation pose.

### Audio

| Film | Same dry score, attack r coarse → fine | Encoded attack r | Encoded event F1 | Spectral centroid r |
|---|---:|---:|---:|---:|
| Amazon | .719 → .993 | .994 | .957 | .527 |
| Build | .490 → .985 | .985 | .909 | .667 |
| F7 | .082 → .969 | .968 | .875 | .745 |
| Fios | .140 → .987 | .987 | .848 | .649 |
| AirPods | .307 → .987 | .986 | .917 | .493 |

High attack scores are expected when the shaping tool is given the same 20 ms envelope that the evaluator measures. The independent spectral centroid diagnostics show less agreement. A level rise can come from any instrument. No stem or listening evaluation was performed.

### Post-trial change

After freezing all five submissions, the detailed scan gained video.dynamics.brackets. It ranks peak changes, suppresses neighbors within half a second and returns up to three before/peak/after tuples. The revised guides request transition coverage even when agents choose other trial frames. Running the scan again on Fios selected 5.000, 5.125 and 5.333 s first. This verifies detection only. The scores above predate the change and no submission was edited or rescored to claim an improvement.

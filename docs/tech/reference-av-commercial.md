# Commercial reference trial

See the [2.3 trial and holdout](reference-av-trials.md) for the follow-up measurements.
This extends the [independent OMS trial](reference-av-autonomous.md) to commissioned work from outside OMS. All four films are by Panoply. This tests subject diversity within one studio. Each row uses a single attempt. The references and diagnostics are development material. No access to camera data, production scenes or stems is assumed.

| Official case | Original seconds | Reel seconds | What to inspect |
|---|---:|---:|---|
| [Amazon Original](https://panoply.co.uk/cases/amazon-original) | 0–5 | 0–5 | Magnification across moving glass seams, highlights, cold flash and title resolve |
| [Graphite Build](https://panoply.co.uk/cases/build) | 5–15 | 5–15 | Perspective, articulated facades, changing occlusion and shadows |
| [OPPO F7](https://panoply.co.uk/cases/f7) | 11–21 | 15–25 | Luminous tunnel, rigid device rotation, thin bright rim, depth through particles |
| [Verizon Fios On Demand](https://panoply.co.uk/cases/fios-on-demand) | 65–75 | 25–35 | Backward travel, landscape portal, passing lettering and particle burst |

## Protocol

Source URLs, file hashes, half-open intervals and probe names are in [cases.json](../../scripts/av-bench/commercial/cases.json). Keep media local to evaluation. Obtain the WebM files under the appropriate permissions and save them as ID.webm in MEDIA. Public viewing does not grant republication rights. The reference for scoring is the exact anonymized encode handed to each agent. Removing metadata leaves visible branding intact.

Use the skills and CLI at 7f37b3c. Supply an executable wrapper CLI pointing at the built OMS CLI and Chromium, accessible from any directory. Run from repository root with Python 3, NumPy, FFmpeg and ffprobe.

```sh
B=scripts/av-bench/commercial
python3 "$B/prepare.py" "$MEDIA" "$TASKS" "$CLI"
python3 "$B/evaluate.py" "$TASKS" > "$D/controls.json"
```

Give each fresh agent one numbered directory with no conversation history. The restriction to that directory was by instruction on a shared machine. There was no OS-level isolation. The only creative input was the local video. Use the three slash skills, run the detailed reference analysis and inspect dense frame sheets. Choose rendering techniques independently. Match the physical cues, camera and exact timing with original forms and substitute branding. No extracted imagery, samples, traced art, voice imitation, third-party assets or external calls. Create editable film/film.tsx, MOTION.md, shot notes and local synthesized music and effects. Keep dry.wav, synthesis code and the analysis report. The skill's envelope shaper is allowed. Target 640×360 at 24 fps. Still tests are allowed before submission. Withhold scores until all submissions are frozen.

The supplemental fifth run repeats the first input from scratch with a custom GLSL fragment shader required. It has an independent soundtrack and art direction. It is outside the four autonomous cases and cannot establish a causal renderer advantage.

```sh
mkdir -p "$D/render"
for i in 1 2 3 4; do
  "$CLI" render "$TASKS/$i/film" --out "$D/render/$i.mp4"
  apps/desktop/node_modules/.bin/motionhub check "$TASKS/$i"/film/motions/*/MOTION.md --format-only
done
# Omit the last argument if the separate shader experiment was not performed.
python3 "$B/evaluate.py" "$TASKS" "$D/render" "$D/render/extra.mp4" > "$D/results.json"
python3 "$B/evaluate.py" review "$D/results.json" --strict
python3 scripts/av-bench/complex/join.py "$D/render" "$D/reel.mp4" "$B/cases.json"
```

## Interpretation

Scores measure decoded submissions before delivery encoding. Each of the three listed probes must reach Pearson r ≥ .70. The shared gates require centered layout r ≥ .60 with grid MAE ≤ .15, local activity r ≥ .45 with amplitude ratio .4–2.5, loudness envelope r ≥ .60 with MAE ≤ 6 dB and four-band distance ≤ .35. Strict mode fails if any autonomous case misses any gate. Review mode checks self, frozen, muted, one-second cyclic audio slip and one-second cyclic audiovisual delay. Video is sampled at 12 Hz and 160×90. Audio uses mono 16 kHz with 100 ms windows.

- Amazon measures variation across column means, fraction above luma 205 and positive blue minus red.
- Build measures mean horizontal and vertical absolute differences and fraction below luma 45.
- F7 measures warm highlight area, RMS distance from center weighted by brightness above 80 and horizontal contrast.
- Fios measures central brightness, signed apparent zoom and saturated red area. At each interval a center-scale search over ±16% minimizes luma error on an inner crop. Pans, wipes, independent objects and cuts can confound this proxy. It does not recover camera extrinsics.
- The dry synthesis comparison excludes video. Extra diagnostics correlate changes in log RMS and spectral centroid over 20 ms blocks. These are ungated. Coarse envelope and band matching can conceal incorrect instruments, reverb, attacks or rhythm. Listening and visual review remain necessary.

## First submissions

[Raw measurements and controls](benchmarks/commercial.json). All five films rendered through OMS Chromium on SwiftShader and all five Motion definitions passed motionhub format checks. Source review found procedural graphics with local WAV cues. The primary reel contains 840 frames. Each of the four self-comparisons passed, and all 16 negative controls failed their intended channel. The strict command exits 1 as expected for the results below.

| Film | Implementation | Layout r / MAE | Activity r / ratio | Probes in manifest order | Failed gates |
|---|---|---|---|---|---|
| Amazon | Canvas column refraction | .770 / .088 | .671 / .877 | .930 / .817 / .965 | None |
| Build | Three.js perspective mesh scene and shadow maps | .543 / .142 | .510 / .656 | .660 / .629 / .886 | Layout and both edge axes |
| F7 | Canvas solid slices and projected particles | .775 / .090 | .735 / .986 | .884 / .607 / .965 | Brightness spread |
| Fios | Canvas layered projection and masks | .784 / .071 | .454 / 1.366 | .879 / .686 / .951 | Radial movement |
| Amazon control | Three.js custom GLSL fragment shader | .653 / .103 | .515 / 1.233 | .848 / .691 / .939 | Flash area |

Visual spot checks show a thinner glow in the Canvas opener and a narrower flare in the GLSL control. Build has actual geometric depth but fewer facade divisions and a different roof silhouette. F7 captures device framing while the lit tunnel converges differently and the rim loses detail. Fios retains the bridge-to-theater transition but simplifies the foliage and flattens the spread of the ball crowd. Real 3D implementation was verified in Build only among the autonomous submissions. No autonomous submission chose a custom fragment shader.

| Film | Level r dry → final | MAE dB dry → final | Band distance dry → final | Final attack / centroid r |
|---|---:|---:|---:|---:|
| Amazon | .851 → .987 | 3.09 → .64 | .151 → .058 | .563 / .552 |
| Build | .189 → .977 | 9.72 → 1.82 | .306 → .101 | .364 / .652 |
| F7 | .911 → .987 | 2.17 → .57 | .198 → .042 | .123 / .774 |
| Fios | .830 → .990 | 4.72 → .36 | .253 → .086 | .288 / .676 |
| Amazon control | — → .987 | — → .58 | — → .042 | .753 / .644 |

The audio comparison includes envelope shaping and export encoding. Build benefited most on level error. Fios attack correlation fell from .350 to .288. No listening panel was run. Passing the broad audio gates provides little evidence for perceptually matched sound design.

Prioritize fitted perspective and projected silhouette checks per shot, signed flow across portal transitions, and tracking the area and radius of specular highlights before selecting a renderer. For sound, separate transients from sustained textures before shaping. Validate those changes on unseen work from other studios with paired renderer trials, shared audio and multiple seeds.

# Real multi-renderer reconstruction benchmark

The [independent agent trial](reference-av-autonomous.md) uses the same inputs and acceptance gates.

This suite extends [stage two](reference-av-stage2.md) with four complete, continuous sequences. Each reference has two editable OMS implementations. All numbers come from decoded exports. The reference timing, regions and design adaptations were authored after inspecting these works. This is a development set. Some footage overlaps the earlier scanning corpus. Do not report these results as blind performance, autonomous agent results or evidence of renderer speed.

## Reference and assignment

Use a local OMS website checkout at `ccdc97661b7723ebe3aa7cd9e567a3904c93bf52`. [The manifest](../../scripts/av-bench/complex/cases.json) pins source hashes, intervals and manual checks. Intervals are half open, in seconds. Source editing techniques do not have to match the tested renderers.

| Output | Reference interval | Route A | Route B | Independent measurements |
| --- | --- | --- | --- | --- |
| 0–16 | Moon Phases 60–76 | SVG terminator | Three.js spheres and directional lighting | Illuminated fraction and angular position on both axes |
| 16–36 | UTMB 38–58 | SVG line segments | Canvas 2D segments with glow | Spread of the orange route, inset brightness and internal motion |
| 36–50 | Let It Move 56–70 | Canvas 2D particles | WebGL fragment shader | Hot arms outside the nucleus, core light and vertical extent |
| 50–60 | Studio Loop EN 6–16 | HTML/CSS | SVG display list | Editor area, bright card coverage and central type contrast |

The terrain inset is newly modeled, animated and rendered in Blender Cycles, then decoded by OMS Video on both paths. The galaxy finale uses shared SVG tiles. Both projects use the same newly synthesized score with coarse level and onset evidence from the source. Decoded audio hashes match. This trial does not reconstruct voices. The audio gates evaluate the complete mix, so a missing voice can affect the score. Reference frames, soundtrack samples and on-screen copy are not project assets.

## Results and acceptance

[Raw results including controls](benchmarks/complex.json). Values below are Pearson correlations. Each cell gives A / B. They describe temporal agreement, not percentages of fidelity.

| Case | Layout | Motion | Key probe | Visual gates |
| --- | --- | --- | --- | --- |
| Orbit | .960 / .988 | .822 / .888 | Illuminated area .974 / .992 | Both pass |
| Ridge | .837 / .835 | .522 / .525 | Route spread .925 / .919 | Both pass |
| Vortex | .600 / .645 | .576 / .579 | Vertical extent .583 / .674 | Neither passes |
| Interface | .982 / .982 | .936 / .936 | Cards .968 / .968 | Both pass |

The shader follows the arm area better (.751 vs .655). Both versions miss the vertical contraction threshold. A also misses the unrounded layout gate (.5995). Motion energy in the ridge shot aligns less well than the overall route shape. Passing the UI probes cannot establish legibility, correct wording or cursor behavior.

All four sound tests fail on both routes. The 100 ms level correlations range from .469 to .503. Level MAE ranges from 3.69 to 16.18 dB. Band distance ranges from .485 to .576. The common synthetic score lacks the reference dynamics and spectral distribution. No case passes all audiovisual gates. Preserve the outputs for comparison when changing sound reconstruction.

### Provisional gates

- Evaluate at 12 fps, 160×90, with a 5×8 spatial grid. Compare the time-varying part of cell brightness at correlation ≥.60 plus absolute grid MAE ≤.15 of full scale. Require frame difference map correlation ≥.45 and motion magnitude ratio .4–2.5. Require every named case probe ≥.70. Undefined measurements fail. These fixed regions assume matched framing, layout and orientation.
- Decode mono 16 kHz PCM. Compare 100 ms RMS level traces with correlation ≥.60 and MAE ≤6 dB. Require mean total variation distance ≤.35 for energy fractions split at 160, 500 and 2000 Hz with silence as an extra category. These measures cannot identify instruments or replace listening.
- Check each source against itself, a frozen picture with unchanged audio, silence with unchanged picture, audio shifted cyclically by one second, and both streams shifted cyclically by one second. The controls verify sensitivity to these defects. The frame sampling rate does not support millisecond sync claims. Retain the [controlled onset tests](reference-av.md) for those.
- Review the manifest questions by eye and ear, compare against the source and inspect the editable project. Check for missing layers, accidental source reuse and text clipping. No weighted average or inferred human rating. Thresholds remain provisional pending independent calibration.

## Reproduce

Run from the OMS repository root with the desktop dependencies, Python 3 with NumPy, FFmpeg, ffprobe, Blender 4.3 and Chromium. Set WEB to the website checkout. The preparation step writes local pixel and PCM scratch files under a fresh private directory. Do not package that directory or pass it to the reconstruction agent. Only the a and b project folders are deliverables. Delete the scratch files after local scoring.

```sh
export NODE_PATH="$PWD/apps/desktop/node_modules"
export OMS_CHROME=/usr/bin/chromium
export OMS_RENDER_GPU=0 OPENBLAS_NUM_THREADS=1
S=scripts/av-bench/complex
D=$(mktemp -d)
node apps/desktop/scripts/build-cli.mjs
python3 "$S/bench.py" prepare "$D/set" "$WEB"
blender -b --factory-startup -t 2 -P "$S/terrain.py" -- "$D/terrain"
ffmpeg -v error -framerate 12 -i "$D/terrain/ridge-%04d.png" -c:v libx264 -pix_fmt yuv420p "$D/ridge.mp4"
python3 "$S/build.py" "$D/set" "$D/ridge.mp4"
for v in a b; do
  node apps/cli/oms.mjs render "$D/set/$v" --out "$D/set/$v.mp4"
done
python3 "$S/bench.py" score "$D/set" "$D/set/a.mp4" "$D/set/b.mp4" > "$D/results.json"
python3 "$S/review.py" "$D/results.json"
```

For another reconstruction, supply its 60-second 16:9 MP4 with aligned audio to score. Use the same sequence order and unique file stems. Append `--strict` to review to exit with a failure if any candidate misses a gate or no candidates were scored. The review command validates the controls and prints individual failed gates. A successful run means the harness worked. Inspect the listed failures before deciding on release. Saved results can be reviewed offline with `python3 scripts/av-bench/complex/review.py docs/tech/benchmarks/complex.json`.

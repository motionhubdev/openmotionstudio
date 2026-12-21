# Audiovisual reference measurements and transfer trials

See the [multi-renderer follow-up](reference-av-complex.md) for full-sequence comparisons and known failures.

This follows the [first stage](reference-av.md). V2 and V3 label the analysis pipelines. The three downloadable guides are at 2.1.0 and work with older clients. Only updated hosts expose detailed measurements.

## Corpus and evidence

- [Real V2](benchmarks/real-v2.json) and [real V3](benchmarks/real-v3.json) cover 24 non-overlapping windows from 13 OMS website media files at web revision `ccdc97661b7723ebe3aa7cd9e567a3904c93bf52`. Paths relative to site/media, source SHA-256, time and group are in each report. All 6,192 frames decoded. Seventeen windows have audio. The original frame counts, event counts, onsets and tempo candidates agree. Three windows produced a fitted pulse. There is no human beat annotation for these windows. A missing fit is an abstention. No source footage is distributed here.
- The [controlled set](../../scripts/av-bench/motion.py) has 24 six-second authored trajectories, six curve families with four variants each, including camera translation and nine-frame occlusions. Each group has 16 development and eight reserved cases, split by family. The entire corpus comprises 48 test cases. It does not yet satisfy the 48 independent works, double annotation or blinded human evaluation proposed in the release plan.
- The 20-second Music Playbook render is an extra control. The author specifies 120 BPM. A 12-second scan fits 120 BPM. The full scan fits 60 BPM, and one six-second window suggests 113 BPM. Reconcile competing rates with actual accents before retiming. This remains an open error. Only three website windows have a pulse estimate and no precision claim follows from that count.

## Motion and sound measurements

[Baseline](benchmarks/motion-v2.json) uses color-derived centers at 12 uniformly spaced frames with linear interpolation and V2 energy onsets. The new detector gets one seed from the first frame. Trajectories use linear interpolation between valid measurements and hold at the ends for scoring only. Count missing observations separately. Score visible frames by root mean squared screen distance divided by the diagonal, then average the clip results. Event arrays are [hits, extras, misses] with one-to-one matching within 50 ms.

| Metric | V2 | First V3 | Final V3 |
| --- | ---: | ---: | ---: |
| Mean visible trajectory RMSE | 1.0636% | 1.7123% | 0.0813% |
| Reserved trajectory RMSE | 1.6964% | 4.9842% | 0.0912% |
| Sound attacks matched / 276 | 180 | 276 | 276 |
| Extra attacks | 0 | 0 | 0 |

The [first attempt](benchmarks/motion-v3-first.json) lost two subjects after occlusion. Search now expands after three lost frames and labels reacquisition. The [final report](benchmarks/motion-v3.json) has measurements on 4,266 of 4,266 visible frames and none on 54 hidden frames. All six pan cases returned 180 estimates each, with mean per-case translation error below 0.05% in normalized image coordinates. Reusing the failure cases for development makes the final reserved scores regression evidence only.

## Encoded transfer tests

A deterministic adapter builds editable film.tsx projects with new artwork and synthesized replacement sounds. Both branches render through OMS and headless Chromium. FFmpeg decodes each finished MP4 for scoring. No language model, source samples, generated music model or human preference ratings enter this test. It measures transfer of selected timing and motion, with a fixed design and simplified instrumentation. It cannot establish overall creative resemblance.

| Encoded observation | V2 | V3 |
| --- | ---: | ---: |
| Mean position RMSE over four trajectories | 1.058% | 0.105% |
| Isolated sound cues across five scenes | 52/70 | 70/70 |
| Color cuts in the Music adaptation | 7/9 | 9/9 |
| Paired contacts within 40 ms | 7/9 | 9/9 |
| Website title half-rise error, original / revised at 24 fps | +3 / +4 frames | +1 / +1 frames |
| Mean first 1.5 s normalized highlight MAE, two titles | 0.06239 | 0.00979 |

- [V2](benchmarks/transfer-v2.json) and [V3](benchmarks/transfer-v3.json) each last 36 seconds at 30 fps. Four six-second shots use ease-0, rebound-1, arc-2 and wave-3. The last 12 seconds use measured transition times, detected attacks near a candidate beat grid and new kinetic typography. Both branches read the same scan for Music, V2 uses only the original onsets, cuts and tempo candidates. The output color mask locates the replacement disc. Ten-millisecond peak bins detect clicks independently of the input detector. No extras were found. Color changes at a background probe identify cuts. Missing pairs are excluded from offset values and counted as misses.
- [First V3 render](benchmarks/transfer-v3-first.json) had audio leads up to 33.3 ms. Rounding intended simultaneous contacts to the same presentation frame produced nine offsets indistinguishable from zero at that resolution. Deliberate leads and lags must be preserved. This correction is in the adapter and recreation guide.
- [Website titles](benchmarks/transfer-titles.json) use the first six seconds of original.mp4 and revised.mp4. Each source has one V2 and one V3 adaptation in sequence. V2 measures 12 highlights, V3 samples every frame. The target uses different artwork, type and copy. Score P97 luminance over a wider 640-pixel render region, normalized to its own initial and maximum values, against the same measurement on the source. This is a brightness proxy for a bright title against dark scenery, sensitive to moving backgrounds. These two related edits are development data.

## Tool contract

`oms reference clip.mp4 --from 0 --to 4 --track 0.5,0.5` or `study_reference({name,from:0,to:4,scan:true,track:[0.5,0.5]})` tracks one normalized seed for up to six seconds using a 15×15 fixed template at 192×108 and decoded timestamps. Positions are absolute normalized centers. Translation is a consensus background shift from the first frame. Null indicates loss or insufficient texture. Verify reacquired identity. Keyframes are arrays of sample indices per continuous run, simplified to one analysis pixel. fixedP95 is measured at the original point. Rotation, deformation, zoom and repeated patterns can break translation tracking. The default 30-second scan remains available without tracking.

Spectral analysis uses a 512-sample Hann window and 10 ms hop at 16 kHz. Four energy fractions use boundaries of 160, 500 and 2000 Hz. Positive log-power flux peaks complement RMS rises. Bass or full-band pulse fitting checks interval and phase support, with six-second subdivisions for long scans. A null pulse is normal. R128 integrated LUFS and true peak in dBTP are measured before mono conversion where supported. Short gated windows or missing filters can yield null. No stem isolation, instrument classification, camera zoom estimation or automatic score generation is provided.

## Reproduction

Use a fresh output directory, desktop dependencies, Python 3 with numpy and Pillow, FFmpeg with libx264 and Chromium. Provide the local website checkout as WEB. Use the original V2 build at commit 8789df0 for baseline collection, then rebuild the current CLI and keep the same media. The V2 motion path can also be rerun on the current build using its legacy fields. The Music control can be rendered once from the bundled Music Playbook files.

```sh
export NODE_PATH="$PWD/apps/desktop/node_modules"
export OMS_CHROME=/usr/bin/chromium
D=$(mktemp -d)
B=scripts/av-bench
node apps/desktop/scripts/build-cli.mjs
cp -R apps/desktop/resources/playbooks/music/files "$D/music"
node apps/cli/oms.mjs render "$D/music" --out "$D/music.mp4"
python3 "$B/motion.py" "$D/set" prepare
for v in v2 v3; do
  python3 "$B/real.py" "$WEB" "$D/music.mp4" "$D/real-$v.json"
  python3 "$B/motion.py" "$D/set" "$v" "$D/motion-$v.json"
done
for mode in build render score; do
  python3 "$B/transfer.py" "$D/set" "$D/music.mp4" "$D/out" "$mode"
done
python3 "$B/titles.py" "$WEB" "$D/titles" build
node apps/cli/oms.mjs render "$D/titles" --out "$D/titles.mp4"
python3 "$B/titles.py" "$WEB" "$D/titles" score
cp "$D/out/v3.json" "$D/transfer-v3.json"
cp "$D/titles.json" "$D/transfer-titles.json"
python3 "$B/verify.py" "$D"
```

Pass --raw after build in a separate transfer run to reproduce the first sync trial. Run `python3 scripts/av-bench/verify.py` without arguments to check the saved regression reports. Encoder, font and FFmpeg versions can change measurements. Review differences before updating any baseline.

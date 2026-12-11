// Final verification (docs/tech/blender-and-live-3d.md, "Final verification is a separate gate"; ADR 0043): the
// stronger review an agent runs after its last edit, kept in `.oms/verified.json` against the film's content revision,
// a digest of what the film is made of, never a build's number, which counts builds only while the project is open.

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { BuildResult, FilmReview, Verification } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { STATE_DIR } from '../project';
import { subtitlesFile } from './capture';
import { buildDir, FACES } from './film';
import { soundFile } from './mix';
import { pngSquares } from './review';
import type { PhotoStage } from './stage';

/** Where a project keeps its last verification, in `.oms/`. */
export const verifiedFile = (dir: string): string => join(dir, STATE_DIR, 'verified.json');

/**
 * How far, of 255, one 16-pixel square's mean colour may differ between a loop's first frame and the frame at its end
 * before the loop is said to jump: half of what two draws of one frame may differ by (review.ts), since the two
 * boundary frames are drawn the same way and a seam a viewer sees moves a square's mean by far more.
 */
export const LOOP_TOLERANCE = 24;

/** How long a stretch from the film's start the export smoke test encodes, in seconds. */
export const SMOKE_SECONDS = 1;

/** One thing verification looked at: passed, failed, or not checked (with why). */
export interface VerifyCheck {
  name: string;
  ok: boolean | null;
  text: string;
}

/** `.oms/verified.json`: the content revision a verification ran on and what it found (ADR 0043). */
export interface VerifiedRecord {
  /** The content revision at the start; one taken at the end that differed is said in `checks`. */
  revision: string;
  at: string;
  passed: boolean;
  /** Whether a real MP4 was encoded: the export smoke test of a live 3D film. */
  exported: boolean;
  /** Whether the film draws live 3D (three.js or a .glb), which needs the export smoke test to pass. */
  live3d: boolean;
  /**
   * Files the film reaches by path, hashed into the revision with its imports: its sounds and narration, and every
   * project file its pages fetched while it was verified (a model through useAsset, a picture, a JSON file).
   */
  files: string[];
  checks: VerifyCheck[];
}

/** What a build of the film was made of: its result, and every file the bundler read for it (as its metafile names them). */
export interface BuiltFilm {
  result: BuildResult;
  inputs: string[];
}

/** A file's digest, by its size and time, while the app runs: a large model is hashed again only when it changes. */
const digests = new Map<string, { size: number; mtimeMs: number; digest: string }>();

async function digestOf(file: string): Promise<string> {
  const at = await stat(file);
  const kept = digests.get(file);
  if (kept && kept.size === at.size && kept.mtimeMs === at.mtimeMs) return kept.digest;
  const digest = createHash('sha256').update(await readFile(file)).digest('hex');
  digests.set(file, { size: at.size, mtimeMs: at.mtimeMs, digest });
  return digest;
}

/** The inputs that are the project's own files, relative to it with forward slashes: not the Studio's three.js. */
export function projectInputs(dir: string, inputs: string[]): string[] {
  return inputs
    .map((input) => (isAbsolute(input) ? relative(dir, input) : input).split(sep).join('/'))
    .filter((input) => !input.includes(':') && !input.startsWith('../') && input !== '..');
}

/**
 * The film's content revision: a digest of every project file the bundler imported (sources and binary assets), the
 * files it reaches by path (`files`), the motions' faces the build declared (`.oms/build/fonts.css`) and the `engine`
 * (the Studio's version, which carries the runtime and the preview core). A file gone is part of it, as gone.
 */
export async function contentRevision(dir: string, inputs: string[], files: string[], engine: string): Promise<string> {
  const hash = createHash('sha256').update(`engine\0${engine}\0`);
  for (const path of [...new Set([...projectInputs(dir, inputs), ...files])].sort()) {
    const digest = await digestOf(join(dir, path)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return 'gone';
      throw error;
    });
    hash.update(`${path}\0${digest}\0`);
  }
  const faces = await readFile(join(buildDir(dir), FACES)).catch(() => Buffer.alloc(0));
  return hash.update('faces\0').update(faces).digest('hex');
}

/** Whether a film is live 3D: it imports three.js (the Studio's copy) or a .glb model. */
export const isLive3d = (inputs: string[]): boolean => inputs.some((input) => /\.glb$/i.test(input) || /(^|[/\\])three[/\\]/.test(input));

/** The project files a film reaches by path as it plays: its sounds and its narration's clips, those that are files of the project. */
export async function playedFiles(dir: string, film: Pick<FilmInfo, 'sounds' | 'narration'>): Promise<string[]> {
  const files = new Set<string>();
  for (const src of [...film.sounds.map((s) => s.src), ...film.narration.map((n) => n.src)]) {
    const file = await soundFile(dir, src).catch(() => null);
    const path = file && relative(dir, file).split(sep).join('/');
    // One in the bundle is an import, already in the revision.
    if (path && !path.startsWith('../') && !path.startsWith(`${STATE_DIR}/`)) files.add(path);
  }
  return [...files].sort();
}

const merged = (...lists: string[][]): string[] => [...new Set(lists.flat())].sort();

/** The last verification kept for the project, or null when there is none or it does not read as one. */
export async function readVerified(dir: string): Promise<VerifiedRecord | null> {
  try {
    const record = JSON.parse(await readFile(verifiedFile(dir), 'utf8')) as VerifiedRecord;
    return typeof record?.revision === 'string' && Array.isArray(record.checks) && Array.isArray(record.files) ? record : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Where the film stands: verified at `revision`, stale (it changed since, or during), or unverified (never, or failed). */
export function verificationOf(record: VerifiedRecord | null, revision: string): Verification {
  if (!record) return 'unverified';
  if (record.revision !== revision || record.checks.some((check) => check.name === CHANGED)) return 'stale';
  return record.passed ? 'verified' : 'unverified';
}

/** The project's verification as it stands for the build made of `inputs`. */
export async function currentVerification(dir: string, inputs: string[], engine: string): Promise<Verification> {
  const record = await readVerified(dir);
  return record ? verificationOf(record, await contentRevision(dir, inputs, record.files, engine)) : 'unverified';
}

/** A loop's two boundary frames compared: whether they match within LOOP_TOLERANCE, and if not, by how much and where. */
export function loopSeam(first: Buffer, last: Buffer, seconds: number): VerifyCheck {
  const name = 'loop boundary';
  const [a, b] = [pngSquares(first), pngSquares(last)];
  if (a.width !== b.width || a.height !== b.height)
    return { name, ok: false, text: `The frames at 0 s and ${seconds} s differ in size (${a.width}×${a.height} and ${b.width}×${b.height}).` };
  let worst = 0;
  let at = 0;
  let over = 0;
  for (let square = 0; square < a.means.length / 3; square++) {
    const difference = Math.max(...[0, 1, 2].map((c) => Math.abs(a.means[square * 3 + c]! - b.means[square * 3 + c]!)));
    if (difference > LOOP_TOLERANCE) over++;
    if (difference > worst) [worst, at] = [difference, square];
  }
  const squares = a.means.length / 3;
  const columns = Math.ceil(a.width / 16);
  const where = `around x ${(at % columns) * 16 + 8}, y ${Math.floor(at / columns) * 16 + 8}`;
  const measured = `the largest difference of a 16-pixel square's mean colour is ${Math.round(worst)} of 255 (${where}); the tolerance is ${LOOP_TOLERANCE}`;
  if (!over) return { name, ok: true, text: `The frame at ${seconds} s matches the frame at 0 s: ${measured}.` };
  return {
    name,
    ok: false,
    text: `The loop jumps: the frame at ${seconds} s, where it starts again, differs from the frame at 0 s in ${over} of ${squares} squares (${((100 * over) / squares).toFixed(1)}%); ${measured}. Make every value the film draws from time come back to its start at ${seconds} s.`,
  };
}

/** A load that failed or ran out of time, as the runtime says it: "<label> did not load: …", "still loading after <s> s: <labels>". */
const ASSET_FAILURE = /\bdid not load: |\bstill loading after \d+(\.\d+)? s: /;

/**
 * Whether what a live 3D film loads (useAsset) was there before each frame was photographed: every still and export waits
 * for it, so a load that failed or ran out of time is a drawing error of the review or the export, which names the asset.
 * A film that loaded nothing through useAsset cannot be told to have waited: a model it loads otherwise is not checked.
 */
export function assetReadiness(review: Pick<FilmReview, 'issues' | 'assets'>, smokeError: string | null): VerifyCheck {
  const name = 'asset readiness';
  const failures = [...review.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.text), ...(smokeError ? [smokeError] : [])]
    .map((text) => text.split('\n').find((line) => ASSET_FAILURE.test(line))?.replace(/^\w*Error: /, '').trim())
    .filter((line): line is string => !!line);
  if (failures.length) return { name, ok: false, text: `What the film loads did not arrive: ${[...new Set(failures)].join('; ')}` };
  const assets = review.assets ?? [];
  if (assets.length) return { name, ok: true, text: `Each frame waited for what it loads: ${assets.join(', ')}.` };
  return {
    name,
    ok: null,
    text: 'Not checked: the film loads nothing through useAsset, so a model it loads another way may be photographed before it arrives. Load each model with useAsset.',
  };
}

/** The check that says the film changed while it was verified. */
const CHANGED = 'unchanged during verification';

/** What a verification run reaches: the film's build, its stages, its review and an export; the main process gives them. */
export interface VerifyHost {
  dir: string;
  /** The Studio's version, part of the content revision. */
  engine: string;
  /** Builds the film now. */
  build(): Promise<BuiltFilm>;
  /** The export review of a build (review.ts reviewBuild). */
  review(build: BuildResult): Promise<FilmReview>;
  open(version: number): Promise<PhotoStage>;
  /** Encodes the first `seconds` of build `version` as an MP4 at `file`, as an export does. */
  exportSmoke(version: number, file: string, seconds: number): Promise<void>;
  /** The project's files the film's pages fetched so far in this verification (chrome.ts `served`). */
  served(): string[];
}

/**
 * Verifies the film as it is now and keeps the result in `.oms/verified.json`: its content revision, the export review
 * (errors, and frames drawn again out of order), with `loop` its two boundary frames compared, and for a live 3D film
 * an MP4 of its start encoded. The revision is taken again at the end: a film that changed meanwhile is stale.
 */
export async function verifyFilm(host: VerifyHost, loop: boolean): Promise<VerifiedRecord & { verification: Verification }> {
  const { dir } = host;
  const checks: VerifyCheck[] = [];
  const start = await host.build();
  const live3d = isLive3d(start.inputs);
  let files: string[] = [];
  // Taken before anything is drawn: the files it reaches by path are known only once the review has opened the film, so
  // its imports are hashed again then, and a change in between is a change during verification.
  const imported = await contentRevision(dir, start.inputs, files, host.engine);
  let revision = imported;
  let changed = false;
  let exported = false;
  if (!start.result.ok) checks.push({ name: 'build', ok: false, text: `The film does not build:\n${start.result.errors.join('\n')}` });
  else {
    const review = await host.review(start.result);
    if (review.film) {
      files = merged(await playedFiles(dir, review.film), host.served());
      changed = (await contentRevision(dir, start.inputs, [], host.engine)) !== imported;
      revision = await contentRevision(dir, start.inputs, files, host.engine);
    }
    // An error, or a frame that drew otherwise when drawn again out of order, fails; a layout warning is the agent's to weigh.
    const failing = review.issues.filter((issue) => issue.severity === 'error' || issue.id.startsWith('unsteady-'));
    const warnings = review.issues.filter((issue) => !failing.includes(issue) && issue.kind !== 'reminder');
    // A reminder is the person's to confirm in the Studio (a licence, a number's source): the agent passes it on, and cannot confirm it.
    const reminded = review.issues.filter((issue) => issue.kind === 'reminder');
    checks.push({
      name: 'export review',
      ok: !failing.length,
      text: [
        failing.length ? `${failing.length} problem${failing.length === 1 ? '' : 's'}:` : `${review.checkedFrames} frames drew without errors and drew the same when drawn again out of order.`,
        ...failing.map((issue) => `- ${issue.text}`),
        ...(warnings.length ? [`${warnings.length} warning${warnings.length === 1 ? '' : 's'} to weigh:`, ...warnings.map((issue) => `- ${issue.text}`)] : []),
        ...(reminded.length ? ['For the person to confirm in the check panel (tell them; only they can):', ...reminded.map((issue) => `- ${issue.text}`)] : []),
      ].join('\n'),
    });
    if (loop && review.film) {
      const stage = await host.open(start.result.version);
      try {
        checks.push(loopSeam(await stage.png(0), await stage.png(stage.film.seconds), stage.film.seconds));
      } catch (error) {
        checks.push({ name: 'loop boundary', ok: false, text: `The boundary frames did not draw: ${error instanceof Error ? error.message : String(error)}` });
      } finally {
        await stage.close();
      }
    }
    if (live3d) {
      const file = join(dir, STATE_DIR, 'verify', 'smoke.mp4');
      let smokeError: string | null = null;
      try {
        await mkdir(join(dir, STATE_DIR, 'verify'), { recursive: true });
        await host.exportSmoke(start.result.version, file, SMOKE_SECONDS);
        if (!(await stat(file)).size) throw new Error('The encoder wrote an empty file.');
        exported = true;
        checks.push({ name: 'export smoke test', ok: true, text: `The film's first ${SMOKE_SECONDS} s exported to an MP4 as an export draws it.` });
      } catch (error) {
        smokeError = error instanceof Error ? error.message : String(error);
        checks.push({ name: 'export smoke test', ok: false, text: `Exporting the film's first ${SMOKE_SECONDS} s failed: ${smokeError}` });
      } finally {
        await rm(file, { force: true });
        await rm(subtitlesFile(file), { force: true });
      }
      checks.push(assetReadiness(review, smokeError));
    }
  }
  // A file first fetched after the review (by the loop's frames or the smoke test's) joins the revision.
  const fetched = merged(files, host.served());
  if (fetched.length > files.length) {
    files = fetched;
    revision = await contentRevision(dir, start.inputs, files, host.engine);
  }
  const end = await host.build();
  const after = await contentRevision(dir, end.inputs, files, host.engine);
  if (changed || after !== revision) checks.push({ name: CHANGED, ok: false, text: 'The film changed while it was verified: verify it again after the last edit.' });
  const record: VerifiedRecord = {
    revision,
    at: new Date().toISOString(),
    passed: checks.every((check) => check.ok !== false) && (!live3d || exported),
    exported,
    live3d,
    files,
    checks,
  };
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  await writeFile(`${verifiedFile(dir)}.partial`, JSON.stringify(record, null, 2));
  await rename(`${verifiedFile(dir)}.partial`, verifiedFile(dir));
  return { ...record, verification: verificationOf(record, after) };
}

// What a frame loads (useAsset, @motionhub/runtime 0.12) and what three.js logs instead of throwing, in the preview core
// (src/preview/core.tsx) as a still and the player draw it, and a GLB in the Code view's model viewer (src/preview/model.ts). The pure rules run everywhere; the frames are drawn in a real
// headless Chrome on the export's own stage (chrome.ts), where one is at hand: OMS_CHROME, or Playwright's on a developer's
// or a cloud machine. Without one those are skipped, said in the run.

import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BuildResult } from '../../../shared/api';
import { filmConsoleError, seekScript } from '../../../shared/preview';
import { openChromeStage } from '../chrome';
import { buildFilmOnce } from '../film';
import { pngSquares, reviewBuild } from '../review';
import { filmFile } from '../serve';

describe('filmConsoleError', () => {
  it("fails a frame on a shader three.js could not compile and a context it could not make, with three.js's words", () => {
    const shader = 'THREE.WebGLProgram: Shader Error 1282 - VALIDATE_STATUS false\n\nMaterial Name: \nMaterial Type: ShaderMaterial';
    expect(filmConsoleError([shader])).toBe(shader);
    expect(filmConsoleError([new Error('THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false')])).toContain('Shader Error 0');
    expect(filmConsoleError(['THREE.WebGLRenderer: A WebGL context could not be created. Reason: ', 'no GPU'])).toBe(
      'THREE.WebGLRenderer: A WebGL context could not be created. Reason:  no GPU',
    );
  });

  it("leaves three.js's other errors, its warnings and the film's own logging in the console", () => {
    expect(filmConsoleError(['THREE.WebGLProgram: Program Info Log:', 'warning X3557'])).toBeNull();
    expect(filmConsoleError(['THREE.PropertyBinding: Trying to update property for track: Bone.position but it wasn\'t found.'])).toBeNull();
    expect(filmConsoleError(['THREE.BufferGeometry.computeBoundingSphere(): Computed radius is NaN.'])).toBeNull();
    expect(filmConsoleError(['THREE.WebGLState: Invalid blending: ', 7])).toBeNull();
    expect(filmConsoleError(['debug', 'THREE.WebGLProgram: Shader Error'])).toBeNull();
    expect(filmConsoleError([{ message: 'THREE.WebGLProgram: Shader Error' }])).toBeNull();
  });
});

describe('seekScript', () => {
  it("resolves a refused seek with the page's first error, else the refusal's, never throwing past the frame", async () => {
    const run = (page: Record<string, unknown>) => new Function('window', 'document', `return ${seekScript(1)}`)(page, { images: [], fonts: { ready: Promise.resolve() } });
    const refused = { __oms: { seek: () => Promise.reject(new Error('assets/a.glb did not load: 404')) } };
    expect(await run(refused)).toBe('assets/a.glb did not load: 404');
    expect(await run({ ...refused, __omsError: 'Error: assets/a.glb did not load: 404\n    at film.tsx:3' })).toContain('at film.tsx:3');
    expect(await run({ __oms: { seek: () => Promise.resolve(1) } })).toBeNull();
  });
});

/** A Chrome to draw in: OMS_CHROME, else the headless shell Playwright keeps where it is installed. */
const CHROME = [process.env.OMS_CHROME, '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'].find(
  (path): path is string => !!path && existsSync(path),
);
const desktop = fileURLToPath(new URL('../../../../', import.meta.url));

/** A film of one 64-pixel square scene, whose part is `part` (a component named Part, with what it imports above it). */
const FILM = (part: string) => `import {Film, Scene, useAsset} from '@motionhub/runtime';
${part}
export const film = {width: 64, height: 64, fps: 30};
export default function Main() {
  return <Film><Scene id="one" duration={1}><Part /></Scene></Film>;
}
`;

/** A part that loads its colour 300 ms on and draws red until then. */
const LATER = `const later = () => new Promise((done) => setTimeout(() => done('rgb(0, 200, 0)'), 300));
function Part() {
  const colour = useAsset('assets/colour.bin', later);
  return <div style={{position: 'absolute', inset: 0, background: colour ?? 'rgb(200, 0, 0)'}} />;
}`;

/** The mean colour of the whole frame. */
const colour = (png: Buffer) => {
  const { means } = pngSquares(png);
  const squares = means.length / 3;
  return [0, 1, 2].map((c) => Math.round(Array.from({ length: squares }, (_, i) => means[i * 3 + c]!).reduce((a, b) => a + b, 0) / squares));
};

/** What of Playwright the player's test uses: it is not one of the Studio's packages, only found where it is installed. */
interface Playwright {
  chromium: {
    launch(options: { executablePath?: string }): Promise<{
      newPage(options: { viewport: { width: number; height: number } }): Promise<{
        route(url: string, handler: (route: { request(): { url(): string }; fulfill(response: { status: number; contentType: string; body: Buffer | string }): Promise<void> }) => Promise<void>): Promise<void>;
        addInitScript(script: string): Promise<void>;
        goto(url: string): Promise<unknown>;
        evaluate<T>(expression: string): Promise<T>;
        screenshot(): Promise<Buffer>;
      }>;
      close(): Promise<void>;
    }>;
  };
}

describe.skipIf(!CHROME)('a frame and what it loads, drawn in Chrome', () => {
  let root: string;
  let studio: string;
  let n = 0;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'oms-assets-'));
    studio = join(root, 'studio');
    // The preview core as scripts/build-preview.mjs builds it, from the sources under test.
    await build({
      absWorkingDir: desktop,
      entryPoints: { core: 'src/preview/core.tsx', pick: 'src/preview/pick.ts', model: 'src/preview/model.ts' },
      outdir: studio,
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: 'chrome130',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'warning',
    });
  }, 60_000);
  afterAll(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));

  /** The film `source` in a project of its own, built: where it is, and where its build is. */
  async function project(source: string): Promise<{ dir: string; output: string }> {
    const dir = join(root, `film-${++n}`);
    const output = join(dir, '.oms', 'build');
    await mkdir(output, { recursive: true });
    await writeFile(join(dir, 'film.tsx'), source);
    const built = await buildFilmOnce(dir, output);
    if (!built.ok) throw new Error(built.errors.join('\n'));
    return { dir, output };
  }

  /** Each stage closed once its frames are drawn, as the export closes its own. */
  async function frame(source: string, t = 0): Promise<Buffer> {
    const { dir, output } = await project(source);
    const stage = await openChromeStage(CHROME!, dir, output, studio, join(dir, '.oms', 'chrome'));
    try {
      return await stage.png(t);
    } finally {
      await stage.close();
    }
  }

  it('renders export pixels at the target density without changing film layout or timing', async () => {
    const { dir, output } = await project(FILM(`function Part() {
      return <div style={{width: 64, height: 64, background: 'rgb(0, 200, 0)'}} />;
    }`));
    const stage = await openChromeStage(CHROME!, dir, output, studio, join(dir, '.oms', 'chrome'));
    try {
      for (const size of [128, 48]) {
        await stage.setOutput!({ width: size, height: size, fps: 60 });
        const image = await stage.png(0.5);
        expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([size, size]);
        expect(colour(image)).toEqual([0, 200, 0]);
        expect(stage.film).toMatchObject({ width: 64, height: 64, fps: 30 });
      }
    } finally {
      await stage.close();
    }
  }, 60_000);

  it('photographs a frame only once what it loads has loaded, never the fallback', async () => {
    expect(colour(await frame(FILM(LATER)))).toEqual([0, 200, 0]);
  }, 60_000);

  it('records the project files the film fetches as it runs, for the content revision, and not its own build', async () => {
    const fetching = `function Part() {
  const model = useAsset('assets/robot.glb', () => fetch('project/assets/robot.glb').then((r) => r.text()));
  return <div style={{position: 'absolute', inset: 0, background: model ? 'rgb(0, 200, 0)' : 'red'}} />;
}`;
    const { dir, output } = await project(FILM(fetching));
    await mkdir(join(dir, 'assets'));
    await writeFile(join(dir, 'assets', 'robot.glb'), 'glTF');
    const stage = await openChromeStage(CHROME!, dir, output, studio, join(dir, '.oms', 'chrome'));
    try {
      expect(colour(await stage.png(0))).toEqual([0, 200, 0]);
      expect([...stage.served]).toEqual(['assets/robot.glb']);
    } finally {
      await stage.close();
    }
  }, 60_000);

  it('fails a frame whose load fails, naming what it loads', async () => {
    const failing = `function Part() {
  const model = useAsset('assets/model.glb', () => new Promise((_, fail) => setTimeout(() => fail(new Error('404 Not Found')), 100)));
  return <div style={{position: 'absolute', inset: 0, background: model ? 'green' : 'red'}} />;
}`;
    const said = vi.spyOn(console, 'error');
    await expect(frame(FILM(failing))).rejects.toThrow('assets/model.glb did not load: 404 Not Found');
    // The film failed, not Chrome's driving: the stage does not fall back to screenshots for it.
    expect(said).not.toHaveBeenCalledWith(expect.stringContaining('could not draw frames on demand'));
    said.mockRestore();
    // `check`: the review of the build on the same stage says it as the frame's error.
    const { dir, output } = await project(FILM(failing));
    const review = await reviewBuild({ ok: true, version: 1, errors: [] } satisfies BuildResult, () =>
      openChromeStage(CHROME!, dir, output, studio, join(dir, '.oms', 'chrome')),
    );
    expect(review.issues).toContainEqual(expect.objectContaining({ severity: 'error', text: expect.stringContaining('assets/model.glb did not load: 404 Not Found') }));
  }, 60_000);

  it('fails a frame whose load never ends at the still’s timeout, naming what still loads', async () => {
    // The page's 45 s, made 50 ms here: only a timer of exactly that length is shortened.
    const never = `const wait = window.setTimeout;
window.setTimeout = ((fn, ms, ...rest) => wait(fn, ms === 45000 ? 50 : ms, ...rest)) as typeof window.setTimeout;
function Part() {
  useAsset('assets/never.glb', () => new Promise(() => {}));
  return null;
}`;
    await expect(frame(FILM(never))).rejects.toThrow('still loading after 45 s: assets/never.glb');
  }, 60_000);

  it('fails a frame on a shader three.js could not compile, and not on a message it may log', async () => {
    const broken = `import * as THREE from 'three';
import {useLayoutEffect, useRef} from 'react';
function Part() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const renderer = new THREE.WebGLRenderer({canvas: canvas.current!});
    const material = new THREE.ShaderMaterial({fragmentShader: 'void main() { gl_FragColor = vec4(nope, 1.0); }'});
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    renderer.render(scene, new THREE.Camera());
    return () => { renderer.dispose(); renderer.forceContextLoss(); };
  }, []);
  return <canvas ref={canvas} width={64} height={64} />;
}`;
    await expect(frame(FILM(broken))).rejects.toThrow('THREE.WebGLProgram: Shader Error');
    const said = `import {useEffect} from 'react';
function Part() {
  useEffect(() => {
    console.error('THREE.PropertyBinding: Trying to update property for track: Bone.position but it wasn\\'t found.');
    console.warn('THREE.WebGLProgram: Program Info Log:', 'warning');
  }, []);
  return <div style={{position: 'absolute', inset: 0, background: 'rgb(0, 0, 200)'}} />;
}`;
    expect(colour(await frame(FILM(said)))).toEqual([0, 0, 200]);
  }, 60_000);

  /** What the model viewer posts for `file` of the project `dir`, once `done` says it has said enough; Playwright drives it. */
  async function viewModel(dir: string, file: string, done: string, skip: () => void): Promise<unknown[]> {
    let playwright: Playwright | undefined;
    try {
      playwright = createRequire(import.meta.url)('playwright') as Playwright;
    } catch {
      skip();
    }
    const browser = await playwright!.chromium.launch({ executablePath: CHROME });
    try {
      const page = await browser.newPage({ viewport: { width: 160, height: 120 } });
      await page.route('https://film.invalid/**', async (route) => {
        const found = await filmFile(dir, join(dir, '.oms', 'build'), studio, new URL(route.request().url()).pathname);
        await route.fulfill({ status: found ? 200 : 404, contentType: found?.type ?? 'text/plain', body: found ? Buffer.from(found.body) : 'Not found' });
      });
      await page.addInitScript('window.said = []; addEventListener("message", (event) => window.said.push(event.data));');
      await page.goto(`https://film.invalid/model?file=${encodeURIComponent(file)}`);
      await expect.poll(() => page.evaluate<boolean>(`window.said.some(${done})`), { timeout: 20_000 }).toBe(true);
      return await page.evaluate<unknown[]>('window.said');
    } finally {
      await browser.close();
    }
  }

  it('shows a GLB in the model viewer, saying it loads and then its size and what it holds', async (context) => {
    // Two meshes of two materials, one animated, exported by three.js itself: a box 2 × 1 × 1 and a ball of radius 0.5 at x = 2.
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
    box.name = 'box';
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial({ color: 0x0000ff }));
    ball.position.x = 2;
    const scene = new THREE.Scene();
    scene.add(box, ball);
    const turn = new THREE.AnimationClip('turn', 1, [new THREE.NumberKeyframeTrack('box.rotation[y]', [0, 1], [0, Math.PI])]);
    // GLTFExporter reads its blobs with the browser's FileReader, which Node has not
    const reader = globalThis as { FileReader?: unknown };
    reader.FileReader ??= class {
      result: ArrayBuffer | null = null;
      onloadend: (() => void) | null = null;
      readAsArrayBuffer(blob: Blob) {
        void blob.arrayBuffer().then((bytes) => {
          this.result = bytes;
          this.onloadend?.();
        });
      }
    };
    const bytes: ArrayBuffer = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [turn] });
    const dir = join(root, `model-${++n}`);
    await mkdir(join(dir, 'parts'), { recursive: true });
    await writeFile(join(dir, 'parts', 'robot.glb'), Buffer.from(bytes));

    const said = await viewModel(dir, 'parts/robot.glb', '(m) => m.type === "oms:model" || m.type === "oms:error"', () => context.skip());
    expect(said.filter((m) => (m as { type: string }).type === 'oms:error')).toEqual([]);
    const loading = said.filter((m): m is { labels: string[] } => (m as { type: string }).type === 'oms:loading').map((m) => m.labels);
    expect(loading[0]).toEqual(['parts/robot.glb']);
    expect(loading.at(-1)).toEqual([]);
    const model = said.find((m) => (m as { type: string }).type === 'oms:model') as { size: number[]; meshes: number; materials: number; animations: number };
    expect(model).toMatchObject({ meshes: 2, materials: 2, animations: 1 });
    expect(model.size.map((x) => Math.round(x * 1000) / 1000)).toEqual([3.5, 1, 1]);
  }, 60_000);

  it('fails a GLB that is not one, naming the file', async (context) => {
    const dir = join(root, `model-${++n}`);
    await mkdir(join(dir, 'parts'), { recursive: true });
    await writeFile(join(dir, 'parts', 'broken.glb'), 'not a model');
    const said = await viewModel(dir, 'parts/broken.glb', '(m) => m.type === "oms:model" || m.type === "oms:error"', () => context.skip());
    expect(said).not.toContainEqual(expect.objectContaining({ type: 'oms:model' }));
    expect(said).toContainEqual({ type: 'oms:error', message: expect.stringMatching(/^parts\/broken\.glb did not load: /) });
  }, 60_000);

  it('plays without waiting: says what still loads, then draws the loaded frame', async (context) => {
    // The player is driven by the Studio's frame, not a stage: Playwright stands in for it, where it is installed.
    let playwright: Playwright | undefined;
    try {
      playwright = createRequire(import.meta.url)('playwright') as Playwright;
    } catch {
      context.skip();
    }
    const { dir, output } = await project(FILM(LATER));
    const browser = await playwright!.chromium.launch({ executablePath: CHROME });
    try {
      const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
      await page.route('https://film.invalid/**', async (route) => {
        const found = await filmFile(dir, output, studio, new URL(route.request().url()).pathname);
        await route.fulfill({ status: found ? 200 : 404, contentType: found?.type ?? 'text/plain', body: found ? Buffer.from(found.body) : 'Not found' });
      });
      // The frame posts to its parent, which is itself here: what it says is kept as it says it.
      await page.addInitScript('window.said = []; addEventListener("message", (event) => window.said.push(event.data));');
      await page.goto('https://film.invalid/?v=1');
      const loading = () => page.evaluate<string[][]>('window.said.filter((m) => m.type === "oms:loading").map((m) => m.labels)');
      await expect.poll(loading).toEqual([['assets/colour.bin']]);
      expect(colour(await page.screenshot())).toEqual([200, 0, 0]);
      await expect.poll(loading).toEqual([['assets/colour.bin'], []]);
      await expect.poll(async () => colour(await page.screenshot())).toEqual([0, 200, 0]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});

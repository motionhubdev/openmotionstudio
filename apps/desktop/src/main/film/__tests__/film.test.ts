import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuildResult, ChatItem } from '../../../shared/api';
import { AGENTS_MD_BYTES, FILM, HANDOFF_CHARS, HANDOFF_TAG, handoff, STATE_IMPORT_ERROR, buildDir, buildFilmOnce, filmSkill, hasFilm, located, skillWithProject, startFilm, watchFilm } from '../film';

vi.mock('electron', () => ({}));

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-film-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Watches the project until `count` builds have been reported. */
async function builds(count: number, between?: (n: number) => Promise<void>): Promise<BuildResult[]> {
  const results: BuildResult[] = [];
  let next: () => void = () => {};
  const ctx = await watchFilm(root, (result) => {
    results.push(result);
    next();
  });
  try {
    while (results.length < count) {
      const n = results.length;
      if (n > 0 && between) await between(n);
      await new Promise<void>((done) => {
        next = done;
        if (results.length > n) done();
      });
    }
  } finally {
    await ctx.dispose();
  }
  return results;
}

describe('startFilm', () => {
  it('writes film.tsx once, and never over one the person has', async () => {
    expect(hasFilm(root)).toBe(false);
    await startFilm(root);
    expect(hasFilm(root)).toBe(true);
    await writeFile(join(root, FILM), 'mine');
    await startFilm(root);
    expect(await readFile(join(root, FILM), 'utf8')).toBe('mine');
  });
});

describe('watchFilm', () => {
  it('bundles the film, leaving React and the runtime to the preview core', async () => {
    await startFilm(root);
    const [result] = await builds(1);
    expect(result).toEqual({ ok: true, version: 1, errors: [] });
    const bundle = await readFile(join(buildDir(root), 'film.js'), 'utf8');
    expect(bundle).toContain('var __omsFilm');
    expect(bundle).toContain('require("@motionhub/runtime")');
    expect(bundle).toContain('require("react/jsx-runtime")');
    expect(bundle).not.toContain('react.production');
  });

  it('bundles three.js and its addons from the Studio, at the version motionhub pins, over a copy in the project', async () => {
    // A project's own node_modules/three, which a film must not pick up instead.
    await mkdir(join(root, 'node_modules', 'three'), { recursive: true });
    await writeFile(join(root, 'node_modules', 'three', 'package.json'), '{"name":"three","main":"index.js"}');
    await writeFile(join(root, 'node_modules', 'three', 'index.js'), 'export const REVISION = "project";');
    await writeFile(
      join(root, FILM),
      `import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
export const film = {width: 1280, height: 720};
export const parts = [THREE.REVISION, new RoundedBoxGeometry(1, 1, 1).type];
export default function Main() { return null; }
`,
    );
    const [result] = await builds(1);
    expect(result).toEqual({ ok: true, version: 1, errors: [] });
    const bundle = await readFile(join(buildDir(root), 'film.js'), 'utf8');
    expect(bundle).toContain('REVISION = "187"');
    expect(bundle).toContain('RoundedBoxGeometry');
    expect(bundle).not.toContain('require("three');
    expect(bundle).not.toContain('"project"');
  });

  it('takes a .glb model as a file served beside the bundle, imported by its URL', async () => {
    await mkdir(join(root, 'media'), { recursive: true });
    await writeFile(join(root, 'media', 'ship.glb'), 'glTF');
    await writeFile(join(root, FILM), `import ship from './media/ship.glb';\nexport const model = ship;\nexport default function Main() { return null; }\n`);
    const [result] = await builds(1);
    expect(result).toEqual({ ok: true, version: 1, errors: [] });
    const bundle = await readFile(join(buildDir(root), 'film.js'), 'utf8');
    const url = /"(build\/ship-[A-Z0-9]+\.glb)"/.exec(bundle)?.[1];
    expect(url).toBeDefined();
    expect(await readFile(join(buildDir(root), url!.slice('build/'.length)), 'utf8')).toBe('glTF');
  });

  it('refuses a package it does not provide and the project does not hold', async () => {
    await writeFile(join(root, FILM), "import lodash from 'lodash';\nexport default function Main() { return lodash; }\n");
    const [result] = await builds(1);
    expect(result?.ok).toBe(false);
    expect(result?.errors[0]).toContain('lodash');
  });

  it("refuses the Studio's own files, however the film reaches them", async () => {
    await mkdir(join(root, '.oms', 'references'), { recursive: true });
    await writeFile(join(root, '.oms', 'history.json'), '{"secret": true}');
    await writeFile(join(root, '.oms', 'references', 'ref.mp4'), 'not a video');
    const tries = [
      "import history from './.oms/history.json';\nexport default function Main() { return history; }\n",
      "import clip from './.oms/references/ref.mp4';\nexport default function Main() { return clip; }\n",
    ];
    // a differently cased path names the same folder where the file system ignores case (macOS, Windows)
    if (existsSync(join(root, '.OMS')))
      tries.push("import clip from './.OMS/references/ref.mp4';\nexport default function Main() { return clip; }\n");
    for (const film of tries) {
      await writeFile(join(root, FILM), film);
      expect(await buildFilmOnce(root, join(root, 'out'))).toMatchObject({ ok: false, errors: [expect.stringContaining(STATE_IMPORT_ERROR)] });
    }
    // through a link from the project's own files
    await symlink(join(root, '.oms', 'history.json'), join(root, 'notes.json')).then(
      async () => {
        await writeFile(join(root, FILM), "import notes from './notes.json';\nexport default function Main() { return notes; }\n");
        expect(await buildFilmOnce(root, join(root, 'out'))).toMatchObject({ ok: false });
      },
      () => {}, // creating a link needs a privilege Windows may not grant
    );
    // a project's own media is still the film's
    await writeFile(join(root, 'data.json'), '{"ok": true}');
    await writeFile(join(root, FILM), "import data from './data.json';\nexport default function Main() { return data; }\n");
    expect(await buildFilmOnce(root, join(root, 'out'))).toMatchObject({ ok: true });
  });

  it('reports an error, and the next build when it is fixed', async () => {
    await writeFile(join(root, FILM), 'export default function Film( {');
    const results = await builds(2, async () => {
      await writeFile(join(root, FILM), 'export const film = {width: 1280, height: 720};\nexport default function Main() { return null; }\n');
    });
    expect(results[0]?.ok).toBe(false);
    expect(results[0]?.errors[0]).toContain('film.tsx');
    expect(results[1]).toMatchObject({ ok: true, version: 2 });
  });
});

describe("the agent's skill", () => {
  it('asks for the motion spec the Studio checks a project motion against', async () => {
    const { SPEC } = await import('@motionhub/cli');
    expect(filmSkill()).toContain(`spec: ${SPEC}`);
  });

  it("is followed by the project's AGENTS.md, labelled as the person's and below the skill's rules on claims and readability", async () => {
    expect(await skillWithProject('THE SKILL', root)).toBe('THE SKILL');
    await writeFile(join(root, 'AGENTS.md'), 'Always end on the logo.\n');
    const told = await skillWithProject('THE SKILL', root);
    expect(told.startsWith('THE SKILL\n\n# The project\'s instructions')).toBe(true);
    expect(told).toContain('<agents-md>\nAlways end on the logo.\n\n</agents-md>');
    expect(told).toMatch(/what a film may claim, what must be readable or flashing, the above comes first/);
    expect(told).not.toContain('first 8 KB');
  });

  it("gives every agent the template's handbook and new lessons, before AGENTS.md and also where the agent reads AGENTS.md itself", async () => {
    await writeFile(
      join(root, 'HANDBOOK.md'),
      '# Weekly\n\n## Craft\n\nCheck every clip loops.\n\n## House rules\n\n- Logos from media/brand.\n\n## Lessons\n\n### 2026-12-01 — Old\n\nold\n\n### 2026-12-05 — Decided\nStatus: dismissed\n\nno\n\n### 2026-12-08 — New\n\nnew\n',
    );
    await writeFile(join(root, 'AGENTS.md'), 'Always end on the logo.\n');
    const told = await skillWithProject('THE SKILL', root);
    expect(told.startsWith('THE SKILL\n\n# The template')).toBe(true);
    expect(told).toContain('<handbook>\n# Weekly\n## Craft\n\nCheck every clip loops.\n\n## House rules\n\n- Logos from media/brand.\n\n</handbook>');
    // The newest new lesson first, and none the person decided on.
    expect(told).toContain('<lessons>\n### 2026-12-08 — New\n\nnew\n\n### 2026-12-01 — Old\n\nold\n\n</lessons>');
    expect(told).not.toContain('Decided');
    expect(told.indexOf('<handbook>')).toBeLessThan(told.indexOf('<lessons>'));
    expect(told.indexOf('<lessons>')).toBeLessThan(told.indexOf('<agents-md>'));
    // The agent only adds lessons; on the person's own template it changes a chapter when they ask.
    expect(told).toContain('Suggested rule:');
    expect(told).toContain('Change no other chapter unless the person asks you to');
    await mkdir(join(root, '.oms'), { recursive: true });
    await writeFile(join(root, '.oms', 'template.json'), JSON.stringify({ from: 'builtin', id: 'kinetic', version: 1 }));
    expect(await skillWithProject('THE SKILL', root)).toContain("Change no other chapter: the method is the template's maker's");
    const own = await skillWithProject('THE SKILL', root, false);
    expect(own).toContain('<handbook>');
    expect(own).not.toContain('<agents-md>');
  });

  it("builds a project's handbook from an earlier Studio's SERIES.md and LESSONS.md, which stay", async () => {
    await writeFile(join(root, 'SERIES.md'), '# Weekly\n\n## Method\n\n- Check every clip loops.\n');
    await writeFile(join(root, 'LESSONS.md'), '## 2026-12-08 — New\n\nnew\n');
    const told = await skillWithProject('THE SKILL', root);
    expect(told).toContain('## Craft\n\n### Method\n\n- Check every clip loops.');
    expect(told).toContain('<lessons>\n### 2026-12-08 — New');
    expect(await readFile(join(root, 'HANDBOOK.md'), 'utf8')).toContain('### 2026-12-08 — New');
    expect(await readFile(join(root, 'SERIES.md'), 'utf8')).toContain('## Method');
  });

  it("gives only the first 8 KB of a longer AGENTS.md, and says so, without a broken character", async () => {
    // A three-byte character across the cut.
    await writeFile(join(root, 'AGENTS.md'), 'a'.repeat(AGENTS_MD_BYTES - 1) + '镜' + 'TAIL');
    const told = await skillWithProject('S', root);
    expect(told).toContain('Only its first 8 KB is here');
    expect(told).toContain(`<agents-md>\n${'a'.repeat(AGENTS_MD_BYTES - 1)}\n</agents-md>`);
    expect(told).not.toContain('TAIL');
    expect(told).not.toContain('\uFFFD');
  });

  it('never follows AGENTS.md through a symbolic link', async () => {
    const outside = join(root, 'outside.md');
    await writeFile(outside, 'SECRET FROM ELSEWHERE');
    const project = join(root, 'project');
    await mkdir(project);
    try {
      await symlink(outside, join(project, 'AGENTS.md'));
    } catch {
      return; // Windows without the right to make links.
    }
    const told = await skillWithProject('S', project);
    expect(told).not.toContain('SECRET FROM ELSEWHERE');
    expect(told).toContain('is not a plain file');
  });
});

describe('the handoff to a new native session', () => {
  const asked: ChatItem = { kind: 'tool', id: 'call-3', name: 'ask_person', summary: 'Asking you', ask: { question: 'Calm or bold?', options: ['Calm', 'Bold'] }, result: { ok: true, text: 'Shown.' } };
  const earlier: ChatItem[] = [
    { kind: 'user', text: 'Make an intro for the launch.', marks: [] },
    { kind: 'plan', plan: { goal: 'An intro', steps: [{ text: 'Draft', status: 'done' }, { text: 'Colour', status: 'active' }], revision: 2 } },
    { kind: 'assistant', text: 'Drafted.' },
    { kind: 'user', text: 'Now the title in blue.', marks: [] },
    { kind: 'plan', plan: { steps: [{ text: 'Blue title', status: 'pending' }], revision: 1 } },
    asked,
    { kind: 'assistant', text: 'Which mood?' },
  ];

  it('gives film.md, the latest request, the last plan, the open question and the paths of the film, its assets and the export', async () => {
    await writeFile(join(root, 'film.md'), '# Launch intro\n\nTen seconds, calm, ends on the logo.\n');
    const text = await handoff(root, earlier, { assets: ['media/logo.svg'], exported: '/Users/me/Movies/intro.mp4' });
    expect(text.startsWith(`${HANDOFF_TAG}\n`)).toBe(true);
    expect(text.endsWith('</handoff>')).toBe(true);
    expect(text).toContain("it is not the person's message");
    expect(text).toContain('# Launch intro\n\nTen seconds, calm, ends on the logo.');
    expect(text).toContain("## The person's latest request before this message\n\nNow the title in blue.");
    expect(text).not.toContain('Make an intro for the launch.');
    expect(text).toContain('## The plan as it last stood\n\n- [pending] Blue title');
    expect(text).not.toContain('Colour');
    expect(text).toContain('Calm or bold?\nOptions: Calm · Bold');
    expect(text).toContain('- film.tsx: the film\n- /Users/me/Movies/intro.mp4: the latest export\n- media/logo.svg\n</handoff>');
    // What the agent said is its own transcript's, never handed over.
    expect(text).not.toContain('Drafted.');
  });

  it('with none of them, names the film alone; an answered question is no longer open', async () => {
    const text = await handoff(root, [{ kind: 'user', text: ' ', marks: [] }], { assets: [] });
    expect(text).not.toMatch(/film\.md|request|plan|question/);
    expect(text).toContain("## The project's files\n\n- film.tsx: the film\n</handoff>");
    expect(await handoff(root, [...earlier, { kind: 'user', text: 'Calm', marks: [] }], { assets: [] })).not.toContain('Calm or bold?');
  });

  it('takes words steered into the last turn as the latest request, and that turn’s one plan as it last stood', async () => {
    const steered: ChatItem[] = [
      { kind: 'user', text: 'Make an intro.', marks: [] },
      { kind: 'plan', plan: { steps: [{ text: 'Draft', status: 'done' }, { text: 'Blue', status: 'active' }], revision: 2 } },
      { kind: 'user', text: 'And make it blue.', marks: [], steered: true },
      { kind: 'assistant', text: 'Blue.' },
    ];
    const text = await handoff(root, steered, { assets: [] });
    expect(text).toContain("## The person's latest request before this message\n\nAnd make it blue.");
    expect(text).toContain('## The plan as it last stood\n\n- [done] Draft\n- [active] Blue');
  });

  it('stays within its bound however long each part is, and reads no more of film.md than its share', async () => {
    await writeFile(join(root, 'film.md'), 'b'.repeat(64 * 1024) + 'TAIL');
    const long = 'w'.repeat(20_000);
    const text = await handoff(
      root,
      [
        { kind: 'user', text: long, marks: [] },
        { kind: 'plan', plan: { goal: long, steps: Array.from({ length: 200 }, (_, i) => ({ text: `step ${i} ${long}`, status: 'pending' as const })), revision: 1 } },
        { ...asked, ask: { question: long, options: [long] } },
      ],
      { assets: Array.from({ length: 2000 }, (_, i) => `media/clip-${i}.mp4`), exported: `/${long}.mp4` },
    );
    expect(text.length).toBeLessThanOrEqual(HANDOFF_CHARS);
    // Each part keeps its share: the bound is never spent before the files.
    expect(text).toContain('(its start; read the file for the rest)');
    expect(text).not.toContain('TAIL');
    expect(text).toContain("## The project's files\n\n- film.tsx: the film\n- /www");
    expect(text).toMatch(/- media\/clip-\d+\.mp4\n- and \d+ more assets the film uses\n<\/handoff>$/);
  });

  it('never follows film.md through a symbolic link', async () => {
    const outside = join(root, 'outside.md');
    await writeFile(outside, 'SECRET FROM ELSEWHERE');
    const project = join(root, 'project');
    await mkdir(project);
    try {
      await symlink(outside, join(project, 'film.md'));
    } catch {
      return; // Windows without the right to make links.
    }
    const text = await handoff(project, earlier, { assets: [] });
    expect(text).not.toContain('SECRET FROM ELSEWHERE');
    expect(text).toContain('It is not a plain file');
  });
});

describe('located', () => {
  it("says where in the project's own sources a page's error was thrown, by the bundle's source map", async () => {
    await mkdir(join(root, 'parts'), { recursive: true });
    await writeFile(join(root, 'parts', 'cover.tsx'), "export function Cover() {\n  const size = W * 0.5;\n  const W = 1080;\n  return <div style={{ width: size }} />;\n}\n");
    await writeFile(join(root, FILM), "import { Cover } from './parts/cover.tsx';\nexport const film = {};\nexport default function Main() { return <Cover />; }\n");
    const output = join(root, 'out');
    expect(await buildFilmOnce(root, output)).toMatchObject({ ok: true, version: 1 });
    const bundle = join(output, 'film-1.js');
    // Where the bundle reads W, as a stack names it: the bundle's line and column, 1-based.
    const lines = (await readFile(bundle, 'utf8')).split('\n');
    const line = lines.findIndex((text) => /const size = W\d* \* 0\.5/.test(text));
    const column = lines[line]!.search(/W\d* \* 0\.5/) + 1;
    const stack = `ReferenceError: Cannot access 'W2' before initialization\n    at Cover (https://film.invalid/build/film-1.js:${line + 1}:${column})\n    at renderWithHooks (https://film.invalid/studio/core.js:1:2)`;
    expect(await located(stack, bundle, root)).toBe("ReferenceError: Cannot access 'W2' before initialization (at parts/cover.tsx:2:16)");
    // The project reached through a link, as macOS's temporary folders are (/var is /private/var).
    await symlink(root, `${root}-link`);
    try {
      expect(await located(stack, bundle, `${root}-link`)).toBe("ReferenceError: Cannot access 'W2' before initialization (at parts/cover.tsx:2:16)");
    } finally {
      await rm(`${root}-link`, { force: true });
    }
    expect(await located("TypeError: x is not a function\n    at f (https://film.invalid/studio/core.js:1:2)", bundle, root)).toBe('TypeError: x is not a function');
    expect(await located('The film did not load.', bundle, root)).toBe('The film did not load.');
  });
});

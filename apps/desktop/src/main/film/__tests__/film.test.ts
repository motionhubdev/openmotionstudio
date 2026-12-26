import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuildResult, ChatItem } from '../../../shared/api';
import { mediaPath } from '../../../shared/preview';
import { AGENTS_MD_BYTES, FILM, HANDOFF_CHARS, HANDOFF_TAG, handoff, projectMemory, STATE_IMPORT_ERROR, buildDir, buildFilmOnce, filmSkill, hasFilm, located, playbookNotice, playbookSection, skillWithProject, startFilm, watchFilm } from '../film';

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

  it('attributes bundled media to the exact input, never a matching basename or a path outside project media', async () => {
    await mkdir(join(root, 'media', 'sub'), { recursive: true });
    await writeFile(join(root, 'media', 'sub', 'same.png'), 'nested');
    await writeFile(join(root, 'media', 'same.png'), 'root');
    await writeFile(join(root, FILM), `import a from './media/sub/same.png'; import b from './media/same.png'; export const images = [a,b];`);
    const [result] = await builds(1);
    expect(result?.ok).toBe(true);
    const inputs = result!.mediaInputs!;
    expect(Object.values(inputs).sort()).toEqual(['media/same.png', 'media/sub/same.png']);
    for (const [url, source] of Object.entries(inputs)) {
      expect(mediaPath(`oms-preview://film/${url}?v=1`, inputs)).toBe(source);
      expect(await readFile(join(buildDir(root), url.slice(6)), 'utf8')).toBe(source.includes('sub/') ? 'nested' : 'root');
    }
    await writeFile(join(root, 'media', 'same.png'), 'nested');
    const [duplicate] = await builds(1);
    expect(duplicate?.ok).toBe(true);
    expect(duplicate?.mediaInputs).toBeUndefined();
    expect(mediaPath('/project/media/a%20b.png')).toBe('media/a b.png');
    for (const src of [null, 'https://film/project/media/x.png', 'oms-preview://example-1/project/media/x.png', 'build/same.png', 'project/media/%2E%2E/key', 'project/media/a%5Cb.png', 'project/media/%', '/project/.oms/key']) {
      expect(mediaPath(src, inputs)).toBeUndefined();
    }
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
  it('directs every film agent to the managed repository tool, not scratch', () => {
    expect(filmSkill()).toMatch(/get_repository[^\n]*\.oms\/repos\/github\.com\//);
  });

  it('asks for the motion spec the Studio checks a project motion against', async () => {
    const { SPECS } = await import('@motionhub/cli');
    const projectSpec = 'motion/0.5';
    expect(SPECS).toContain(projectSpec);
    expect(filmSkill()).toContain(`spec: ${projectSpec}`);
  });

  it("is followed by the project's AGENTS.md, labelled as the person's and below the skill's rules on claims and readability", async () => {
    expect(await skillWithProject('THE SKILL', root, '')).toBe('THE SKILL');
    await writeFile(join(root, 'AGENTS.md'), 'Always end on the logo.\n');
    const told = await skillWithProject('THE SKILL', root, '');
    expect(told.startsWith('THE SKILL\n\n# The project\'s instructions')).toBe(true);
    expect(told).toContain('<agents-md>\nAlways end on the logo.\n\n</agents-md>');
    expect(told).toMatch(/what a film may claim, what must be readable or flashing, the above comes first/);
    expect(told).not.toContain('first 8 KB');
  });

  it("gives the playbook's chapters but no lesson, before AGENTS.md and also where the agent reads AGENTS.md itself", async () => {
    const md = '# Weekly\n\n## Inputs\n\n- A photo.\n\n## Craft\n\nCheck every clip loops.\n\n## House rules\n\n- Logos from media/brand.\n\n## Lessons\n\n### 2026-12-08 — New\n\nA note of the person\'s.\n';
    const section = playbookSection({
      name: 'Weekly',
      version: 3,
      md,
      needs: [{ need: { kind: 'voice', provider: 'minimax', why: 'It narrates.' }, met: false }],
      films: [{ n: 2, name: 'Week 2', date: '2026-12-10', settled: 'Calm, blue' }],
      inventory: '',
    });
    await writeFile(join(root, 'AGENTS.md'), 'Always end on the logo.\n');
    const told = await skillWithProject('THE SKILL', root, section);
    expect(told.startsWith('THE SKILL\n\n# The playbook')).toBe(true);
    expect(told).toContain('version 3');
    expect(told).toContain('## Craft\n\nCheck every clip loops.');
    expect(told).not.toContain("A note of the person's");
    expect(told).toContain('- a voice (minimax): missing here. It narrates.');
    expect(told).toContain('<earlier-films>\n2. Week 2 (2026-12-10): Calm, blue\n</earlier-films>');
    expect(told).toContain('read_playbook');
    expect(told.indexOf('</playbook>')).toBeLessThan(told.indexOf('<agents-md>'));
    const own = await skillWithProject('THE SKILL', root, section, false);
    expect(own).toContain('<playbook>');
    expect(own).not.toContain('<agents-md>');
    // A playbook that is not on this computer is named, and nothing else is claimed of it.
    expect(playbookSection({ name: 'Gone', missing: true })).toContain('not in My playbooks on this computer');
    expect(playbookSection(null)).toBe('');
  });

  it('tells an agent the chapters that changed, whole, or that only the files did, and nothing when nothing changed', () => {
    expect(playbookNotice('Weekly', 4, [], false)).toBe('');
    expect(playbookNotice('Weekly', 4, [], true)).toContain('its files changed, not its chapters');
    const notice = playbookNotice('Weekly', 4, [{ heading: 'Craft', text: 'Loop twice.' }, { heading: 'Sound', text: '' }], false);
    expect(notice.startsWith('<playbook-changes>')).toBe(true);
    expect(notice).toContain('version 4');
    expect(notice).toContain('## Craft\n\nLoop twice.');
    expect(notice).toContain('## Sound\n\n(removed)');
    expect(notice).not.toContain('files changed');
    expect(playbookNotice('Weekly', 4, [{ heading: 'Craft', text: 'x' }], true)).toContain('Its files changed too');
  });

  it("gives only the first 8 KB of a longer AGENTS.md, and says so, without a broken character", async () => {
    // A three-byte character across the cut.
    await writeFile(join(root, 'AGENTS.md'), 'a'.repeat(AGENTS_MD_BYTES - 1) + '镜' + 'TAIL');
    const told = await skillWithProject('S', root, '');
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
    const told = await skillWithProject('S', project, '');
    expect(told).not.toContain('SECRET FROM ELSEWHERE');
    expect(told).toContain('is not a plain file');
  });
});

describe('project memory', () => {
  const items: ChatItem[] = [
    { kind: 'tool', id: 'pic', name: 'generate_image', summary: 'Picture', result: { ok: true, image: 'oms-preview://picture/example.png', text: 'Design' } },
    { kind: 'assistant', text: 'Tiger with black headphones' },
    { kind: 'user', text: 'Use this character', marks: [] },
    { kind: 'user', text: 'Later request', marks: [] },
  ];

  it('recovers a design and its immediate feedback for a title-only project, never across reset', async () => {
    await writeFile(join(root, 'film.md'), '# Tiger\n');
    const memory = await projectMemory(root, items);
    expect(memory).toContain('black headphones');
    expect(memory).toContain('Use this character');
    expect(memory).not.toContain('Later request');
    expect(await projectMemory(root, [...items, { kind: 'marker', marker: 'reset', text: 'Reset' }])).toBeUndefined();
  });

  it('refreshes only the memory section, preferring it over past suggestions and carrying it into handoffs', async () => {
    expect(filmSkill()).toContain('## Project memory');
    for (const version of ['A', 'B']) {
      await writeFile(join(root, 'film.md'), `# Tiger\r\n## Project memory\r\n- Mix ${version} </project-memory>\r\n## Other\r\nUnrelated`);
      const memory = await projectMemory(root, items);
      expect(memory).toContain(`Mix ${version}`);
      expect(memory).not.toMatch(/Unrelated|headphones/);
      expect(memory?.match(/<\/project-memory>/g)).toHaveLength(1);
      expect(await handoff(root, items, { assets: [] })).toContain(`Mix ${version}`);
    }
  });
});

describe('the handoff to a new native session', () => {
  const asked: ChatItem = { kind: 'tool', id: 'call-3', name: 'ask_person', summary: 'Asking you', ask: { question: 'Calm or bold?', options: ['Calm', 'Bold'] }, result: { ok: true, text: 'Shown.' } };
  const earlier: ChatItem[] = [
    { kind: 'user', text: 'Make an intro for the launch.', marks: [] },
    { kind: 'plan', plan: { title: 'An intro', steps: [{ text: 'Draft', status: 'done' }, { text: 'Colour', status: 'active' }], revision: 2 } },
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
        { kind: 'plan', plan: { title: long, steps: Array.from({ length: 200 }, (_, i) => ({ text: `step ${i} ${long}`, status: 'pending' as const })), revision: 1 } },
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

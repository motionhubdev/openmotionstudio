// The film (docs/tech/architecture.md, "The film"): `film.tsx` at the project's root, a
// React component that draws a <Film> of <Scene>s from @motionhub/runtime, each of <Layer>s
// and <Line>s; the scenes' durations are its length, and `film` gives its size and rate:
//
//   export const film = {width: 1920, height: 1080, fps: 30};
//   export default function Main() { return <Film><Scene id="intro" duration={4}>…</Scene></Film>; }
//
// The Studio bundles it with esbuild into .oms/build/film.js, leaving React and
// the runtime to the preview core (src/preview/core.tsx) and bundling three.js from its own copy,
// and plays, stills and exports it from there; the faces of the project's motions go beside it in fonts.css.

import { skill } from '../plugins/registry';
import type { BuildContext, BuildOptions, Message, Plugin } from 'esbuild';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { copyFile, lstat, open, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { type BuildResult, type ChatItem, openQuestion } from '../../shared/api';
import { motionFaces } from '../motions';
import { STATE_DIR } from '../project';
import { fileId, referenceList } from '../references';
import { isReferenceVideo } from '../../shared/api';
import STARTER from './starter.tsx.txt?raw';
import { log, logFailure } from '../log';
import { projectTemplate } from '../project';
import { seriesInventory } from './series';

// Load the unpacked API as well as its executable: esbuild resolves its child relative to its own entry point.
// A child process cannot execute a path inside app.asar, even when Electron can read that virtual path.
const require = createRequire(__filename);
const bundlerEntry = require.resolve('esbuild').replace(/([/\\])app\.asar([/\\])/, '$1app.asar.unpacked$2');
log('bundler.load', { entry: bundlerEntry });
const { build, context, formatMessages } = require(bundlerEntry) as typeof import('esbuild');

/**
 * What the agent is told about making a film: the film skill plugin (plugins/skill/film/SKILL.md, ADR 0028), read with
 * the plugins at start.
 */
export const filmSkill = (): string => skill('film');

/** The project's own instructions to coding agents, at its root, by the convention most of them share. */
export const AGENTS_MD = 'AGENTS.md';
/** How much of AGENTS.md an agent is given in its instructions: about 2,000 tokens; it reads the rest when it needs it. */
export const AGENTS_MD_BYTES = 8 * 1024;

/**
 * The first `bytes` of a file the person wrote in the project, never through a symbolic link: undefined when there is
 * none, 'not-a-file' when it is a link or a folder, else its text, `cut` when there was more.
 */
async function readHead(path: string, bytes: number): Promise<undefined | 'not-a-file' | { text: string; cut: boolean }> {
  const found = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw new Error(`The project's ${basename(path)} could not be read: ${error.message}`);
  });
  if (!found) return undefined;
  if (!found.isFile()) return 'not-a-file';
  const file = await open(path, 'r');
  let read: Buffer;
  try {
    const head = await file.read(Buffer.alloc(bytes + 1), 0, bytes + 1, 0);
    read = head.buffer.subarray(0, head.bytesRead);
  } finally {
    await file.close();
  }
  // A cut through a character drops what is left of it.
  return { text: new TextDecoder().decode(read.subarray(0, bytes)).replace(/\uFFFD$/, ''), cut: read.length > bytes };
}

/**
 * The film skill and, after it, the project's AGENTS.md as the person wrote it, read at the start of each turn for an
 * agent that does not read it itself: its first AGENTS_MD_BYTES, never through a symbolic link. The skill's rules on
 * what a film may claim, what must be readable and flashing come before it (ADR 0026), as before a motion's.
 */
export async function skillWithProject(skill: string, dir: string, agentsMd = true): Promise<string> {
  const withSeries = skill + (await seriesSection(dir));
  if (!agentsMd) return withSeries;
  const read = await readHead(join(dir, AGENTS_MD), AGENTS_MD_BYTES);
  if (!read) return withSeries;
  const heading = `${withSeries}\n\n# The project's instructions\n\n`;
  if (read === 'not-a-file') return `${heading}The project's ${AGENTS_MD} is not a plain file (a symbolic link, say), so the Studio does not read it. If the person asks about it, say so.\n`;
  return (
    heading +
    `The person's ${AGENTS_MD} at the project's root, as they wrote it. Follow it in this project, as you follow a motion's rules: ` +
    `where it disagrees with the above on what a film may claim, what must be readable or flashing, the above comes first.` +
    (read.cut ? ` Only its first ${AGENTS_MD_BYTES / 1024} KB is here; read the rest of the file when you need it.` : '') +
    `\n\n<agents-md>\n${read.text}\n</agents-md>\n`
  );
}

/**
 * What an agent replies to the person in: the language they use the Studio in, whatever language the project's files
 * (SERIES.md, AGENTS.md) are in, which otherwise lead it. The film's own words stay in the film's language.
 */
export function replyLanguage(tag: 'en' | 'zh-CN'): string {
  const name = tag === 'zh-CN' ? 'Simplified Chinese (简体中文)' : 'English';
  return `\n\n# Language\n\nThe person uses the Studio in ${name}. Write every reply, question, plan and suggestion to them in ${name}, even where the project's files are in another language. The film's own words (its captions, narration and on-screen text) stay in the language the film is in.\n`;
}

/** A template's method and checklist (templates.ts, ADR 0047), at the project's root of a film made from one. */
export const SERIES_MD = 'SERIES.md';
/** What the person's films made from the template learned, a dated section each, beside SERIES.md. */
export const LESSONS_MD = 'LESSONS.md';
/**
 * How much of SERIES.md and LESSONS.md together an agent is given (about 1,500 tokens, as each turn carries it), and the
 * most read of each.
 */
const SERIES_MD_CHARS = 6 * 1024;
const SERIES_MD_BYTES = 64 * 1024;

/**
 * SERIES.md as an agent is given it: whole when short; else its sections up to `most` characters, cut where a section
 * starts, and the headings of the rest, for the agent to read from the file when its work comes to them.
 */
export function seriesShare(text: string, most = SERIES_MD_CHARS): { text: string; rest: string[] } {
  if (text.length <= most) return { text, rest: [] };
  const starts = [...text.matchAll(/^#{1,3} .+$/gm)].map((match) => match.index ?? 0);
  const cut = starts.filter((at) => at > 0 && at <= most).pop() ?? most;
  const rest = [...text.slice(cut).matchAll(/^(#{1,3}) (.+)$/gm)].map((match) => `${'  '.repeat(match[1]!.length - 1)}- ${match[2]!.trim()}`);
  return { text: text.slice(0, cut).trimEnd(), rest };
}

/**
 * LESSONS.md as an agent is given it: its `## ` sections newest (last) first, whole, while they fit in `most`
 * characters, and the headings of the rest.
 */
export function lessonsShare(text: string, most: number): { text: string; rest: string[] } {
  const sections = text.split(/^(?=## )/m).filter((part) => part.startsWith('## ')).map((part) => part.trimEnd()).reverse();
  const given: string[] = [];
  const rest: string[] = [];
  let used = 0;
  for (const section of sections) {
    if (!rest.length && used + section.length + 2 <= most) {
      given.push(section);
      used += section.length + 2;
    } else rest.push(`- ${section.split('\n')[0]!.slice(3).trim()}`);
  }
  return { text: given.join('\n\n'), rest };
}

/** How many of LESSONS.md's `## ` sections, the newest first, an agent is given whole beside SERIES.md `series`. */
export function lessonsGiven(series: string, lessons: string): number {
  const all = lessons.split(/^(?=## )/m).filter((part) => part.startsWith('## ')).length;
  return all - lessonsShare(lessons, SERIES_MD_CHARS - seriesShare(series).text.length).rest.length;
}

/**
 * The project's SERIES.md and LESSONS.md for every agent, which none reads by itself: the method and checklist of the
 * template the film was made from, and what the person's earlier films learned (ADR 0047). Empty for a project of no
 * template.
 */
async function seriesSection(dir: string): Promise<string> {
  const read = await readHead(join(dir, SERIES_MD), SERIES_MD_BYTES).catch(() => undefined);
  if (!read || read === 'not-a-file') return '';
  const lessonsRead = await readHead(join(dir, LESSONS_MD), SERIES_MD_BYTES).catch(() => undefined);
  const lessonsText = lessonsRead && lessonsRead !== 'not-a-file' ? lessonsRead.text : '';
  const origin = await projectTemplate(dir).catch(() => null);
  const mine = !origin || origin.from === 'mine';
  const inventory = await seriesInventory(dir).catch(() => '');
  const share = seriesShare(read.text);
  const lessons = lessonsShare(lessonsText, SERIES_MD_CHARS - share.text.length);
  return (
    `\n\n# The template\n\nThis film was made from a template. ${SERIES_MD} at the project's root is its method and checklist, and ${LESSONS_MD} what the person's earlier films made from it learned: ` +
    `follow both as the person's own instructions. When the film is done, add what it taught at the end of ${LESSONS_MD}, one section each, headed \`## YYYY-MM-DD — what was learned\`, ` +
    (mine
      ? `change ${SERIES_MD}'s method or checklist where the film did, `
      : `and leave ${SERIES_MD} as it is: it is the template's maker's, and a change to it stays in this film; `) +
    `then offer the person update_template to carry it back for the next film.` +
    (share.rest.length || read.cut ? ` Only the start of ${SERIES_MD} is here: read the rest of the file before the work its sections are about.` : '') +
    `\n\n<series-md>\n${share.text}\n</series-md>\n` +
    (share.rest.length ? `\nThe rest of ${SERIES_MD}, by its headings:\n${share.rest.join('\n')}\n` : '') +
    (lessons.text ? `\n<lessons-md>\n${lessons.text}\n</lessons-md>\n` : '') +
    (lessons.rest.length ? `\nOlder lessons in ${LESSONS_MD}, by their headings; read the file when one may apply:\n${lessons.rest.join('\n')}\n` : '') +
    (inventory ? `\n## What the template already has\n\nRead from the project now, not from ${SERIES_MD}.\n\n${inventory}\n` : '')
  );
}

/** The film's brief, which the agent writes at the project's root before a new film (creator-workflow.md). */
export const FILM_MD = 'film.md';
/** What starts the handoff's text, so the agent reads it as the Studio's and not as the person's message. */
export const HANDOFF_TAG = '<handoff>';
/**
 * The most a handoff holds, in characters: the size of AGENTS.md's share (AGENTS_MD_BYTES), about 2,000 tokens, under
 * 1% of the smallest window an agent here runs in. It goes with the first message of every new native session, so it
 * says where things are, briefly, and the agent reads the files themselves for the rest. Each part has its own share,
 * so a long brief cannot crowd out the request or the plan; the shares and the headings fit within the whole.
 */
export const HANDOFF_CHARS = 8 * 1024;
const SHARES = { brief: 3.5 * 1024, request: 1024, plan: 1024, question: 512, files: 1024 };

/** A text cut to `chars`, saying so. */
const within = (text: string, chars: number): string => (text.length <= chars ? text : `${text.slice(0, chars - 1).trimEnd()}…`);

/**
 * What a new native session is given of a conversation it did not have (agent-harness.md, "Continuity across
 * agents"): built from the project and the panel's items, never from an agent's own transcript. `earlier` is the
 * conversation before the message it goes with: the latest request in it, the last plan, and the question that
 * message answers (shared/api.ts openQuestion). The film's brief is `film.md`'s first share, read as AGENTS.md is;
 * the files are the film, the assets it uses (`assets`, paths in the project) and the latest export. At most
 * HANDOFF_CHARS.
 */
export async function handoff(dir: string, earlier: ChatItem[], artifacts: { assets: string[]; exported?: string }): Promise<string> {
  const parts: string[] = [];
  const brief = await readHead(join(dir, FILM_MD), SHARES.brief);
  if (brief === 'not-a-file') parts.push(`## ${FILM_MD}\n\nIt is not a plain file, so the Studio did not read it.`);
  else if (brief?.text.trim()) parts.push(`## ${FILM_MD}, the film's brief${brief.cut ? ' (its start; read the file for the rest)' : ''}\n\n${brief.text.trim()}`);
  const request = earlier.findLast((item) => item.kind === 'user');
  if (request?.text.trim()) parts.push(`## The person's latest request before this message\n\n${within(request.text.trim(), SHARES.request)}`);
  const plan = earlier.findLast((item) => item.kind === 'plan');
  if (plan?.kind === 'plan') {
    const steps = plan.plan.steps.map((step) => `- [${step.status}] ${step.text}`).join('\n');
    parts.push(within(`## The plan as it last stood\n\n${plan.plan.goal ? `${plan.plan.goal}\n\n` : ''}${steps}`, SHARES.plan));
  }
  const asked = openQuestion(earlier);
  if (asked) parts.push(within(`## The question put to the person, which this message may answer\n\n${asked.ask.question}${asked.ask.options.length ? `\nOptions: ${asked.ask.options.join(' · ')}` : ''}`, SHARES.question));
  // The film and its export first, then the assets it uses, whole lines while they fit, and how many more there are.
  const files = [`- ${FILM}: the film`, ...(artifacts.exported ? [within(`- ${artifacts.exported}: the latest export`, SHARES.files / 4)] : [])];
  let listed = 0;
  // Room is kept for the line saying how many more there are.
  for (; listed < artifacts.assets.length; listed++) {
    const line = `- ${artifacts.assets[listed]}`;
    if (files.join('\n').length + line.length + 48 > SHARES.files) break;
    files.push(line);
  }
  if (listed < artifacts.assets.length) files.push(`- and ${artifacts.assets.length - listed} more assets the film uses`);
  parts.push(`## The project's files\n\n${files.join('\n')}`);
  const text =
    `${HANDOFF_TAG}\nThis project's conversation began before this session, in a session that is gone or with another agent, so you do not have it. ` +
    `What the Studio keeps of it is below, for you to read first; it is not the person's message, which follows. Read the files for what you need.\n\n` +
    `${parts.join('\n\n')}\n</handoff>`;
  return within(text, HANDOFF_CHARS);
}

export const FILM = 'film.tsx';
/** Where a project's film is bundled to. A function, so this module reads STATE_DIR only once it is defined. */
export const buildDir = (dir: string): string => join(dir, STATE_DIR, 'build');

/** The stylesheet of the project's motions' faces, beside the bundle (motions.ts motionFaces). */
export const FACES = 'fonts.css';

/** What the preview core provides; everything else a film imports is bundled. */
const PROVIDED = ['react', 'react/jsx-runtime', '@motionhub/runtime'];

/**
 * three.js, which a motion's parts may import with its subpaths (motionhub's SPEC.md, "react/parts"): the Studio's own copy,
 * at the version motionhub's player pins, bundled into a film that imports it. Read from outside app.asar, which esbuild's
 * process cannot read (electron-builder.yml unpacks it); a project's own node_modules does not replace it.
 */
const threeModules = dirname(dirname(dirname(require.resolve('three')))).replace(/([/\\])app\.asar([/\\])/, '$1app.asar.unpacked$2');
const THREE = Symbol('three');
const studioThree: Plugin = {
  name: 'studio-three',
  setup(build) {
    build.onResolve({ filter: /^three(\/|$)/ }, (args) =>
      args.pluginData === THREE ? undefined : build.resolve(args.path, { kind: args.kind, resolveDir: threeModules, pluginData: THREE }),
    );
  },
};

/**
 * The Studio's own state (`.oms/`: history, conversations, the build, reference videos) is never part of a film: an
 * import that resolves inside it fails the build, so no export or web player can carry it (ADR 0027).
 */
const STUDY_ONLY = 'A reference video is for study only: draw the shot instead.';
export const STATE_IMPORT_ERROR = `A film cannot use the Studio's own files in .oms/. ${STUDY_ONLY}`;
function stateGuard(dir: string): Plugin {
  return {
    name: 'studio-state',
    setup(build) {
      // The project as the file system names it: esbuild hands onLoad real paths (macOS's /var is /private/var).
      // macOS's and Windows's file systems ignore case, so .OMS is .oms there; Linux's do not.
      const fold = (path: string) => (process.platform === 'win32' || process.platform === 'darwin' ? path.toLowerCase() : path);
      let state = '';
      /** The project's references by size: a video of the same size is hashed to tell a copy from another clip. */
      let bySize = new Map<number, { id: string; name: string }[]>();
      build.onStart(async () => {
        state = fold(join(await realpath(dir).catch(() => resolve(dir)), STATE_DIR));
        bySize = new Map();
        let list;
        try {
          list = await referenceList(dir);
        } catch (error) {
          // a list it cannot read would let a copied reference through: the film waits until it reads again
          return { errors: [{ text: `${(error as Error).message}. Fix or delete that file to build the film again.` }] };
        }
        for (const ref of list.references) bySize.set(ref.bytes, [...(bySize.get(ref.bytes) ?? []), ref]);
        return undefined;
      });
      build.onLoad({ filter: /.*/ }, async (args) => {
        // Both sides as the file system names them: on Windows a path may hold a short 8.3 name (RUNNER~1) that
        // realpath writes out in full, so the module's path is resolved too before they are compared.
        const path = fold(await realpath(args.path).catch(() => args.path));
        if (path === state || path.startsWith(state + sep)) return { errors: [{ text: STATE_IMPORT_ERROR }] };
        // A reference copied out of .oms/ (a shell can) is still a reference.
        const same = bySize.size && isReferenceVideo(args.path) ? bySize.get((await stat(args.path)).size) : undefined;
        if (!same) return undefined;
        const id = await fileId(args.path);
        const copied = same.find((ref) => ref.id === id);
        return copied ? { errors: [{ text: `This file is a copy of the reference video ${copied.name}. ${STUDY_ONLY}` }] } : undefined;
      });
    },
  };
}

/**
 * The kinds of file a film may import, served beside its bundle. A model is a .glb, which holds its meshes and textures
 * in one file; a .gltf is not, since it names its buffers and images as files of their own that a bundled URL loses.
 */
const ASSETS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.svg',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp4',
  '.mov',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.glb',
];

/** Whether a folder holds a film. */
export const hasFilm = (dir: string): boolean => existsSync(join(dir, FILM));


/** Starts a film in the project: writes film.tsx unless there is one. */
export async function startFilm(dir: string): Promise<void> {
  const file = join(dir, FILM);
  if (existsSync(file)) return;
  await writeFile(file, STARTER);
}

export const formatted = async (messages: Message[]): Promise<string[]> =>
  messages.length ? await formatMessages(messages, { kind: 'error', color: false }) : [];

/**
 * An esbuild plugin that numbers each build of `dir` into `output` and reports its errors to `onBuilt`, with the files
 * the bundler read for it (its metafile's inputs, relative to `dir`; none for a build that failed before reading).
 */
export function reporter(onBuilt: (result: BuildResult, inputs: string[]) => void, dir: string, output = buildDir(dir)): Plugin {
  let version = 0;
  return {
    name: 'report',
    setup(build) {
      build.onEnd(async (result) => {
        const errors = await formatted(result.errors);
        version++;
        if (!errors.length) {
          await copyFile(join(output, 'film.js'), join(output, `film-${version}.js`));
          // The motions' faces, which the preview page loads before the film; a face that is not one is said, not loaded.
          const faces = await motionFaces(dir);
          for (const reason of faces.skipped) console.warn(`A motion's face was left out: ${reason}`);
          await writeFile(join(output, FACES), faces.css);
        }
        onBuilt({ ok: errors.length === 0, version, errors }, Object.keys(result.metafile?.inputs ?? {}));
      });
    },
  };
}

/** Files a film may import, served beside its bundle. */
export const ASSET_LOADERS = Object.fromEntries(ASSETS.map((ext) => [ext, 'file' as const]));

function filmOptions(dir: string, output: string, plugins: Plugin[] = []): BuildOptions {
  return {
    absWorkingDir: dir,
    entryPoints: [FILM],
    outfile: join(output, 'film.js'),
    bundle: true,
    format: 'iife',
    globalName: '__omsFilm',
    platform: 'browser',
    target: 'chrome130',
    jsx: 'automatic',
    external: PROVIDED,
    loader: ASSET_LOADERS,
    publicPath: 'build',
    sourcemap: 'inline',
    // What the build read: the content revision a verification is kept against (verify.ts).
    metafile: true,
    logLevel: 'silent',
    plugins: [stateGuard(dir), studioThree, ...plugins],
  };
}

/** A CLI invocation builds in its own directory so an open Studio keeps its current bundle. */
export async function buildFilmOnce(dir: string, output: string): Promise<BuildResult> {
  let built: BuildResult | undefined;
  const failed = (error: unknown): BuildResult => ({ ok: false, version: 1, errors: [error instanceof Error ? error.message : String(error)] });
  try {
    await build(filmOptions(dir, output, [reporter((result) => { built = result; }, dir, output)]));
  } catch (error) {
    // esbuild rejects a failed build after the reporter heard its formatted errors; anything else failed before it.
    return built ?? failed(error);
  }
  return built ?? failed(new Error('The film build reported no result.'));
}

/**
 * Bundles film.tsx and keeps it bundled: every change to a file it imports rebuilds it,
 * and `onBuilt` hears each result. Returns the context, to dispose when the project closes.
 */
export async function watchFilm(dir: string, onBuilt: (result: BuildResult, inputs: string[]) => void): Promise<BuildContext> {
  log('film.build-start', { projectPath: dir });
  try {
    const ctx = await context(filmOptions(dir, buildDir(dir), [reporter(onBuilt, dir)]));
    await ctx.watch();
    return ctx;
  } catch (error) {
    logFailure('film.bundler-failed', error, { projectPath: dir });
    throw error;
  }
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Where generated `line` and `column` (1-based, as a stack gives them) came from, by a source map's mappings. */
export function sourceAt(map: { sources: string[]; mappings: string }, line: number, column: number): { source: string; line: number; column: number } | null {
  const lines = map.mappings.split(';');
  // Each field is relative to the one before it, across lines for all but the generated column.
  let source = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  let found: { source: string; line: number; column: number } | null = null;
  for (let l = 0; l < lines.length && l < line; l++) {
    let generated = 0;
    for (const segment of lines[l]!.split(',')) {
      if (!segment) continue;
      const fields: number[] = [];
      let value = 0;
      let shift = 0;
      for (const char of segment) {
        const digit = BASE64.indexOf(char);
        value += (digit & 31) << shift;
        if (digit & 32) shift += 5;
        else {
          fields.push(value & 1 ? -(value >> 1) : value >> 1);
          value = 0;
          shift = 0;
        }
      }
      generated += fields[0] ?? 0;
      if (fields.length < 4) continue;
      source += fields[1]!;
      sourceLine += fields[2]!;
      sourceColumn += fields[3]!;
      if (l === line - 1 && generated <= column - 1) found = { source: map.sources[source] ?? '?', line: sourceLine + 1, column: sourceColumn + 1 };
    }
  }
  return found;
}

/**
 * A page's error as the person can act on it: its first line and where in the project's own sources it was thrown,
 * from the first frame of its stack in the film's bundle (`bundle`, with its inline source map), the rest of the
 * stack left out; a source is named from the project folder `dir`. Without such a frame, its first line alone.
 */
export async function located(text: string, bundle: string, dir: string): Promise<string> {
  const [first, ...stack] = text.split('\n');
  const frame = stack.join('\n').match(/film(?:-\d+)?\.js:(\d+):(\d+)/);
  if (!frame) return text.includes('\n    at ') ? first! : text;
  try {
    const code = await readFile(bundle, 'utf8');
    const inline = /\/\/# sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)\s*$/.exec(code);
    if (!inline) return first!;
    const at = sourceAt(JSON.parse(Buffer.from(inline[1]!, 'base64').toString('utf8')), Number(frame[1]), Number(frame[2]));
    if (!at) return first!;
    // Both by their real paths: a project reached through a link (macOS's /var is /private/var) is still its own.
    const file = resolve(dirname(bundle), at.source);
    const source = relative(await realpath(dir), await realpath(file).catch(() => file)).split(sep).join('/');
    return `${first} (at ${source}:${at.line}:${at.column})`;
  } catch {
    return first!;
  }
}

// A film as a Remotion project (docs/tech/architecture.md, "Export"): the project's own files as they are, and beside them a
// Remotion entry whose one composition draws the film inside @motionhub/remotion's <MotionProvider>, each scene in a
// Series.Sequence of its own written on its own line (Remotion Studio tells sequences apart by where they are written), so the
// scenes are named clips on its timeline. Their lengths come from film.tsx; the scenes themselves are the ones the film had
// when it was exported, and filmMetadata says so when they no longer are. The film's sounds play through the binding's
// <FilmAudio>, each file copied into public/ under its path in the film, where Remotion's staticFile finds it; a narrated film's
// speech (each voiced line's length, words and clip) is src/voice.json, given to the provider and the film so the lines are timed
// as the Studio times them, its clips copied into public/voice/. Nothing is installed or run: the person runs npm and Remotion
// themselves, under Remotion's licence.

import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import type { FilmInfo } from '../../shared/preview';
import { soundPlace } from '../../shared/sound';
import { safePreviewFile } from './serve';
import { STATE_DIR, ignore, requireEmpty } from '../project';

/** The versions an exported project starts from: Remotion 4, and the motionhub packages whose <Film> draws in its <Sequence>s. */
export const REMOTION_DEPENDENCIES: Record<string, string> = {
  '@motionhub/remotion': '0.8.1',
  '@motionhub/runtime': '0.14.0',
  '@remotion/cli': '4.0.542',
  react: '19.3.1',
  'react-dom': '19.3.1',
  remotion: '4.0.542',
  // What the Studio bundles for a motion's real-3D parts (film.ts), at the same version.
  three: '0.187.0',
};

/** What of a project is not copied: the Studio's state, installed packages and git's own. */
const LEFT_OUT = new Set([STATE_DIR, 'node_modules', '.git']);

/** A Remotion composition id from a project's name: letters, digits and dashes. */
export const compositionId = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'film';

const ROOT = (id: string, scenes: string[]) => {
  const literal = (text: string) => JSON.stringify(text);
  const sequences = scenes
    .map((scene) => `      <Series.Sequence name={${literal(scene)}} durationInFrames={frames[${literal(scene)}]}>{scene(${literal(scene)})}</Series.Sequence>`)
    .join('\n');
  return `// The Remotion composition of the film in ../film.tsx, written by OpenMotionStudio. Each scene of the film is drawn in a
// Series.Sequence of its own, so the scenes are named clips on Remotion Studio's timeline; their lengths come from film.tsx.
import {Composition, Series} from 'remotion';
import {FilmScene} from '@motionhub/runtime';
import {FilmAudio, MotionProvider, filmMetadata, sceneFrames} from '@motionhub/remotion';
import Main, {film as frame} from '../film';
// Each voiced line's speech, by id: its length, its words' times, and its clip in public/ ({} when the film is not narrated).
import voice from './voice.json';

const film = {...frame, voice};

/** The film's scenes, in order. A scene added to, taken out of or moved in film.tsx is changed here and in the Series too. */
const SCENES = [${scenes.map(literal).join(', ')}];

const frames = sceneFrames(Main, film);
const scene = (id: string) => (
  <FilmScene id={id}>
    <Main />
  </FilmScene>
);

const Film = () => (
  <MotionProvider tokens={{}} root={false} voice={voice}>
    {/* The film's sounds and narration, on the film's frames: each file is in public/, under its path in the film. */}
    <FilmAudio component={Main} film={film} />
    <Series>
${sequences}
    </Series>
  </MotionProvider>
);

export const Root = () => (
  <Composition
    id="${id}"
    component={Film}
    durationInFrames={1}
    fps={film.fps ?? 30}
    width={film.width ?? 1920}
    height={film.height ?? 1080}
    calculateMetadata={() => filmMetadata(Main, film, SCENES)}
  />
);
`;
};

const INDEX = `import {registerRoot} from 'remotion';
import {Root} from './Root';

registerRoot(Root);
`;

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    jsx: 'react-jsx',
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    skipLibCheck: true,
  },
};

const README = (name: string, id: string) => `# ${name}

A film made in OpenMotionStudio, as a Remotion project. Each scene is a \`Series.Sequence\` in \`src/Root.tsx\`, named by its id.

\`\`\`bash
npm install
npx remotion studio
npx remotion render ${id} out/${id}.mp4
\`\`\`

The film is \`film.tsx\`, unchanged: a \`<Film>\` of \`<Scene>\`s from \`@motionhub/runtime\`. \`src/Root.tsx\` draws each scene in a
\`Series.Sequence\` of its own and takes every length from \`film.tsx\`. A scene added to, taken out of or moved in \`film.tsx\` is
added, taken out or moved in \`SCENES\` and the \`Series\` in \`src/Root.tsx\` too; until it is, Remotion says which.
What the film loads with \`useAsset\` (a model) holds Remotion's render until it has loaded, so no frame is rendered without it; a
load that fails or still runs after 60 s stops the render with an error naming it.

An MP4 the Studio exports carries an AI-content label in its metadata when its narration holds speech a voice service or a
clone said; a video Remotion renders from this project carries none. Where that is so, say it where you publish the video.

Remotion has its own licence: free for individuals and for companies of up to three people, a company licence beyond
(https://remotion.dev/license).
`;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error(`${basename(file)} is not JSON: ${(error as Error).message}`);
  }
}

/** A narrated film's speech as the exported project gives it to the binding: each voiced line's, with its clip. */
export type ExportedSpeech = Record<string, FilmInfo['speech'][string] & { src: string }>;

/** The speech of each line the film says in its voice, with its clip, from the film as the preview has it. */
export const exportedSpeech = (film: Pick<FilmInfo, 'speech' | 'narration'>): ExportedSpeech =>
  Object.fromEntries(film.narration.filter((n) => film.speech[n.line]).map((n) => [n.line, { ...film.speech[n.line]!, src: n.src }]));

/**
 * Writes the film in `dir` as a Remotion project into `out`, a folder that is empty or does not exist yet and is not inside the
 * project. A package.json the project has keeps its own dependencies, with Remotion's added; a tsconfig.json or README.md it has
 * is kept as it is. Each of `sounds` (the film's <Sound> srcs) and each clip of `speech` that is a file in the project is copied
 * into public/ under its path, for <FilmAudio>; `speech` is src/voice.json. Returns the composition's id.
 */
export async function writeRemotionProject(
  dir: string,
  out: string,
  name: string,
  scenes: string[],
  sounds: string[] = [],
  speech: ExportedSpeech = {},
): Promise<string> {
  if (!scenes.length) throw new Error('The film has no scenes to export.');
  const project = resolve(dir);
  const target = resolve(out);
  if (target === project || target.startsWith(project + sep)) throw new Error('Export the Remotion project to a folder outside the film’s own.');
  await requireEmpty(target);
  await mkdir(target, { recursive: true });
  await cp(project, target, {
    recursive: true,
    filter: (source) => {
      const top = relative(project, source).split(sep)[0];
      return !top || !LEFT_OUT.has(top);
    },
  });

  const id = compositionId(name);
  const manifest = (await readJson(join(target, 'package.json'))) ?? {};
  const dependencies = { ...(manifest.dependencies as Record<string, string> | undefined), ...REMOTION_DEPENDENCIES };
  await writeFile(
    join(target, 'package.json'),
    json({
      ...manifest,
      name: manifest.name ?? id.toLowerCase(),
      private: true,
      scripts: { ...(manifest.scripts as Record<string, string> | undefined), studio: 'remotion studio', render: `remotion render ${id}` },
      dependencies,
    }),
  );
  await mkdir(join(target, 'src'), { recursive: true });
  await writeFile(join(target, 'src', 'index.ts'), INDEX);
  await writeFile(join(target, 'src', 'Root.tsx'), ROOT(id, scenes));
  await writeFile(join(target, 'src', 'voice.json'), json(speech));
  if (!(await readJson(join(target, 'tsconfig.json')))) await writeFile(join(target, 'tsconfig.json'), json(TSCONFIG));
  try {
    await writeFile(join(target, 'README.md'), README(name, id), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  for (const src of new Set([...sounds, ...Object.values(speech).map((line) => line.src)])) {
    const place = soundPlace(src);
    if (place?.root !== 'project') continue;
    const file = await safePreviewFile(project, place.path, true).catch(() => null);
    if (!file) throw new Error(`${src} is no file in the project, so the Remotion project could not play it.`);
    await mkdir(dirname(join(target, 'public', place.path)), { recursive: true });
    await copyFile(file, join(target, 'public', place.path));
  }
  await ignore(target, ['node_modules/', 'out/']);
  return id;
}

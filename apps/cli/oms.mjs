#!/usr/bin/env node
import { constants, existsSync } from 'node:fs';
import { cp, copyFile, stat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = dirname(fileURLToPath(import.meta.url));
const usage = 'oms install <claude|codex> [--skill <name>] | reference compare <video> <trial...> --at <s,s,...> | reference <video> [--from <s> --to <s>] [--track <x,y>] [--detail] | init <folder> | check <folder> [--json] | confirm <folder> <reminder> | playbook list | playbook new <playbook> <folder> | playbook save <folder> --name <name> [--description <text>] [--leave <folder,…>] [--markdown <PLAYBOOK.md>] | playbook rule <folder> --rule <text> [--because <text>] | playbook pack <playbook|folder> [--out <file.omp>] [--rules] [--lessons] [--fill <film folder>] | playbook import <file.omp> --yes [--update | --keep-both] | still <folder> --at <seconds> --out <new.png> | render <folder> --out <new.mp4> [--preset <original|web|speech|broadcast>] | player <folder> --out <new folder> | pack <folder> [--out <file.oms>] [--with-playbook [--rules] [--lessons]] | preview <folder> [--port <n>] | motion search <words…> [--json] | motion use <@scope/slug> <folder> | sound <folder> --cues <at:role,…> --seconds <s> --out <new.wav> [--motion <id>] | media search <image|video|sound> <words…> | media use <id> <folder> --name <name> [--from <s>] [--seconds <s>] | font <folder> --family <name[:400,400i,700]>… [--weights 400,700] | voice <folder> [--recording <file> [--transcribe <minimax|openai|elevenlabs>] | --clips <folder>] [--no-pauses] [--no-fillers] [--denoise] | voice --list <minimax|elevenlabs|openai|azure>';

/** `oms motion search <words…> [--json]` and `oms motion use <@scope/slug> <folder>`: motions from motionhub, on demand. */
async function motion(args) {
  const { values, positionals } = parseArgs({ args, options: { json: { type: 'boolean' } }, allowPositionals: true });
  const [action, ...rest] = positionals;
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  if (action === 'search') {
    const found = await worker.searchMotions(rest.join(' '));
    if (values.json) return console.log(JSON.stringify(found));
    if (!found.length) return console.log(`No motion has any of those words. The words motions are tagged with: ${(await worker.motionWords()).slice(0, 40).join(', ')}. Or run oms motion search with none to list them all.`);
    for (const m of found) console.log(`${m.id}: ${m.name}. ${m.line}${m.fit ? ` For: ${m.fit}` : ''}`);
    return;
  }
  if (action === 'use' && rest.length === 2) {
    const used = await worker.useMotion(resolve(rest[1]), rest[0]);
    return console.log(`Took ${used.id} into ${used.path}. Read its MOTION.md and tokens.json before drawing in it.`);
  }
  throw new Error(usage);
}

/**
 * `oms media search <image|video|sound> <words…>` and `oms media use <id> <folder> --name <name> [--from <s>] [--seconds <s>]`:
 * pictures, clips and sounds a film may use commercially, from Wikimedia Commons and Openverse, taken into media/ with
 * their credit in media/credits.json.
 */
async function media(args) {
  const { values, positionals } = parseArgs({ args, options: { name: { type: 'string' }, from: { type: 'string' }, seconds: { type: 'string' } }, allowPositionals: true });
  const [action, ...rest] = positionals;
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  if (action === 'search' && rest.length >= 2) {
    const found = await worker.searchMedia(rest[0], rest.slice(1).join(' '));
    if (!found.length) return console.log('Nothing under a licence a film may use commercially: try other words, fewer or more general, or draw it.');
    found.forEach((f, i) => console.log(worker.describeFind(f, i + 1)));
    return console.log('Take one with: oms media use <id> "<folder>" --name <name> [--from <s> --seconds <s>]');
  }
  if (action === 'use' && rest.length === 2 && values.name) {
    const number = (text) => (text === undefined ? undefined : Number(text));
    const taken = await worker.useMedia(resolve(rest[1]), rest[0], values.name, { from: number(values.from), seconds: number(values.seconds) });
    return console.log(worker.takenReport(taken).join('\n'));
  }
  throw new Error(usage);
}

/**
 * `oms sound <folder> --cues <at:role,…> --seconds <s> --out <new.wav> [--motion <id>]`: the project's motion's sound
 * for those cues, a track the film's length, written as a new WAV inside the project (--out is a path from the current
 * directory, as still's and render's are) for a <Sound> to play.
 */
async function sound(args) {
  const { values, positionals } = parseArgs({ args, options: { cues: { type: 'string' }, seconds: { type: 'string' }, out: { type: 'string' }, motion: { type: 'string' } }, allowPositionals: true });
  if (positionals.length !== 1 || !values.cues || !values.seconds || !values.out?.toLowerCase().endsWith('.wav')) throw new Error(usage);
  const dir = resolve(positionals[0]);
  // Like still's and render's, --out is a path from where oms runs; the track must be inside the project.
  const file = resolve(values.out);
  if (!file.startsWith(dir + sep)) throw new Error(`${file} is outside the project ${dir}: a film plays only its own files. Give a path inside it, as "${join(positionals[0], 'media', 'effects.wav')}".`);
  if (existsSync(file)) throw new Error(`${file} is there already: name a new file.`);
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  const { motion, wav, report } = await worker.effectsTrack(dir, worker.parseCues(values.cues), Number(values.seconds), values.motion);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, wav, { flag: 'wx' });
  const src = relative(dir, file).split(sep).join('/');
  const db = (value) => (value === -Infinity ? 'silent' : `${value.toFixed(1)} dBFS`);
  console.log(`Wrote ${src} from ${motion}'s sound (roles: ${report.roles.join(', ')}). Play it across the film: <Sound src="${src}" />`);
  console.log(`Track: peak ${db(report.peak)}, average ${db(report.rms)}.`);
  for (const cue of report.cues) console.log(`  ${cue.at}s ${cue.role}${cue.dur ? ` (${cue.dur}s)` : ''}: peak ${db(cue.peak)}${cue.silent ? '  <- not heard: its voice made no sound here' : ''}`);
}

/**
 * `oms font <folder> --family <name> [--weights 400,700]`: a face from Google Fonts cut to the characters the film
 * writes (its sources and what it imports from outside the project), into its media/fonts/ with its licence; run again
 * when the words change.
 */
async function font(args) {
  const { values, positionals } = parseArgs({ args, options: { family: { type: 'string', multiple: true }, weights: { type: 'string' } }, allowPositionals: true });
  if (positionals.length !== 1 || !values.family?.length) throw new Error(usage);
  const dir = resolve(positionals[0]);
  if (!existsSync(join(dir, 'film.tsx'))) throw new Error(`${dir} holds no film.tsx: name the project folder.`);
  // A weight, or an italic as 400i.
  const weightsOf = (text) => text.split(',').map((w) => (/i/.test(w) ? w.trim() : Number(w.trim())));
  // Each --family as "Name" (in --weights, 400 and 700 without) or "Name:300,500,500i".
  const asked = values.family.map((given) => {
    const at = given.lastIndexOf(':');
    return at > 0 ? { family: given.slice(0, at), weights: weightsOf(given.slice(at + 1)) } : { family: given, weights: weightsOf(values.weights ?? '400,700') };
  });
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  const ofl = await readFile(worker.OFL, 'utf8');
  const name = (file) => file.replace(/^.*\//, '').replace(/\.ttf$/, '').replace(/-/g, '_').replace(/^(\d)/, '_$1');
  const declared = [];
  const scratch = await mkdtemp(join(tmpdir(), 'oms-font-'));
  try {
    for (const { family, weights } of asked) {
      const { files, characters, licence, unbuilt } = await worker.font(dir, scratch, family, weights, ofl);
      console.log(`Wrote ${files.join(', ')}: ${family} cut to the ${characters} characters the ${unbuilt ? 'project' : 'film'} writes (${licence}).`);
      if (unbuilt) console.warn(`The film does not build, so words it imports from outside its folder are not in this face; run this again once it builds:\n${unbuilt}`);
      for (const file of files.filter((f) => f.endsWith('.ttf'))) {
        const [, weight, italic] = /-(\d+)(-italic)?\.ttf$/.exec(file);
        declared.push({ family, file, weight, style: italic ? 'italic' : 'normal' });
      }
    }
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 4 });
  }
  console.log('Run this again when the words change. Declare them where the film draws:');
  for (const { file } of declared) console.log(`  import ${name(file)} from './${file}';`);
  console.log('  <style>{`');
  for (const { family, file, weight, style } of declared) console.log(`    @font-face { font-family: '${family}'; font-weight: ${weight}; font-style: ${style}; src: url(\${${name(file)}}); }`);
  console.log('  `}</style>');
}

/**
 * `oms voice <folder>`: the film's lines spoken in its <Film voice> into voice/, only those whose words changed, with the
 * key from the environment. `oms voice --list <provider>`: the voices that provider offers.
 */
async function voice(args) {
  const { values, positionals } = parseArgs({ args, options: { list: { type: 'string' }, recording: { type: 'string' }, transcribe: { type: 'string' }, clips: { type: 'string' }, 'no-pauses': { type: 'boolean' }, 'no-fillers': { type: 'boolean' }, denoise: { type: 'boolean' } }, allowPositionals: true });
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  if (values.list) {
    if (positionals.length || !worker.voiceIds().includes(values.list)) throw new Error(usage);
    try {
      // A tab after the voice, which may hold blanks and brackets itself (minimax:Chinese (Mandarin)_News_Anchor).
      for (const choice of await worker.voices(values.list)) console.log(`${values.list}:${choice.id}${choice.name && choice.name !== choice.id ? `\t${choice.name}` : ''}${choice.language ? `\t(${choice.language})` : ''}`);
    } finally {
      await worker.closePlugins();
    }
    return;
  }
  // A recording's or clips' cleaning, over the project's own (.oms/voice.json).
  const flags = { ...(values['no-pauses'] ? { pauses: false } : {}), ...(values['no-fillers'] ? { fillers: false } : {}), ...(values.denoise ? { denoise: true } : {}) };
  if (positionals.length !== 1 || (values.transcribe && !values.recording) || (values.clips && values.recording) || (Object.keys(flags).length && !values.recording && !values.clips)) throw new Error(usage);
  const dir = resolve(positionals[0]);
  const scratch = await mkdtemp(join(tmpdir(), 'oms-voice-'));
  try {
    if (values.clips) {
      const done = await worker.clips(dir, scratch, resolve(values.clips), flags);
      return console.log([...worker.takesReport(done, values.clips), 'Run oms check: each line now lasts as long as its clip.'].join('\n'));
    }
    if (values.recording) {
      const done = await worker.record(dir, scratch, resolve(values.recording), values.transcribe, flags, (text) => console.error(text));
      return console.log(worker.recordingReport(done, values.recording).join('\n'));
    }
    const done = await worker.voice(dir, scratch, (n, of) => process.stderr.isTTY && process.stderr.write(`\rSpeaking ${n}/${of}`));
    if (process.stderr.isTTY) process.stderr.write('\n');
    console.log(`Spoke ${done.spoken} line${done.spoken === 1 ? '' : 's'} (${done.characters} characters, ${done.seconds.toFixed(1)} s of speech) into voice/; ${done.kept} kept as they were. Run oms check: each voiced line now lasts as long as its speech.`);
    for (const m of done.misread ?? []) console.log(`warning: in line ${m.line}, the voice read "${m.written}" as "${m.said}". Write it so it cannot be read otherwise: a word every line should say one way in <Film say={{…}}>, one line's own in a <Say as>, or spell it out. Then voice again.`);
  } finally {
    await worker.closePlugins();
    await rm(scratch, { recursive: true, force: true, maxRetries: 4 });
  }
}

/**
 * `oms playbook list | new <playbook> <folder> | save <folder> --name <name> | rule <folder> --rule <text> |
 * pack <playbook> [--out <file.omp>] | import <file.omp> --yes`:
 * playbooks (ADR 0047, 0050, 0053, 0054), built in or in My playbooks (~/.oms/playbooks), each film started from its files
 * and reading its PLAYBOOK.md where it lives in My playbooks: its method and the person's House rules.
 */
async function playbook(args) {
  const { values, positionals } = parseArgs({ args, options: { name: { type: 'string' }, description: { type: 'string' }, leave: { type: 'string' }, markdown: { type: 'string' }, rule: { type: 'string' }, because: { type: 'string' }, out: { type: 'string' }, yes: { type: 'boolean' }, update: { type: 'boolean' }, 'keep-both': { type: 'boolean' }, rules: { type: 'boolean' }, lessons: { type: 'boolean' }, fill: { type: 'string' } }, allowPositionals: true });
  const [action, ...rest] = positionals;
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  if (action === 'list' && !rest.length) {
    for (const t of await worker.builtinPlaybooks()) console.log(`${t.id}\tbuilt in\tv${t.version}\t${t.name} — ${t.summary}`);
    for (const t of await worker.listPlaybooks()) console.log(`${t.folder}\t${t.origin.from === 'mine' ? 'mine' : `from ${t.origin.from} ${t.origin.id}`}\tv${t.version}\t${t.updated}\t${t.name}${t.summary ? ` — ${t.summary}` : ''}`);
    return;
  }
  if (action === 'new' && rest.length === 2) {
    const made = await worker.newFromPlaybook(await worker.namedSource(rest[0]), resolve(rest[1]));
    console.log(resolve(rest[1]));
    const md = join(worker.playbookLibrary(), made.folder, 'PLAYBOOK.md');
    return console.error(`A new film from ${made.name}, version ${made.version}. Its PLAYBOOK.md stays in My playbooks, at ${md}: read it first (its method and the person's House rules), and never copy it into the project.`);
  }
  if (action === 'save' && rest.length === 1 && values.name) {
    const leave = values.leave ? values.leave.split(',').map((f) => f.trim()).filter(Boolean) : [];
    // A playbook carries its cover: the film's, taken now if the project has none.
    const scratch = await mkdtemp(join(tmpdir(), 'oms-cover-'));
    try {
      await worker.keepCover(resolve(rest[0]), scratch);
    } finally {
      await rm(scratch, { recursive: true, force: true, maxRetries: 4 });
    }
    // The PLAYBOOK.md the agent drafted with the person (as draft_playbook's markdown); the needs the Studio reads from the film.
    const markdown = values.markdown ? await readFile(resolve(values.markdown), 'utf8') : undefined;
    const needs = await worker.inferNeeds(resolve(rest[0]));
    const { playbook: saved, left, unmet } = await worker.savePlaybook(resolve(rest[0]), { name: values.name, summary: values.description ?? '', leave, needs, ...(markdown ? { markdown } : {}) });
    console.log(saved.folder);
    if (left.length) console.error(`Left out, as an episode's own footage (over 20 MB): ${left.join(', ')}.`);
    if (unmet.length) console.error(`Its code names media the playbook does not keep, which a new film replaces first (its agent is told): ${unmet.join(', ')}.`);
    return console.error(`Saved the playbook "${saved.name}". Its method is written in ${join(worker.playbookLibrary(), saved.folder, 'PLAYBOOK.md')}, or on its page in the Studio.`);
  }
  if (action === 'rule' && rest.length === 1 && values.rule) {
    // A rule for every later film, which the person said yes to in the conversation: written at once (ADR 0054).
    const film = await worker.filmPlaybook(resolve(rest[0]));
    if (!film) throw new Error(`${rest[0]} was not made from a playbook.`);
    if (!film.folder) throw new Error(`The playbook "${film.origin.name ?? film.origin.id}" is not in My playbooks on this computer.`);
    const bullet = worker.ruleBullet(values.rule, values.because ?? '');
    await worker.addPlaybookRule(film.folder, bullet, basename(resolve(rest[0])));
    console.log(bullet);
    return console.error(`The House rules of "${film.playbook.name}" have the rule: every later film follows it.`);
  }
  if (action === 'pack' && rest.length === 1) {
    // A playbook's folder by its path, else one of My playbooks or a built-in one by its name.
    let folder = resolve(rest[0]);
    if (!existsSync(join(folder, 'playbook.json'))) {
      const source = await worker.namedSource(rest[0]);
      folder = 'from' in source ? worker.builtinFolder(source.id) : join(worker.playbookLibrary(), source.folder);
      if (!existsSync(join(folder, 'playbook.json'))) throw new Error(`No playbook is at ${rest[0]}: name a playbook's folder, or one oms playbook list names.`);
    }
    const out = resolve(values.out ?? `${folder.split(/[\\/]/).filter(Boolean).pop()}.omp`);
    // --fill: a film made from the playbook whose media fill what its files name and do not keep, into the pack alone.
    const bytes = await worker.packPlaybook(folder, { rules: !!values.rules, lessons: !!values.lessons }, values.fill ? resolve(values.fill) : undefined);
    await writeFile(`${out}.partial`, bytes);
    const { rename } = await import('node:fs/promises');
    await rename(`${out}.partial`, out);
    console.log(out);
    return console.error(`Packed ${(bytes.length / 1024 / 1024).toFixed(1)} MB: its playbook.json, its PLAYBOOK.md (${values.rules ? 'with' : 'without'} your House rules, ${values.lessons ? 'with' : 'without'} your lessons), its cover and files/.`);
  }
  if (action === 'import' && rest.length === 1) {
    const warning = 'A playbook holds code the preview and export run, and a PLAYBOOK.md every film’s agent follows, which can direct its commands. Import one only from someone you trust.';
    if (!values.yes) throw new Error(`${warning} Run again with --yes to import ${rest[0]}.`);
    const { readFile, stat } = await import('node:fs/promises');
    if ((await stat(resolve(rest[0]))).size > worker.OMP_MOST) throw new Error(`${rest[0]} is larger than ${worker.OMP_MOST / 1024 / 1024} MB.`);
    const bytes = await readFile(resolve(rest[0]));
    // One of an id here already (ADR 0056) waits for --update (its next version) or --keep-both.
    const { here, version } = await worker.peekPlaybook(bytes);
    if (values.update && values['keep-both']) throw new Error('Give --update or --keep-both, not both.');
    if (here && !values.update && !values['keep-both']) throw new Error(`"${here.name}" is in My playbooks already, as version ${here.version} (the file has version ${version}). Run again with --update to make it its next version (yours is kept among its versions), or --keep-both.`);
    const installed = await worker.installPlaybook(bytes, 'mine', undefined, undefined, here ? (values.update ? 'update' : 'both') : undefined);
    console.log(installed.folder);
    return console.error(`${here && values.update ? 'Updated' : 'Imported'} "${installed.name}" in My playbooks: oms playbook new ${installed.folder} <folder> starts a film from it.`);
  }
  throw new Error(usage);
}

async function run() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help') return console.log(usage);
  if (command === 'reference' && args[0] === 'compare' && args.length>1) {
    const {positionals,values}=parseArgs({args:args.slice(1),allowPositionals:true,options:{at:{type:'string'}}});
    if (!values.at || positionals.length<2) throw new Error('Use oms reference compare <video> <trial...> --at <s,s,...>');
    const worker=createRequire(import.meta.url)(join(root,'dist/worker.cjs'));
    const [source,...trials]=positionals.map(p=>resolve(p));
    const times=values.at.split(',').map(s=>s.trim()?Number(s):NaN);
    return console.log(JSON.stringify(await worker.compareTrials(source,trials,times)));
  }
  if (command === 'reference') {
    const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { from: { type: 'string' }, to: { type: 'string' }, track: { type: 'string' }, detail: { type: 'boolean' } } });
    if (positionals.length !== 1) throw new Error('Use oms reference <video> [--from <s> --to <s>] [--track <x,y>] [--detail]');
    const file = resolve(positionals[0]);
    if (!(await stat(file)).isFile()) throw new Error('Expected a local video file.');
    const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
    const report = await worker.scanVideo(file, Number(values.from ?? 0), values.to === undefined ? undefined : Number(values.to),
      values.track?.split(',').map(x => x.trim() ? Number(x) : NaN), values.detail);
    return console.log(JSON.stringify(report));
  }
  if (command === 'motion') return motion(args);
  if (command === 'media') return media(args);
  if (command === 'sound') return sound(args);
  if (command === 'font') return font(args);
  if (command === 'voice') return voice(args);
  if (command === 'playbook') return playbook(args);
  if (command === 'confirm') {
    // The person's word that a reminder of check (a licence, a number's source) is seen to: kept until what it is about changes.
    if (args.length !== 2) throw new Error(usage);
    const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
    await worker.confirmReminder(resolve(args[0]), args[1]);
    return console.log(`Confirmed ${args[1]}: check leaves it out until what it is about changes.`);
  }
  const options = command === 'install' ? { skill: { type: 'string' } }
    : command === 'still' ? { at: { type: 'string' }, out: { type: 'string' } }
    : command === 'render' ? { out: { type: 'string' }, preset: { type: 'string' } }
    : command === 'player' ? { out: { type: 'string' } }
    : command === 'pack' ? { out: { type: 'string' }, 'with-playbook': { type: 'boolean' }, rules: { type: 'boolean' }, lessons: { type: 'boolean' } }
    : command === 'preview' ? { port: { type: 'string' } }
    : command === 'check' ? { json: { type: 'boolean' } } : {};
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
  if (positionals.length !== 1) throw new Error(usage);
  const [target] = positionals;
  if (command === 'install') {
    const homes = { claude: process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
      codex: process.env.CODEX_HOME || join(homedir(), '.codex') };
    if (!Object.hasOwn(homes, target)) throw new Error(usage);
    const skills = join(homes[target], 'skills');
    const name = values.skill ?? 'oms';
    const source = existsSync(join(root, 'worker.ts'))
      ? join(root, '../../skills') : join(root, 'dist/skills');
    if (!/^oms(?:-[a-z0-9]+)*$/.test(name) || !existsSync(join(source, name, 'SKILL.md'))) throw new Error('Unknown OMS skill.');
    const dest = join(skills, name);
    await mkdir(skills, { recursive: true });
    await mkdir(dest).catch(error => {
      if (error.code === 'EEXIST') throw new Error(`OMS is already installed in ${dest}. To install this version, move that folder aside and run this again.`);
      throw error;
    });
    try {
      // The skill folder is whole as it is: its film format and example film are in it, as `npx skills add` takes it.
      await cp(join(source, name), dest, { recursive: true });
    } catch (error) {
      await rm(dest, { recursive: true, force: true });
      throw error;
    }
    return console.log(dest);
  }
  const dir = resolve(target);
  if (command === 'init') {
    await mkdir(dir, { recursive: true });
    if ((await readdir(dir)).length) throw new Error('Choose an empty or new project folder.');
    await copyFile(join(root, 'dist/starter.tsx'), join(dir, 'film.tsx'), constants.COPYFILE_EXCL);
    // What oms and the Studio make beside the film, never its own media: renders, their subtitles and stills at the top
    // of the folder, and the Studio's state.
    await writeFile(join(dir, '.gitignore'), '/*.mp4\n/*.srt\n/*.png\n.oms/\n', { flag: 'wx' });
    return console.log(dir);
  }
  if (command === 'pack') {
    // The film as one file for the Studio's Import (ADR 0019): beside the folder unless --out names another place.
    const out = resolve(values.out ?? `${dir}.oms`);
    const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
    if ((values.rules || values.lessons) && !values['with-playbook']) throw new Error('--rules and --lessons go with --with-playbook: they say what of the playbook the film file carries.');
    // --with-playbook: the playbook the film was made from goes in (ADR 0056), its House rules and lessons only when asked.
    const carry = values['with-playbook'] ? { rules: !!values.rules, lessons: !!values.lessons } : undefined;
    const { files, bytes, leftOut } = await worker.pack(dir, out, carry);
    console.log(out);
    const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
    if (leftOut.length) console.error(`Left out ${leftOut.map((folder) => `${folder.path} (${mb(folder.bytes)})`).join(', ')}: a film keeps nothing in a folder whose name starts with a dot.`);
    const playbook = carry ? ` It carries its playbook${carry.rules || carry.lessons ? `, with your ${[carry.rules && 'House rules', carry.lessons && 'lessons'].filter(Boolean).join(' and ')}` : ''}.` : '';
    return console.error(`Packed ${files} file${files === 1 ? '' : 's'} (${mb(bytes)}).${playbook} In OpenMotionStudio, Import project opens it as a new project; renders, stills, dot-folders and the Studio's state but the playbook it names are left out.`);
  }
  if (!['still', 'check', 'render', 'player', 'preview'].includes(command)) throw new Error(usage);
  if (command === 'player' && !values.out) throw new Error(usage);
  const port = values.port === undefined ? 4173 : Number(values.port);
  if (command === 'preview' && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new Error(usage);
  if (command === 'render') {
    if (!values.out?.toLowerCase().endsWith('.mp4')) throw new Error(usage);
    // A render is moved into place whole; it never replaces a video, or the subtitles beside it.
    const subtitles = resolve(values.out).replace(/\.mp4$/i, '') + '.srt';
    for (const file of [resolve(values.out), subtitles]) if (existsSync(file)) throw new Error(`${file} is there already: name a new file.`);
  }
  if (command === 'still' && (!values.at?.trim() || !Number.isFinite(Number(values.at)) || !values.out?.toLowerCase().endsWith('.png'))) throw new Error(usage);
  // The worker builds the film with the Studio's own code and draws it in headless Chrome (worker.ts, chrome.ts).
  const worker = createRequire(import.meta.url)(join(root, 'dist/worker.cjs'));
  const scratch = await mkdtemp(join(tmpdir(), 'oms-preview-'));
  try {
    if (command === 'render') {
      let shown = -1;
      // Ctrl-C stops the render cleanly: its Chromes closed, its finished segments kept for the next run.
      const stop = new AbortController();
      process.once('SIGINT', () => stop.abort());
      const { drawnOn } = await worker.render(dir, scratch, resolve(values.out), (done) => {
        const percent = Math.floor(done * 100);
        if (percent !== shown && process.stderr.isTTY) process.stderr.write(`\rRendering ${(shown = percent)}%`);
      }, stop.signal, values.preset);
      if (process.stderr.isTTY) process.stderr.write('\n');
      console.error(`Drawn on ${drawnOn}. OMS_RENDER_GPU=0 draws on the CPU, =1 on the GPU.`);
      return console.log(resolve(values.out));
    }
    if (command === 'player') {
      const { soundtrack } = await worker.player(dir, scratch, resolve(values.out));
      console.log(resolve(values.out));
      return console.error(`A web player${soundtrack ? ', with its soundtrack' : ''}: put the folder on any static web host and open index.html, or open it here with \`oms preview "${target}"\`.`);
    }
    if (command === 'preview') {
      const stop = await worker.preview(dir, scratch, port, (text) => console.error(text));
      console.log(`http://127.0.0.1:${port}/`);
      console.error('Playing; it builds again when a file in the project changes. Ctrl-C stops it.');
      await new Promise((done) => process.once('SIGINT', done));
      return await stop();
    }
    if (command === 'still') {
      const png = await worker.still(dir, scratch, Number(values.at));
      await writeFile(resolve(values.out), png, { flag: 'wx' });
      return console.log(resolve(values.out));
    }
    const review = await worker.check(dir, scratch);
    if (values.json) console.log(JSON.stringify(review));
    else {
      console.log(`Checked ${review.checkedFrames} frames${review.film ? ' of ' + review.film.seconds + 's' : ''}.`);
      for (const issue of review.issues)
        console.log(issue.kind === 'reminder' ? `reminder: ${issue.text} Once you have, oms confirm "${target}" ${issue.id}.` : `${issue.severity}: ${issue.text}`);
    }
    if (review.issues.some(issue => issue.severity === 'error')) process.exitCode = 1;
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 4 });
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });

// Drives the built Studio for a look at it: launches Electron with a throwaway profile (so the person's recent
// projects and settings are untouched), opens an example or a project folder, runs the steps given and exits.
//
//   node drive.mjs <shots-dir> [example | folder | file.oms] [step ...]
//
// example: kinetic (default), explainer, data, music, ranking or event; or the path of a project folder, opened where it is; or a film file
// (.oms), taken in through Home's Import project into the throwaway workspace. Steps run in order:
//   ss:<name>        screenshot to <shots-dir>/<name>.png
//   key:<key>        press a key (Playwright names: Space, ArrowRight, Backslash, BracketLeft, ...)
//   click:<css>      click the first element matching the selector, through the DOM
//   tap:<css>        click it with the mouse, as a person would: what needs a gesture (full screen) needs this
//   hover:<css>      move the mouse over it (and leave it there for the next steps)
//   drag:<css>@<a>-<b>  drag the mouse across it, from a to b as shares of its width (0.2-0.4), at its middle height
//   wait:<ms>        wait
//   eval:<js>        evaluate an expression in the window and print its value as JSON
//   theme:<scheme>   dark, light or system: the colour scheme the window draws in
//   size:<w>x<h>     resize the window
//   boxes            print the workspace's panels' boxes as JSON
//   agent:<kind>     make the project talk to built-in, claude or codex (its agent.json), and open it again
//   send:<text>      send a message and wait for the turn to end: a real turn, on the person's own sign-in or key
//   file:<path>      print a file of the open project (e.g. .oms/usage.jsonl)
//   put:<from>=<to>  copy a local file into the open project at <to> (a new film.tsx is built), e.g. a sound into media/
//   export:<file>    export the film as an MP4 to <file>, the save dialog answered by the step, and wait for it
//   remotion:<dir>   export the film as a Remotion project into <dir> (empty or new), the folder dialog answered
//   session:<file>   put a conversation (the built-in agent's messages, as .oms/session.json holds them, or the panel's items) in
//                    the open project, then close it and open it again from the launcher's recents, so it shows
//   stills:<n>       the same with a made-up conversation: one turn that looked at <n> stills of the film
// With no steps it takes ss:workspace and prints boxes.
//
// playwright-core is not a dependency of the repository: OMS_PLAYWRIGHT names a folder where it is installed.
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const pwDir = process.env.OMS_PLAYWRIGHT;
if (!pwDir) throw new Error('Set OMS_PLAYWRIGHT to a folder with playwright-core installed (npm i playwright-core).');
const { _electron: electron } = createRequire(path.join(path.resolve(pwDir), 'package.json'))('playwright-core');

const [, , outArg, example = 'kinetic', ...given] = process.argv;
if (!outArg) throw new Error('usage: node drive.mjs <shots-dir> [example] [step ...]');
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });
const steps = given.length ? given : ['ss:workspace', 'boxes'];

const appDir = path.resolve(import.meta.dirname, '../../../apps/desktop');
const packagedExecutable = process.env.OMS_EXECUTABLE;
if (!packagedExecutable && !fs.existsSync(path.join(appDir, 'out', 'main'))) throw new Error('No build: run `pnpm build` at the repository root first.');
const dist = path.join(appDir, 'node_modules', 'electron', 'dist');
/** A project folder given in place of an example, opened where it is (its own files are the Studio's to change). */
const folder = fs.existsSync(example) && fs.statSync(example).isDirectory() ? path.resolve(example) : null;
const bin = packagedExecutable ? path.resolve(packagedExecutable) :
  process.platform === 'win32'
    ? path.join(dist, 'electron.exe')
    : process.platform === 'darwin'
      ? path.join(dist, 'Electron.app', 'Contents', 'MacOS', 'Electron')
      : path.join(dist, 'electron');
if (!fs.existsSync(bin)) throw new Error('No Electron: run `pnpm --filter ./apps/desktop exec install-electron` once.');

/** A conversation of one turn that looked at `n` stills: the picture on the stage, cut from a screenshot of the window. */
async function lookedAt(page, n) {
  const box = await page.$eval('.stage .plate', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const data = (await page.screenshot({ clip: box, type: 'jpeg', quality: 70 })).toString('base64');
  const uses = Array.from({ length: n }, (_, i) => ({ type: 'tool_use', id: `still-${i}`, name: 'still', input: { time: i } }));
  const results = uses.map((use) => ({
    type: 'tool_result',
    tool_use_id: use.id,
    content: [
      { type: 'text', text: `The frame at ${use.input.time} s.` },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
    ],
  }));
  return [
    { role: 'user', content: 'Check each second of the film.' },
    { role: 'assistant', content: uses },
    { role: 'user', content: results },
    { role: 'assistant', content: 'Every second reads cleanly; nothing overlaps.' },
  ];
}

/**
 * Waits for an opened project to settle: its frame drawn, and its agent known. The assistant is drawn again once the
 * agent is known, which drops anything done in it before.
 */
async function settled(page) {
  await page.waitForSelector('.stage .plate', { timeout: 30_000 }).catch(() => console.log('note: no frame drawn (does the film build?)'));
  // Polled from here: the app's CSP refuses the eval page.waitForFunction runs on.
  const finding = () => page.evaluate(() => !!document.querySelector('.assistant')?.textContent?.includes('Finding the agent'));
  const until = Date.now() + 30_000;
  while ((await finding()) && Date.now() < until) await page.waitForTimeout(200);
  if (await finding()) console.log('note: the agent is still being looked for');
  await page.waitForTimeout(300);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oms-profile-'));
// Past the first run's walk-through, which stands in front of Home in a fresh profile.
fs.writeFileSync(
  path.join(profile, 'settings.json'),
  JSON.stringify({ providers: [], active: null, workspace: path.join(profile, 'Workspace'), preferences: { onboardingComplete: true, checkUpdatesAutomatically: false } }),
);
// The Studio opens only a folder its library knows (or one chosen in a dialog): a folder given is put there.
if (folder) fs.writeFileSync(path.join(profile, 'projects.json'), JSON.stringify([{ path: folder, lastOpened: Date.now() }]));
const args = [...(packagedExecutable ? [] : [appDir]), `--user-data-dir=${profile}`];
if (process.platform === 'linux') args.push('--no-sandbox');
// My playbooks and skills live in the home folder, not the profile: the run keeps its own inside the profile.
const env = { ...process.env, OMS_PLAYBOOKS_DIR: path.join(profile, 'playbooks'), OMS_SKILLS_DIR: process.env.OMS_SKILLS_DIR || path.join(profile, 'skills') };
let app = await electron.launch({ executablePath: bin, args, env, timeout: 60_000 });
try {
  let home = await app.firstWindow();
  let page;
  const editorPage = async () => {
    // The newest editor: one a step made (a film created from Home) comes after the one the run opened.
    for (let i = 0; i < 300; i++) {
      for (const candidate of [...app.windows()].reverse()) {
        if (candidate !== home && !candidate.isClosed() && await candidate.locator('.stage-bar').count().catch(() => 0)) return candidate;
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error('No project editor view opened.');
  };
  const restartProject = async (project) => {
    // A project session outlives its native editor window. Fixture changes on disk need a cold app restart.
    await app.close();
    app = await electron.launch({ executablePath: bin, args, env, timeout: 60_000 });
    home = await app.firstWindow();
    await home.waitForSelector('.studio-home', { timeout: 30_000 });
    await home.evaluate((path) => window.studio.openRecent(path), project);
    page = await editorPage();
    await settled(page);
  };
  const resize = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setSize(w, h), [w, h]);
  await resize(1600, 960);
  await home.waitForSelector('.studio-home', { timeout: 30_000 });
  if (folder) await home.evaluate((path) => window.studio.openRecent(path), folder);
  else if (example.toLowerCase().endsWith('.oms')) {
    // The open dialog answered with the file, as a person would pick it.
    await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, path.resolve(example));
    await home.evaluate(() => window.studio.openProject());
  } else {
    const ids = await home.evaluate(() => window.studio.playbooks().then((all) => all.filter((e) => e.place === 'builtin').map((e) => e.id)));
    if (!ids.includes(example)) throw new Error(`No built-in playbook "${example}": there are ${ids.join(', ')}, or give a project folder.`);
    await home.evaluate((id) => window.studio.newFromPlaybook({ from: 'builtin', id }), example);
  }
  page = await editorPage();
  await page.waitForSelector('.stage-bar', { timeout: 30_000 });
  await settled(page);

  for (const step of steps) {
    const at = step.indexOf(':');
    const [verb, arg] = at < 0 ? [step, ''] : [step.slice(0, at), step.slice(at + 1)];
    if (verb === 'ss') {
      const file = path.join(out, `${arg || `shot-${Date.now()}`}.png`);
      await page.screenshot({ path: file });
      console.log('screenshot:', file);
    } else if (verb === 'key') await page.keyboard.press(arg);
    else if (verb === 'page') {
      // The steps after it act on Home (the main window's page) or on the project's editor again.
      page = arg === 'home' ? home : await editorPage();
      await page.waitForTimeout(800);
    }
    else if (verb === 'click') {
      const found = await page.evaluate((s) => {
        const el = document.querySelector(s);
        el?.click();
        return !!el;
      }, arg);
      if (!found) console.log('not found:', arg);
    } else if (verb === 'tap') {
      // A real click, for what only a person's gesture may do (full screen); it lands where the element is drawn.
      await page.click(arg, { timeout: 10_000 });
      await page.mouse.move(0, 0);
    } else if (verb === 'hover') await page.hover(arg, { timeout: 10_000 });
    else if (verb === 'drag') {
      // A person's drag across an element, as the timeline's marks lane takes one: pressed, moved in steps, let go.
      const [css, span] = arg.split('@');
      const [a, b] = span.split('-').map(Number);
      const box = await page.locator(css).first().boundingBox();
      if (!box) throw new Error(`not found: ${css}`);
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width * a, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * b, y, { steps: 8 });
      await page.mouse.up();
    }
    else if (verb === 'wait') await page.waitForTimeout(Number(arg) || 500);
    else if (verb === 'eval') console.log(JSON.stringify(await page.evaluate(arg)));
    else if (verb === 'theme') {
      // The stylesheet follows prefers-color-scheme. Playwright emulates light by default, over the system's choice,
      // so the scheme is set through its emulation (system: no emulation).
      await page.emulateMedia({ colorScheme: arg === 'dark' || arg === 'light' ? arg : null });
      await page.waitForTimeout(500);
    }
    else if (verb === 'size') {
      const [w, h] = arg.split('x').map(Number);
      await resize(w, h);
      await page.waitForTimeout(500);
    } else if (verb === 'boxes') {
      console.log(
        JSON.stringify(
          await page.evaluate(() => {
            const box = (s) => {
              const r = document.querySelector(s)?.getBoundingClientRect();
              return r && { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
            };
            return Object.fromEntries(
              ['.assistant', '.stage', '.picture', '.stage-bar', '.plate', '.side', '.timeline-sheet'].map((s) => [s, box(s)]),
            );
          }),
        ),
      );
    } else if (verb === 'agent') {
      // The project's agent, as .oms/agent.json keeps it; the project is opened again to take it up.
      const project = await page.getAttribute('.topbar .name', 'title');
      fs.mkdirSync(path.join(project, '.oms'), { recursive: true });
      fs.writeFileSync(path.join(project, '.oms', 'agent.json'), JSON.stringify({ kind: arg, items: [] }));
      await restartProject(project);
    } else if (verb === 'file') {
      // A file of the open project, printed (the throwaway profile, and the project in it, go when the run ends).
      const project = await page.getAttribute('.topbar .name', 'title');
      const file = path.join(project, arg);
      console.log(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : `no file: ${arg}`);
    } else if (verb === 'send') {
      // A real turn: it runs on the agent as the person set it up, and spends their tokens.
      await page.fill('.composer textarea', arg);
      await page.press('.composer textarea', 'Enter');
      await page.waitForSelector('.agent-progress', { timeout: 30_000 }).catch(() => undefined);
      await page.waitForSelector('.agent-progress', { state: 'detached', timeout: 300_000 });
      await page.waitForTimeout(500);
    } else if (verb === 'put') {
      // A file copied into the open project: put:<local file>=<path in the project>. A new film.tsx is built at once.
      const [from, to] = arg.split('=');
      const project = await page.getAttribute('.topbar .name', 'title');
      fs.mkdirSync(path.dirname(path.join(project, to)), { recursive: true });
      fs.copyFileSync(from, path.join(project, to));
      await page.waitForTimeout(1500);
      await settled(page);
    } else if (verb === 'export') {
      // An MP4 export to <file>: the save dialog answers with it, and the step waits for the export to end.
      const file = path.resolve(arg);
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      }, file);
      const result = await page.evaluate(() => window.studio.exportFilm().then((f) => ({ file: f }), (e) => ({ error: String(e) })));
      console.log('export:', JSON.stringify(result), fs.existsSync(file) ? `${fs.statSync(file).size} bytes` : 'no file');
    } else if (verb === 'remotion') {
      // The film as a Remotion project in <folder>, empty or new: the folder dialog answers with it.
      const folder = path.resolve(arg);
      await app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      }, folder);
      const result = await page.evaluate(() => window.studio.exportRemotion().then((f) => ({ folder: f }), (e) => ({ error: String(e) })));
      console.log('remotion:', JSON.stringify(result));
    } else if (verb === 'session' || verb === 'stills') {
      const messages = verb === 'session' ? JSON.parse(fs.readFileSync(arg, 'utf8')) : await lookedAt(page, Number(arg) || 6);
      const project = await page.getAttribute('.topbar .name', 'title');
      fs.mkdirSync(path.join(project, '.oms'), { recursive: true });
      fs.writeFileSync(path.join(project, '.oms', 'session.json'), JSON.stringify(messages));
      // The panel draws the conversation's items (.oms/agent.json): a fixture of items is written there as it is,
      // and the built-in agent's messages are turned into the person's and the agent's words.
      const said = (content) => (typeof content === 'string' ? content : content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'));
      const items = messages[0]?.kind
        ? messages
        : messages.flatMap((m) => (said(m.content) ? [m.role === 'user' ? { kind: 'user', text: said(m.content), marks: [] } : { kind: 'assistant', text: said(m.content) }] : []));
      fs.writeFileSync(path.join(project, '.oms', 'agent.json'), JSON.stringify({ kind: 'built-in', items }));
      await restartProject(project);
    } else console.log('unknown step:', step);
    await page.waitForTimeout(300);
  }
} finally {
  await app.close().catch(() => {});
  fs.rmSync(profile, { recursive: true, force: true });
}

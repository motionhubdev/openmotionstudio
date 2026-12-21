import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatItem } from '../../shared/api';
import {
  agentSkills,
  checkSkillDestination,
  previewAgentSkill,
  previewSkillAddress,
  readSkillAddress,
  SKILL_BYTES,
  givenAt,
  installSkill,
  listSkills,
  namedSkillsOf,
  openSkill,
  previewSkill,
  readChips,
  readSkillFile,
  saveSkill,
  skillTurn,
  uninstallSkill,
  writeSkillFile,
} from '../skills';

let root: string;
let library: string;
const trashed: string[] = [];
const trash = async (path: string) => {
  trashed.push(path);
  await rm(path, { recursive: true, force: true });
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-skills-'));
  library = join(root, 'library');
  process.env.OMS_SKILLS_DIR = library;
  trashed.length = 0;
});
afterEach(async () => {
  delete process.env.OMS_SKILLS_DIR;
  await rm(root, { recursive: true, force: true });
});

const SKILL = `---
name: brand-acme
description: Acme's brand rules for any film about Acme.
---

# Acme

Use the orange.
`;

/** A zip of these files, each stored or deflated: what a .skill file is. */
function zipOf(files: Record<string, string>, deflate = true): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = deflate ? deflateRawSync(data) : data;
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

it('reserves built-in names for drafts, imports and renames but keeps older personal skills editable', async () => {
  const name = 'review';
  const original = SKILL.replace('brand-acme', name);
  const fields = readSkillFile(original);
  await expect(checkSkillDestination(name, null)).rejects.toThrow('built-in command');
  await expect(saveSkill(null, fields)).rejects.toThrow('built-in command');
  await saveSkill(null, readSkillFile(SKILL));
  await expect(saveSkill('brand-acme', fields)).rejects.toThrow('built-in command');
  expect((await openSkill('brand-acme')).fields.name).toBe('brand-acme');
  const folder = join(library, name);
  await mkdir(folder);
  await writeFile(join(folder, 'SKILL.md'), original);
  await expect(previewSkill(folder)).rejects.toThrow('built-in command');
  expect((await openSkill(name)).text).toBe(original);
  await saveSkill(name, { ...fields, body: 'Updated by the owner.' });
  expect((await openSkill(name)).text).toContain('Updated by the owner.');
  await saveSkill(name, { ...fields, name: 'my-review' });
  expect((await openSkill('my-review')).fields.name).toBe('my-review');
});

describe('SKILL.md', () => {
  it('reads plain, quoted and block scalars, and keeps the other keys as they were', () => {
    expect(readSkillFile(SKILL)).toMatchObject({ name: 'brand-acme', description: "Acme's brand rules for any film about Acme.", body: '# Acme\n\nUse the orange.\n', rest: '' });
    const quoted = readSkillFile(`---\nname: 'a-b'\ndescription: "Say \\"hi\\": twice"\n---\nBody`);
    expect(quoted).toMatchObject({ name: 'a-b', description: 'Say "hi": twice', body: 'Body' });
    const folded = readSkillFile(`---\nname: x\ndescription: >-\n  One line\n  and the next.\nlicense: MIT\nmetadata:\n  author: someone\n  version: "1.0"\n---\n\nBody`);
    expect(folded.description).toBe('One line and the next.');
    expect(folded.rest).toBe('license: MIT\nmetadata:\n  author: someone\n  version: "1.0"\n');
    const literal = readSkillFile(`---\ndescription: |\n  First\n  second\nname: y\n---\nBody`);
    expect(literal.description).toBe('First second');
  });

  it('reads Anthropic’s and OpenAI’s documented examples as they are', () => {
    const anthropic = `---\nname: pdf-processing\ndescription: Extract text and tables from PDF files, fill forms, merge documents. Use when working with PDF files or when the user mentions PDFs, forms, or document extraction.\n---\n\n# PDF Processing\n\n## Quick start\n\nUse pdfplumber to extract text from PDFs.\n`;
    expect(readSkillFile(anthropic).name).toBe('pdf-processing');
    const codex = `---\nname: skill-name\ndescription: Description that helps Codex select the skill\nmetadata:\n  short-description: Optional user-facing description\n---\n\nSkill instructions for the Codex agent to follow when using this skill.\n`;
    expect(readSkillFile(codex)).toMatchObject({ name: 'skill-name', rest: 'metadata:\n  short-description: Optional user-facing description\n' });
  });

  it('refuses what is not a skill, saying why', () => {
    expect(() => readSkillFile('# No front matter')).toThrow('front matter between two lines');
    expect(() => readSkillFile('---\nname: Brand\ndescription: d\n---\nb')).toThrow('lowercase letters');
    expect(() => readSkillFile('---\nname: a--b\ndescription: d\n---\nb')).toThrow('lowercase letters');
    expect(() => readSkillFile(`---\nname: ${'a'.repeat(65)}\ndescription: d\n---\nb`)).toThrow('lowercase letters');
    expect(() => readSkillFile('---\nname: a\n---\nb')).toThrow('description of at most 1024');
    expect(() => readSkillFile(`---\nname: a\ndescription: ${'d'.repeat(1025)}\n---\nb`)).toThrow('description of at most 1024');
    expect(() => readSkillFile('---\nname: a\ndescription: d\n---\n\n  \n')).toThrow('instructions after the front matter');
    expect(() => readSkillFile(`---\nname: a\ndescription: d\n---\n${'x'.repeat(SKILL_BYTES)}`)).toThrow('32 KiB');
    expect(() => readSkillFile('---\nname: a\n  - stray\nnot a key\n---\nb')).toThrow('at line 4');
    expect(() => readSkillFile('---\nname: a\ndescription: "unclosed\n---\nb')).toThrow('at line 3');
  });

  it('writes what it reads back', () => {
    const fields = { name: 'a-b', description: 'Says: "this", and #that.', body: '# Body\n\nText.\n', rest: 'license: MIT\n' };
    expect(readSkillFile(writeSkillFile(fields))).toEqual(fields);
  });
});

describe('the library', () => {
  it('saves, edits, renames and uninstalls a skill, keeping how it came', async () => {
    const made = await saveSkill(null, { name: 'brand-acme', description: 'Acme rules.', body: '# Acme\n' });
    expect(made).toMatchObject({ name: 'brand-acme', origin: { kind: 'made' } });
    await expect(saveSkill(null, { name: 'brand-acme', description: 'Again.', body: 'x' })).rejects.toThrow('already');
    await saveSkill('brand-acme', { name: 'brand-acme', description: 'Acme rules, edited.', body: '# Acme\n' });
    expect((await openSkill('brand-acme')).fields.description).toBe('Acme rules, edited.');
    const renamed = await saveSkill('brand-acme', { name: 'acme', description: 'Acme rules.', body: '# Acme\n' });
    expect(renamed.origin).toEqual({ kind: 'made' });
    expect(await readdir(library)).toEqual(expect.arrayContaining(['acme', 'library.json']));
    expect(await readdir(library)).not.toContain('brand-acme');
    expect((await listSkills()).map((s) => s.name)).toEqual(['acme']);
    await uninstallSkill('acme', trash);
    expect(trashed).toEqual([join(library, 'acme')]);
    expect(await listSkills()).toEqual([]);
    await expect(uninstallSkill('acme', trash)).rejects.toThrow('no skill');
  });

  it('keeps the front matter it does not read when a skill is edited', async () => {
    await mkdir(join(library, 'x'), { recursive: true });
    await writeFile(join(library, 'x', 'SKILL.md'), '---\nname: x\ndescription: d\nlicense: MIT\n---\nb');
    await saveSkill('x', { name: 'x', description: 'e', body: 'c' });
    expect(await readFile(join(library, 'x', 'SKILL.md'), 'utf8')).toBe('---\nname: x\ndescription: "e"\nlicense: MIT\n---\n\nc');
  });

  it('lists a broken folder with its reason, and refuses to open it', async () => {
    await mkdir(join(library, 'empty'), { recursive: true });
    await mkdir(join(library, 'wrong'), { recursive: true });
    await writeFile(join(library, 'wrong', 'SKILL.md'), SKILL);
    await mkdir(join(library, '.hidden'), { recursive: true });
    const listed = await listSkills();
    expect(listed.map((s) => [s.name, s.broken])).toEqual([
      ['empty', 'It holds no SKILL.md.'],
      ['wrong', "Its name, brand-acme, is not its folder's name."],
    ]);
    await expect(openSkill('wrong')).rejects.toThrow("not its folder's name");
    await expect(openSkill('missing')).rejects.toThrow('no skill “missing”');
    await expect(openSkill('../etc')).rejects.toThrow('lowercase letters');
  });
});

describe('installing', () => {
  it('reads a folder’s SKILL.md alone, shows it, and installs it once asked', async () => {
    const source = join(root, 'brand-acme-main');
    await mkdir(join(source, 'scripts'), { recursive: true });
    await writeFile(join(source, 'SKILL.md'), SKILL);
    await writeFile(join(source, 'scripts', 'run.py'), 'print()');
    await writeFile(join(source, 'REFERENCE.md'), 'more');
    const preview = await previewSkill(source);
    expect(preview).toMatchObject({ fields: { name: 'brand-acme' }, text: SKILL, left: ['REFERENCE.md', 'scripts/'], replaces: false, from: 'brand-acme-main' });
    expect(await listSkills()).toEqual([]);
    await expect(installSkill('another', trash)).rejects.toThrow('again');
    const installed = await installSkill(preview.id, trash);
    expect(installed.origin).toEqual({ kind: 'installed', from: 'brand-acme-main' });
    expect(await readdir(join(library, 'brand-acme'))).toEqual(['SKILL.md']);
    await expect(installSkill(preview.id, trash)).rejects.toThrow('again');
  });

  it('replaces a skill of the same name only after moving it to the trash', async () => {
    await saveSkill(null, { name: 'brand-acme', description: 'Old.', body: 'old' });
    const source = join(root, 'new');
    await mkdir(source);
    await writeFile(join(source, 'SKILL.md'), SKILL);
    const preview = await previewSkill(source);
    expect(preview.replaces).toBe(true);
    await installSkill(preview.id, trash);
    expect(trashed).toEqual([join(library, 'brand-acme')]);
    expect((await openSkill('brand-acme')).fields.description).toBe("Acme's brand rules for any film about Acme.");
  });

  it('takes the shallowest SKILL.md out of a .skill or .zip file, deflated or stored', async () => {
    const file = join(root, 'brand-acme.skill');
    const others = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`brand-acme/ref-${String(i).padStart(2, '0')}.md`, 'x']));
    await writeFile(file, zipOf({ 'brand-acme/SKILL.md': SKILL, 'brand-acme/nested/SKILL.md': SKILL, '__MACOSX/brand-acme/._SKILL.md': 'junk', ...others }));
    const preview = await previewSkill(file);
    expect(preview.text).toBe(SKILL);
    expect(preview.left).toHaveLength(21);
    expect(preview.left[0]).toBe('nested/');
    expect(preview.left.at(-1)).toBe('and 2 more');
    const stored = join(root, 'stored.zip');
    await writeFile(stored, zipOf({ 'SKILL.md': SKILL }, false));
    expect((await previewSkill(stored)).fields.name).toBe('brand-acme');
  });

  it('reads a SKILL.md under any name, and SKILL.md in any case in a folder or a zip', async () => {
    const downloaded = join(root, 'skill (1).md');
    await writeFile(downloaded, SKILL);
    const preview = await previewSkill(downloaded);
    expect(preview).toMatchObject({ fields: { name: 'brand-acme' }, text: SKILL, left: [], from: 'skill (1).md' });
    await installSkill(preview.id, trash);
    expect(await readdir(join(library, 'brand-acme'))).toEqual(['SKILL.md']);
    const big = join(root, 'big.md');
    await writeFile(big, `${SKILL}${'x'.repeat(SKILL_BYTES)}`);
    await expect(previewSkill(big)).rejects.toThrow('32 KiB');
    const lower = join(root, 'lower');
    await mkdir(lower);
    await writeFile(join(lower, 'skill.md'), SKILL);
    await writeFile(join(lower, 'notes.txt'), 'x');
    expect((await previewSkill(lower)).left).toEqual(['notes.txt']);
    const zip = join(root, 'lower.zip');
    await writeFile(zip, zipOf({ 'brand-acme/Skill.md': SKILL }));
    expect((await previewSkill(zip)).text).toBe(SKILL);
  });

  it('refuses a source that is not one skill, before reading too much', async () => {
    const two = join(root, 'two.zip');
    await writeFile(two, zipOf({ 'a/SKILL.md': SKILL, 'b/SKILL.md': SKILL }));
    await expect(previewSkill(two)).rejects.toThrow('more than one skill');
    const none = join(root, 'none.zip');
    await writeFile(none, zipOf({ 'README.md': 'x' }));
    await expect(previewSkill(none)).rejects.toThrow('no SKILL.md');
    const big = join(root, 'big.zip');
    await writeFile(big, zipOf({ 'SKILL.md': `${SKILL}${'x'.repeat(SKILL_BYTES)}` }));
    await expect(previewSkill(big)).rejects.toThrow('32 KiB');
    const garbage = join(root, 'garbage.zip');
    await writeFile(garbage, 'not a zip at all, not even close to one');
    await expect(previewSkill(garbage)).rejects.toThrow('not a zip');
    const empty = join(root, 'empty');
    await mkdir(empty);
    await expect(previewSkill(empty)).rejects.toThrow('not a skill: It holds no SKILL.md');
  });

  it('refuses a SKILL.md that is a link, unread', async () => {
    const source = join(root, 'linked');
    await mkdir(source);
    await writeFile(join(root, 'elsewhere.md'), SKILL);
    try {
      await symlink(join(root, 'elsewhere.md'), join(source, 'SKILL.md'));
    } catch {
      return; // Windows without the right to make links: nothing to check.
    }
    await expect(previewSkill(source)).rejects.toThrow('not a file');
  });
});

describe('what npx skills add is given', () => {
  it('reads the command, its flags and every source it names', () => {
    expect(readSkillAddress('vercel-labs/agent-skills')).toEqual({ kind: 'github', owner: 'vercel-labs', repo: 'agent-skills' });
    expect(readSkillAddress('npx skills add vercel-labs/agent-skills@web-design -g -y -a claude-code codex')).toEqual({ kind: 'github', owner: 'vercel-labs', repo: 'agent-skills', skill: 'web-design' });
    expect(readSkillAddress('pnpm dlx skills@latest add owner/repo --skill brand-acme --copy')).toMatchObject({ skill: 'brand-acme' });
    expect(readSkillAddress('owner/repo@v1.2.0')).toEqual({ kind: 'github', owner: 'owner', repo: 'repo', ref: 'v1.2.0' });
    expect(readSkillAddress('https://github.com/owner/repo/tree/main/skills/brand-acme')).toEqual({ kind: 'github', owner: 'owner', repo: 'repo', ref: 'main', path: 'skills/brand-acme' });
    expect(readSkillAddress('https://github.com/owner/repo/blob/main/SKILL.md')).toEqual({ kind: 'link', url: 'https://raw.githubusercontent.com/owner/repo/main/SKILL.md', archive: false });
    expect(readSkillAddress('https://example.com/a/brand.skill')).toEqual({ kind: 'link', url: 'https://example.com/a/brand.skill', archive: true });
    expect(readSkillAddress('owner/repo', 'picked')).toMatchObject({ skill: 'picked' });
    expect(() => readSkillAddress('./my-skills')).toThrow('folder on this computer');
    expect(() => readSkillAddress('http://example.com/SKILL.md')).toThrow('https');
    expect(() => readSkillAddress('owner/repo --skill a b')).toThrow('one skill at a time');
    expect(() => readSkillAddress('npx skills add')).toThrow('Paste what follows');
    expect(() => readSkillAddress('https://example.com/page')).toThrow('Paste what follows');
  });

  it('downloads a repository once, offers its skills, and shows the one chosen whole', async () => {
    const other = SKILL.replace('name: brand-acme', 'name: explainer');
    const zip = zipOf({ 'repo-main/README.md': 'x', 'repo-main/skills/brand-acme/SKILL.md': SKILL, 'repo-main/skills/brand-acme/run.py': 'x', 'repo-main/skills/explainer/skill.md': other });
    const asked: string[] = [];
    const get = (async (url: string) => {
      asked.push(url);
      return new Response(new Uint8Array(zip));
    }) as unknown as typeof fetch;
    const choices = await previewSkillAddress(readSkillAddress('owner/repo'), get);
    expect(choices).toEqual({ from: 'owner/repo', choices: [{ name: 'brand-acme', description: "Acme's brand rules for any film about Acme." }, { name: 'explainer', description: "Acme's brand rules for any film about Acme." }] });
    const preview = await previewSkillAddress(readSkillAddress('owner/repo', 'brand-acme'), get);
    expect(preview).toMatchObject({ fields: { name: 'brand-acme' }, text: SKILL, left: ['run.py'], from: 'owner/repo@brand-acme' });
    expect(asked).toEqual(['https://codeload.github.com/owner/repo/zip/HEAD']);
    await installSkill((preview as { id: string }).id, trash);
    expect((await listSkills())[0]!.origin).toEqual({ kind: 'installed', from: 'owner/repo@brand-acme' });
    const atPath = await previewSkillAddress(readSkillAddress('https://github.com/owner/repo/tree/HEAD/skills/explainer'), get);
    expect(atPath).toMatchObject({ fields: { name: 'explainer' } });
    await expect(previewSkillAddress(readSkillAddress('owner/repo@nothing-here'), get)).rejects.toThrow('There is no skill “nothing-here”');
  });

  it('says why a download failed, and reads a link to a SKILL.md', async () => {
    const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    await expect(previewSkillAddress(readSkillAddress('someone/private-thing'), missing)).rejects.toThrow('was not found. A private repository');
    const md = (async () => new Response(SKILL)) as unknown as typeof fetch;
    expect(await previewSkillAddress(readSkillAddress('https://example.com/x/SKILL.md'), md)).toMatchObject({ fields: { name: 'brand-acme' }, left: [] });
  });
});

describe('other agents\' skills', () => {
  it('lists each skill another agent keeps once, and installs one by its key', async () => {
    const home = join(root, 'home');
    await mkdir(join(home, '.agents', 'skills', 'brand-acme'), { recursive: true });
    await writeFile(join(home, '.agents', 'skills', 'brand-acme', 'SKILL.md'), SKILL);
    await mkdir(join(home, '.claude', 'skills', 'notes'), { recursive: true });
    await mkdir(join(home, '.codex', 'skills', 'explainer'), { recursive: true });
    await writeFile(join(home, '.codex', 'skills', 'explainer', 'SKILL.md'), SKILL.replace('name: brand-acme', 'name: explainer'));
    // npx skills add links an agent's folder to one copy: listed once, where it is found first.
    await symlink(join(home, '.agents', 'skills', 'brand-acme'), join(home, '.claude', 'skills', 'brand-acme'), 'junction');
    const found = await agentSkills(home);
    expect(found.map((s) => [s.name, s.where, s.installed])).toEqual([
      ['brand-acme', '~/.agents/skills', false],
      ['explainer', '~/.codex/skills', false],
    ]);
    const preview = await previewAgentSkill(found[1]!.key, home);
    expect(preview).toMatchObject({ fields: { name: 'explainer' }, from: '~/.codex/skills/explainer' });
    await expect(previewAgentSkill('0:../../etc', home)).rejects.toThrow('again');
    await expect(previewAgentSkill('9:brand-acme', home)).rejects.toThrow('again');
  });
});

describe('a conversation’s named skills', () => {
  const user = (text: string): ChatItem => ({ kind: 'user', text, marks: [] });
  const texts: Record<string, string> = { a: 'A1', b: 'B1' };
  const read = async (name: string) => ({ text: texts[name]!, digest: `d-${texts[name]}` });

  it('reads chips and agent.json tolerantly, refusing what a message cannot carry', () => {
    expect(readChips(undefined)).toEqual([]);
    expect(readChips(['a', 'b'])).toEqual(['a', 'b']);
    expect(() => readChips(['a', 'b', 'c', 'd'])).toThrow('At most three');
    expect(() => readChips(['a', 'a'])).toThrow('At most three');
    expect(() => readChips(['../x'])).toThrow('lowercase letters');
    expect(namedSkillsOf('nope')).toEqual([]);
    expect(namedSkillsOf([{ name: 'a', given: { digest: 'x', at: 2 } }, { name: 'B' }, { name: 'c', given: 'x' }])).toEqual([{ name: 'a', given: { digest: 'x', at: 2 } }, { name: 'c' }]);
  });

  it('gives a skill when named, not again, and again after a marker, a lost message or a change', async () => {
    const first = await skillTurn({ chips: ['a'], named: [], items: [], read });
    expect(first.blocks).toHaveLength(1);
    expect(first.blocks[0]).toContain('The person named the skill "a"');
    expect(first.blocks[0]).toContain('<skill name="a">\nA1\n</skill>');
    expect(first.said).toEqual({ named: ['a'] });
    expect(first.named).toEqual([{ name: 'a' }]);
    const named = givenAt(first.named, first.given, 0);
    const items = [user('first'), { kind: 'assistant', text: 'ok' } as ChatItem];

    const second = await skillTurn({ chips: ['a'], named, items, read });
    expect(second).toMatchObject({ blocks: [], given: [] });
    expect(second.said).toBeUndefined();

    for (const marker of ['compacted', 'recovered', 'switched', 'reset'] as const) {
      const again = await skillTurn({ chips: ['a'], named, items: [...items, { kind: 'marker', marker, text: '' }], read });
      expect(again.blocks[0]).toContain('again, as your session may no longer hold it');
    }
    expect((await skillTurn({ chips: ['a'], named, items: [], read })).blocks[0]).toContain('again');

    texts.a = 'A2';
    const changed = await skillTurn({ chips: ['a'], named, items, read });
    expect(changed.blocks[0]).toContain('changed since you were given it');
    expect(changed.given).toEqual([{ name: 'a', digest: 'd-A2' }]);
    texts.a = 'A1';
  });

  it('says a removal once, and keeps the chips’ order', async () => {
    const named = [{ name: 'a', given: { digest: 'd-A1', at: 0 } }];
    const turn = await skillTurn({ chips: ['b'], named, items: [user('x')], read });
    expect(turn.blocks).toEqual([expect.stringContaining('named the skill "b"'), 'The person stopped using the skill "a". Disregard it from now on.']);
    expect(turn.said).toEqual({ named: ['b'], removed: ['a'] });
    expect(turn.named).toEqual([{ name: 'b' }]);
    const both = await skillTurn({ chips: ['b', 'a'], named: [{ name: 'a', given: { digest: 'd-A1', at: 0 } }, { name: 'b', given: { digest: 'd-B1', at: 0 } }], items: [user('x')], read });
    expect(both.named.map((s) => s.name)).toEqual(['b', 'a']);
    expect(both.blocks).toEqual([]);
  });
});

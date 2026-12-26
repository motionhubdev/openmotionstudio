import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_TOOLS } from '../studio-mcp';
import { BUILTIN_COMMANDS, type BuiltinId } from '../../../shared/builtin-commands';
import { builtinGuide } from '../builtin-guides';
import { TOOLS, allowsBuiltinTool, comparisonTimes, type ToolContext, placeIn, projectPath, runTool, writablePath } from '../tools';
import { addReferences } from '../../references';

// A picture the Studio cannot read is sent as it is (pictures.ts): no Electron to decode one here.
vi.mock('electron', () => ({ nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) } }));

let dir: string;
let ctx: ToolContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-tools-'));
  ctx = {
    dir,
    build: vi.fn(),
    stage: vi.fn(),
    searchMotions: vi.fn(),
    useMotion: vi.fn(),
    useFont: vi.fn(),
    searchMedia: vi.fn(),
    useMedia: vi.fn(),
    voiceKinds: vi.fn(),
    myVoices: vi.fn().mockResolvedValue([]),
    voiceChoices: vi.fn(),
    voiceFilm: vi.fn(),
    verifyFilm: vi.fn(),
    ffmpeg: () => ffmpegStatic!,
  };
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('show_workspace', () => {
  it('offers a location without acting on it or assuming participation', async () => {
    const showWorkspace = vi.fn();
    for (const [workspace, target] of [['assets', 'media/image.png'], ['edit', 'intro'], ['code', 'parts/title.tsx'], ['voice', 'intro-1'], ['motions', '@hub/calm']]) {
      expect(await runTool('show_workspace', { workspace, target }, { ...ctx, showWorkspace })).toMatchObject({ ok: true });
      expect(showWorkspace).toHaveBeenLastCalledWith({ workspace, target, participation: false });
    }
    expect(ctx.useMotion).not.toHaveBeenCalled();
  });

  it('rejects commands, unsafe locations and ambiguous participation requests before dispatch', async () => {
    const showWorkspace = vi.fn();
    for (const input of [
      { workspace: 'assets', preview: { time: 0 } }, { workspace: 'edit', target: 'intro', preview: { time: 1 } },
      ...[null, {}, { time: -1 }, { time: Infinity }, { time: 2, to: 2 }, { time: 1, label: ' ' },
        { time: 0, region: { x: 0.9, y: 0, width: 0.2, height: 1 } }, { time: 0, region: { x: 0, y: 0, width: 1 } },
      ].map(preview => ({ workspace: 'edit', preview })),
      { workspace: 'shell' }, { workspace: 'browser', action: 'click' }, { workspace: 'playbook', target: 'x' },
      { workspace: 'assets', target: 'film.tsx' }, { workspace: 'code', target: 'file:///private' },
      { workspace: 'code', target: 'parts/../secret' }, { workspace: 'code', target: '.oms/state' },
      { workspace: 'code', target: 'C:\\secret' }, { workspace: 'edit', participation: true },
      { workspace: 'voice', participation: 'true' }, { workspace: 'browser', message: 'x'.repeat(201) },
    ]) expect(await runTool('show_workspace', input, { ...ctx, showWorkspace })).toMatchObject({ ok: false });
    expect(showWorkspace).not.toHaveBeenCalled();
  });
});

describe('projectPath', () => {
  it('keeps every path inside the project', () => {
    for (const path of ['../x', '/etc/passwd', 'parts/../../x', '']) {
      expect(() => projectPath(dir, path, false)).toThrow();
    }
    expect(projectPath(dir, 'parts/title.tsx', false)).toBe(join(dir, 'parts', 'title.tsx'));
  });

  it('never lets the agent write the Studio’s state, a motion from motionhub, dependencies or git', () => {
    for (const path of ['.oms/session.json', 'motions/@iamsuosi/plumb-line/tokens.json', 'node_modules/x.js', '.git/config']) {
      expect(() => projectPath(dir, path, true)).toThrow();
      expect(() => projectPath(dir, path, false)).not.toThrow();
    }
    expect(projectPath(dir, 'motions/house/tokens.json', true)).toBe(join(dir, 'motions', 'house', 'tokens.json'));
  });

  it('lets the agent write its working files in .oms/scratch/, and nowhere else in .oms/', () => {
    expect(projectPath(dir, '.oms/scratch/sheet.jpg', true)).toBe(join(dir, '.oms', 'scratch', 'sheet.jpg'));
    expect(projectPath(dir, '.oms/scratch/notes/src/a.ts', true)).toBe(join(dir, '.oms', 'scratch', 'notes', 'src', 'a.ts'));
    const reference = '.oms/repos/github.com/acme/site/src/a.ts';
    expect(projectPath(dir, reference, false)).toBe(join(dir, reference));
    expect(() => projectPath(dir, reference, true)).toThrow();
    for (const path of ['.oms/scratch', '.oms/scratch/', '.oms/scratch/../session.json', '.oms/history/x', '.oms/scratchy/x', '.OMS/scratch/x', '.oms/Scratch/x']) {
      expect(() => projectPath(dir, path, true), path).toThrow();
    }
  });

  it('never writes .oms/scratch/ through a link', async () => {
    const target = await mkdtemp(join(tmpdir(), 'oms-tools-target-'));
    try {
      await mkdir(join(dir, '.oms'));
      await symlink(target, join(dir, '.oms', 'scratch'), 'junction');
      await expect(writablePath(dir, '.oms/scratch/x.txt')).rejects.toThrow(/symbolic link/);
    } finally {
      await rm(target, { recursive: true, force: true });
    }
  });

  it("places an outside agent's write through a link in the project as protected, which a command may have planted", async () => {
    const target = await mkdtemp(join(tmpdir(), 'oms-tools-target-'));
    try {
      expect(placeIn(dir, '.oms/scratch/notes.md')).toBe('project');
      expect(placeIn(dir, 'film.tsx')).toBe('project');
      expect(placeIn(dir, '.oms/session.json')).toBe('protected');
      expect(placeIn(dir, '../elsewhere.txt')).toBe('outside');
      await mkdir(join(dir, '.oms'));
      await symlink(target, join(dir, '.oms', 'scratch'), 'junction');
      await symlink(target, join(dir, 'parts'), 'junction');
      expect(placeIn(dir, '.oms/scratch/notes.md')).toBe('protected');
      expect(placeIn(dir, 'parts/a.tsx')).toBe('protected');
    } finally {
      await rm(target, { recursive: true, force: true });
    }
  });

  it('refuses them in any case, since macOS and Windows file systems ignore it', () => {
    for (const path of ['.GIT/hooks/pre-commit', '.OMS/history.json', 'Node_Modules/x.js', 'Motions/@iamsuosi/plumb-line/tokens.json']) {
      expect(() => projectPath(dir, path, true)).toThrow();
    }
  });
});

describe('built-in task boundaries', () => {
  it('loads only built-in instructions and cannot reselect another task to obtain more tools', async () => {
    let active: BuiltinId | undefined;
    ctx.builtinId = () => active;
    ctx.selectBuiltin = id => { active = id; };
    expect((await runTool('read_command', { id: 'motion-extract' }, ctx)).ok).toBe(false);
    expect(active).toBeUndefined();
    expect(await runTool('read_command', { id: 'motion-search' }, ctx)).toMatchObject({ ok: true, text: builtinGuide('motion-search') });
    expect((await runTool('read_command', { id: 'motion-use' }, ctx)).ok).toBe(false);
    expect((await runTool('use_motion', { id: '@hub/test' }, ctx)).ok).toBe(false);
    expect(ctx.useMotion).not.toHaveBeenCalled();
    expect(active).toBe('motion-search');
  });

  it('limits costly and persistent operations to their own commands, denying unknown tools by default', () => {
    const permitted = (name: string) => BUILTIN_COMMANDS.map(c => c.id).filter(id => allowsBuiltinTool(id, name)).sort();
    for (const name of ['write_file', 'edit_file', 'use_motion']) expect(permitted(name)).toEqual(['motion-use']);
    for (const name of ['add_rule', 'propose_change']) expect(permitted(name)).toEqual(['playbook-update']);
    expect(permitted('draft_playbook')).toEqual(['playbook-create']);
    expect(permitted('voice_lines')).toEqual(['voice-generate', 'voice-update']);
    expect(permitted('export_film')).toEqual(['export']);
    expect(permitted('checklist')).toEqual(['review']);
    expect(permitted('check')).not.toContain('export');
    expect(permitted('verify_film')).toContain('export');
    for (const name of ['shell', 'use_media', 'start_from_film', 'add_lesson', 'reference_notes', 'browse_act', 'draft_skill', 'unknown']) {
      expect(permitted(name), name).toEqual([]);
    }
  });

  it('refuses out-of-scope calls at execution even if a model was shown an older tool list', async () => {
    ctx.relay = vi.fn();
    ctx.exportFilm = vi.fn();
    ctx.write = vi.fn();
    for (const id of ['storyboard', 'review', 'playbook-query', 'motion-search', 'media-search', 'voice-search'] as const) {
      ctx.builtinId = () => id;
      for (const name of ['write_file', 'voice_lines', 'export_film', 'external']) {
        const result = await runTool(name, { path: 'film.tsx', content: 'new', lines: 'all' }, ctx);
        expect(result).toMatchObject({ ok: false, text: expect.stringContaining('/' + id) });
      }
    }
    for (const fn of [ctx.relay, ctx.exportFilm, ctx.write, ctx.voiceFilm]) expect(fn).not.toHaveBeenCalled();
  });

  it('never widens ambiguous voice command inputs into film-wide requests', async () => {
    ctx.builtinId = () => 'voice-update';
    ctx.voiceFilm = vi.fn().mockResolvedValue({ spoken: 0, kept: 1, misread: [] });
    for (const lines of [undefined, null, [], [''], [1], 'l1', 'all']) expect((await runTool('voice_lines', { lines }, ctx)).ok).toBe(false);
    expect(ctx.voiceFilm).not.toHaveBeenCalled();
    expect((await runTool('voice_lines', { lines: ['l1'] }, ctx)).ok).toBe(true);
    expect(ctx.voiceFilm).toHaveBeenLastCalledWith(['l1']);
    ctx.builtinId = () => 'voice-generate';
    expect((await runTool('voice_lines', {}, ctx)).ok).toBe(false);
    expect((await runTool('voice_lines', { lines: 'all' }, ctx)).ok).toBe(true);
    expect(ctx.voiceFilm).toHaveBeenLastCalledWith('all');
  });
});

describe('runTool', () => {
  it('writes, edits and reads a file', async () => {
    expect((await runTool('write_file', { path: 'parts/a.tsx', content: 'one two' }, ctx)).ok).toBe(true);
    expect((await runTool('edit_file', { path: 'parts/a.tsx', old_text: 'two', new_text: '$& three' }, ctx)).ok).toBe(true);
    expect(await readFile(join(dir, 'parts', 'a.tsx'), 'utf8')).toBe('one $& three');
    expect(await runTool('read_file', { path: 'parts/a.tsx' }, ctx)).toMatchObject({ ok: true, text: 'one $& three' });
  });

  it('shows a picture of the project, never its bytes as text, and refuses one too large to send that it cannot shrink', async () => {
    await mkdir(join(dir, 'media'), { recursive: true });
    await writeFile(join(dir, 'media', 'peak.png'), 'a picture');
    const shown = await runTool('read_file', { path: 'media/peak.png' }, ctx);
    expect(shown).toMatchObject({ ok: true, text: `${join('media', 'peak.png')} (0 kB).` });
    expect(shown.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('a picture').toString('base64') } },
      { type: 'text', text: shown.text },
    ]);
    await writeFile(join(dir, 'media', 'huge.webp'), Buffer.alloc(2_000_000));
    expect(await runTool('read_file', { path: 'media/huge.webp' }, ctx)).toMatchObject({ ok: false, text: expect.stringContaining('cannot shrink') });
  });

  it('refuses an edit whose passage is not there exactly once', async () => {
    await writeFile(join(dir, 'film.tsx'), 'a a');
    expect(await runTool('edit_file', { path: 'film.tsx', old_text: 'a', new_text: 'b' }, ctx)).toMatchObject({ ok: false });
    expect(await runTool('edit_file', { path: 'film.tsx', old_text: 'c', new_text: 'b' }, ctx)).toMatchObject({ ok: false });
  });

  it('answers a mistake with a failed outcome the model can read, never a throw', async () => {
    expect(await runTool('write_file', { path: '../escape.txt', content: 'x' }, ctx)).toMatchObject({ ok: false });
    expect(await runTool('read_file', { path: 'missing.txt' }, ctx)).toMatchObject({ ok: false });
    expect(await runTool('nothing', {}, ctx)).toMatchObject({ ok: false });
  });

  it('refuses to run a call whose arguments were not JSON', async () => {
    const outcome = await runTool('write_file', { invalid_arguments: '{"path": "fi' }, ctx);
    expect(outcome).toMatchObject({ ok: false });
    expect(outcome.text).toContain('not valid JSON');
  });

  it('lists the project without its dependencies or the Studio’s state', async () => {
    await mkdir(join(dir, 'node_modules', 'react'), { recursive: true });
    await mkdir(join(dir, '.oms'), { recursive: true });
    await writeFile(join(dir, 'node_modules', 'react', 'index.js'), '');
    await writeFile(join(dir, '.oms', 'session.json'), '');
    await writeFile(join(dir, 'film.tsx'), '');
    expect((await runTool('list_files', {}, ctx)).text).toBe('film.tsx');
  });

  it('cues the frame actually captured, not a requested time beyond the end', async () => {
    const showWorkspace = vi.fn();
    const image = { getSize: () => ({ width: 100, height: 100 }), toPNG: () => Buffer.from('png'), toJPEG: () => Buffer.from('jpg') };
    const stage = { film: { seconds: 2, fps: 25 }, frame: vi.fn().mockResolvedValue(image), close: vi.fn() };
    const outcome = await runTool('still', { time: 9 }, { ...ctx, showWorkspace,
      build: vi.fn().mockResolvedValue({ ok: true, version: 3 }), stage: vi.fn().mockResolvedValue(stage) });
    expect(outcome.ok).toBe(true);
    expect(stage.frame).toHaveBeenCalledWith(1.96);
    expect(showWorkspace).toHaveBeenCalledWith({ workspace: 'edit', participation: false, preview: { time: 1.96 } });
  });

  it('reports a film that does not build without photographing it', async () => {
    ctx.build = vi.fn().mockResolvedValue({ ok: false, version: 3, errors: ['film.tsx:1:1: ERROR: oops'] });
    const outcome = await runTool('still', { time: 1 }, ctx);
    expect(outcome).toMatchObject({ ok: false });
    expect(outcome.text).toContain('oops');
    expect(ctx.stage).not.toHaveBeenCalled();
  });

  it('says the question ask_person puts to the panel, for an agent whose call it cannot read', async () => {
    const asked = vi.fn();
    expect(await runTool('ask_person', { question: 'Which city?', options: ['Paris', 'Rome'] }, { ...ctx, asked })).toMatchObject({ ok: true });
    expect(asked).toHaveBeenCalledWith({ question: 'Which city?', options: ['Paris', 'Rome'] });
  });

  it('exports the film for the outside agent and the built-in one only where the Studio offers it, with the preset asked', async () => {
    expect(STUDIO_TOOLS).toContain('export_film');
    expect(TOOLS.map((tool) => tool.name)).toContain('export_film');
    expect(await runTool('export_film', {}, ctx)).toMatchObject({ ok: false });
    const exportFilm = vi.fn().mockResolvedValue('Exported the film to Film.mp4 in the project folder.');
    expect(await runTool('export_film', { preset: 'web' }, { ...ctx, exportFilm })).toMatchObject({ ok: true, text: 'Exported the film to Film.mp4 in the project folder.' });
    expect(exportFilm).toHaveBeenCalledWith('web');
  });

  it('verifies the film for the outside agent and the built-in one, saying what passed and whether it exported', async () => {
    expect(STUDIO_TOOLS).toContain('verify_film');
    expect(TOOLS.map((tool) => tool.name)).toContain('verify_film');
    vi.mocked(ctx.verifyFilm).mockResolvedValue({
      revision: 'r',
      at: '2026-12-08T00:00:00.000Z',
      passed: true,
      exported: true,
      live3d: true,
      files: [],
      checks: [
        { name: 'export review', ok: true, text: '4 frames drew.' },
        { name: 'asset readiness', ok: null, text: 'Not checked.' },
        { name: 'export smoke test', ok: true, text: 'Exported.' },
      ],
      verification: 'verified',
    });
    const outcome = await runTool('verify_film', { loop: true }, ctx);
    expect(ctx.verifyFilm).toHaveBeenCalledWith(true);
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('Verified');
    expect(outcome.text).toContain('asset readiness: not checked.');
    expect(outcome.text).toContain('An MP4 was exported');
    vi.mocked(ctx.verifyFilm).mockResolvedValue({ revision: 'r', at: '', passed: true, exported: false, live3d: false, files: [], checks: [], verification: 'stale' });
    const stale = await runTool('verify_film', {}, ctx);
    expect(ctx.verifyFilm).toHaveBeenLastCalledWith(false);
    expect(stale.ok).toBe(false);
    expect(stale.text).toContain('changed while it was verified');
  });

  it('checks a film of scenes in the middle of each, and outlines them', async () => {
    const frame = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn();
    const scenes = [
      { id: 'intro', start: 0, duration: 4, layers: [{ id: 'title', x: 0, y: 300, w: 1920, h: 400, z: 0 }], lines: [{ id: 'l1', text: 'Heat moves uphill.', start: 0.5, end: 3 }] },
      { id: 'how', start: 4, duration: 6, layers: [], lines: [] },
    ];
    ctx.build = vi.fn().mockResolvedValue({ ok: true, version: 2, errors: [] });
    ctx.stage = vi.fn().mockResolvedValue({ film: { seconds: 10, width: 1920, height: 1080, fps: 30, scenes, layers: [], sounds: [] }, frame, close });
    const outcome = await runTool('check', {}, ctx);
    expect(frame.mock.calls.map(([t]) => t)).toEqual([0, 2, 7, 10 - 1 / 30]);
    expect(outcome.text).toBe(
      [
        'The film builds and draws: 10 s at 1920×1080, 30 fps, in 2 scenes:',
        '- intro, 0 to 4 s: title (0,300 1920×400); says l1: "Heat moves uphill." (0.5–3 s)',
        '- how, 4 to 10 s: no layers',
      ].join('\n'),
    );
    expect(close).toHaveBeenCalled();
  });

  it('reports each sound, and fails while one plays a file the project does not have', async () => {
    await mkdir(join(dir, 'media'));
    await writeFile(join(dir, 'media', 'bed.mp3'), 'sound');
    const sound = { at: 0, dur: null, until: 4, trim: 0, loop: false, volume: 0, fadeIn: 0, fadeOut: 0 };
    const sounds = [
      { ...sound, src: 'media/bed.mp3', loop: true, volume: -12, fadeIn: 1, fadeOut: 2 },
      { ...sound, src: 'media/hit.wav', at: 1.5, dur: 0.5, volume: -6 },
    ];
    const scenes = [{ id: 'intro', start: 0, duration: 4, layers: [], lines: [] }];
    ctx.build = vi.fn().mockResolvedValue({ ok: true, version: 2, errors: [] });
    const film = (heard: typeof sounds) => ({ film: { seconds: 4, width: 1920, height: 1080, fps: 30, scenes, layers: [], sounds: heard }, frame: vi.fn(), close: vi.fn() });
    ctx.stage = vi.fn().mockResolvedValue(film(sounds));
    const failed = await runTool('check', {}, ctx);
    expect(failed.ok).toBe(false);
    expect(failed.text.split('\n').slice(2)).toEqual([
      'Sounds:',
      '- media/bed.mp3: 0 to 4 s, looped, at -12 dB, fading in over 1 s and out over 2 s',
      '- media/hit.wav: 1.5 to 2 s, at -6 dB',
      'But:',
      '<Sound src="media/hit.wav">: no such file in the project. A sound\'s src is a path in the project, as media/music.mp3.',
    ]);
    ctx.stage = vi.fn().mockResolvedValue(film(sounds.slice(0, 1)));
    expect((await runTool('check', {}, ctx)).ok).toBe(true);
  });

  it('says which lines are not yet spoken in the film’s voice, and which are cut short', async () => {
    const lines = [
      { id: 'l1', text: 'Heat moves uphill.', start: 0.4, end: 2, voiced: true as const, words: [], over: 0.62 },
      { id: 'l2', text: 'If you push it.', start: 2, end: 4 },
    ];
    const scenes = [{ id: 'intro', start: 0, duration: 4, layers: [], lines }];
    ctx.build = vi.fn().mockResolvedValue({ ok: true, version: 2, errors: [] });
    ctx.stage = vi.fn().mockResolvedValue({
      film: { seconds: 4, width: 1920, height: 1080, fps: 30, scenes, layers: [], sounds: [], voice: 'azure:en-US-AvaNeural' },
      frame: vi.fn(),
      close: vi.fn(),
    });
    const outcome = await runTool('check', {}, ctx);
    expect(outcome.ok).toBe(true);
    expect(outcome.text.split('\n').slice(1)).toEqual([
      '- intro, 0 to 4 s: no layers; says l1: "Heat moves uphill." (0.4–2 s, voiced) l2: "If you push it." (2–4 s)',
      'Narration:',
      '- Not yet spoken in azure:en-US-AvaNeural: "If you push it.". voice_lines speaks them.',
      '- "Heat moves uphill." is cut 0.6 s short by what follows it: give it more room, or fewer words.',
    ]);
  });

  it('says which scenes last as long as their lines would take to say, an estimate until they are voiced', async () => {
    const lines = [{ id: 'l1', text: 'Heat moves uphill.', start: 0.4, end: 1.6, estimated: true as const }];
    const scenes = [
      { id: 'intro', start: 0, duration: 2.6, fitted: true as const, layers: [], lines },
      { id: 'end', start: 2.6, duration: 2, layers: [], lines: [] },
    ];
    ctx.build = vi.fn().mockResolvedValue({ ok: true, version: 2, errors: [] });
    const stage = (voice: string | null) => ({ film: { seconds: 4.6, width: 1920, height: 1080, fps: 30, scenes, layers: [], sounds: [], voice }, frame: vi.fn(), close: vi.fn() });
    ctx.stage = vi.fn().mockResolvedValue(stage(null));
    expect((await runTool('check', {}, ctx)).text.split('\n').slice(1)).toEqual([
      '- intro, 0 to 2.6 s (as long as its lines): no layers; says l1: "Heat moves uphill." (0.4–1.6 s, estimated)',
      '- end, 2.6 to 4.6 s: no layers',
      'Narration:',
      '- Scene intro lasts as long as its lines would take to say, an estimate until they are voiced: name a voice (<Film voice="provider:name">) and voice_lines, or give each a duration.',
    ]);
    ctx.stage = vi.fn().mockResolvedValue(stage('minimax:Narrator'));
    expect((await runTool('check', {}, ctx)).text).toContain('an estimate until they are voiced: voice_lines speaks them in minimax:Narrator.');
  });
});

describe('voices', () => {
  it('lists the voices of the providers set up, narrowed to a language, as a film names them', async () => {
    ctx.voiceKinds = vi.fn().mockResolvedValue(['azure', 'openai']);
    ctx.voiceChoices = vi.fn(async (kind) =>
      kind === 'azure'
        ? [
            { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 · Female', language: 'zh-CN' },
            { id: 'en-US-AvaNeural', name: 'Ava · Female', language: 'en-US' },
          ]
        : [{ id: 'nova', name: 'Nova' }],
    );
    const outcome = await runTool('list_voices', { language: 'zh' }, ctx);
    expect(outcome.text.split('\n')).toEqual(['azure: 1 voice', '- azure:zh-CN-XiaoxiaoNeural (晓晓 · Female, zh-CN)', 'openai: 1 voice', '- openai:nova (Nova)']);
    expect((await runTool('list_voices', { provider: 'minimax' }, ctx)).ok).toBe(false);
  });

  it('lists My voice first, with whose each is, its note and the default, a clone gone left out', async () => {
    ctx.voiceKinds = vi.fn().mockResolvedValue(['openai']);
    ctx.voiceChoices = vi.fn().mockResolvedValue([{ id: 'nova', name: 'Nova' }]);
    const clone = { provider: 'minimax' as const, voiceId: 'oms-k3v9q2m8', owner: null, sample: 'abc', consent: { text: 'x', at: '2026-12-20T10:00:00Z' } };
    ctx.myVoices = vi.fn().mockResolvedValue([
      { voice: 'recording:me', source: 'recording', default: true },
      { voice: 'minimax:oms-k3v9q2m8', source: 'clone', clone },
      { voice: 'minimax:oms-gone0000', source: 'clone', clone: { ...clone, voiceId: 'oms-gone0000', gone: true } },
      { voice: 'openai:nova', source: 'ai', note: 'product' },
    ]);
    const lines = (await runTool('list_voices', {}, ctx)).text.split('\n');
    expect(lines.slice(1, 5)).toEqual([
      '- recording:me (yours: recording, default): the person records each line in the Voice view',
      '- minimax:oms-k3v9q2m8 (yours: clone)',
      '- openai:nova (yours: starred, "product")',
      '',
    ]);
    expect(lines.slice(5)).toEqual(['openai: 1 voice', '- openai:nova (Nova)']);
    // With no provider set up, My voice is still listed, with what to set up.
    ctx.voiceKinds = vi.fn().mockResolvedValue([]);
    const none = await runTool('list_voices', {}, ctx);
    expect(none.ok).toBe(true);
    expect(none.text).toMatch(/recording:me[\s\S]*Settings, under Voice/);
  });

  it('asks for a provider to be set up before any voice is listed', async () => {
    ctx.voiceKinds = vi.fn().mockResolvedValue([]);
    const outcome = await runTool('list_voices', {}, ctx);
    expect(outcome.ok).toBe(false);
    expect(outcome.text).toContain('Settings, under Voice');
    expect(ctx.voiceChoices).not.toHaveBeenCalled();
  });

  it('takes a face from Google Fonts and says how to declare it', async () => {
    ctx.useFont = vi.fn().mockResolvedValue({ files: ['media/fonts/inter-tight-400.ttf', 'media/fonts/inter-tight-700.ttf', 'media/fonts/inter-tight-LICENSE.txt'], characters: 97, licence: 'SIL Open Font License 1.1' });
    const out = (await runTool('use_font', { family: 'Inter Tight', weights: [400, 700] }, ctx)).text;
    expect(ctx.useFont).toHaveBeenCalledWith('Inter Tight', [400, 700]);
    expect(out).toContain("import inter_tight_700 from './media/fonts/inter-tight-700.ttf';");
    expect(out).toContain("@font-face { font-family: 'Inter Tight'; font-weight: 700; src: url(${inter_tight_700}); }");
  });

  it('voices the film and says what it spoke, or why it could not', async () => {
    ctx.voiceFilm = vi.fn().mockResolvedValueOnce({ spoken: 2, kept: 1, characters: 33, seconds: 3.42, misread: [] });
    expect((await runTool('voice_lines', {}, ctx)).text).toBe('Spoke 2 lines (33 characters, 3.4 s); kept 1. The film is built again with them: check it.');
    ctx.voiceFilm = vi.fn().mockResolvedValueOnce({ spoken: 1, kept: 0, characters: 9, seconds: 1, misread: [{ line: 'end', written: 'Sun.', said: 'Sunday' }] });
    expect((await runTool('voice_lines', {}, ctx)).text).toContain('in end, "Sun." was read as "Sunday"');
    // A film the person narrates is filled by their clone where no take says the line, never over a recording.
    ctx.voiceFilm = vi.fn().mockResolvedValueOnce({ spoken: 1, kept: 1, characters: 9, seconds: 1, misread: [], recorded: 3 });
    expect((await runTool('voice_lines', {}, ctx)).text).toBe("Filled 2 lines with the person's clone (1 spoken now); 3 lines keep their recording. A take the person records later replaces a fill. The film is built again: check it.");
    ctx.voiceFilm = vi.fn().mockRejectedValue(new Error('Azure is not set up: add its key in Settings, under Voice.'));
    expect(await runTool('voice_lines', {}, ctx)).toMatchObject({ ok: false, text: 'Azure is not set up: add its key in Settings, under Voice.' });
  });
});

describe('reference files', () => {
  it('studies attachments by ID without importing, and takes only explicitly requested assets', async () => {
    const logo = join(dir, 'logo.png');
    const font = join(dir, 'brand.woff2');
    const music = join(dir, 'music.wav');
    await writeFile(logo, 'logo bytes');
    await writeFile(font, 'font bytes');
    await new Promise<void>((done, fail) => execFile(ffmpegStatic!, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=d=2', music], e => e ? fail(e) : done()));
    const { taken } = await addReferences(dir, ctx.ffmpeg(), [logo, font, music]);
    const list = (await runTool('study_reference', {}, ctx)).text;
    for (const id of taken) expect(list).toContain(id);
    const name = taken[0];
    expect((await runTool('study_reference', { name }, ctx)).image).toMatch(/^data:image\/png/);
    expect((await runTool('study_reference', { name: taken[1] }, ctx)).text).toContain('brand.woff2');
    const beat = await runTool('study_reference', { name: taken[2], from: 0.5, to: 1.5 }, ctx);
    expect(JSON.parse(beat.text)).toMatchObject({ from: 0.5, to: 1.5, audio: { levels: expect.any(Array) } });
    expect((await runTool('study_reference', { name: taken[2], frames: 1 }, ctx)).ok).toBe(false);
    expect((await runTool('compare_reference', { name: taken[2] }, ctx)).ok).toBe(false);
    const intent = 'Place the logo at the end.';
    const use = (extra = {}) => runTool('use_reference', { name, intent, ...extra }, ctx);
    expect((await use()).ok).toBe(false);
    ctx.requestText = () => intent;
    expect((await use({ intent: 'Insert the music' })).ok).toBe(false);
    expect((await use({ from: 0, to: 1 })).ok).toBe(false);
    ctx.officialSkill = () => 'video-recreate';
    expect((await use()).ok).toBe(false);
    delete ctx.officialSkill;
    ctx.builtinId = () => 'review';
    expect((await use()).ok).toBe(false);
    delete ctx.builtinId;
    await expect(readFile(join(dir, 'media', 'logo.png'))).rejects.toMatchObject({ code: 'ENOENT' });
    const asset = JSON.parse((await use()).text);
    expect(asset).toMatchObject({ kind: 'image', path: expect.stringMatching(/^media\//) });
    expect(await readFile(join(dir, asset.path), 'utf8')).toBe('logo bytes');
  });

  it('requires a complete interval to take an excerpt and never falls back to a whole video', async () => {
    const clip = join(dir, 'launch.mp4');
    await new Promise<void>((done, fail) => execFile(ffmpegStatic!, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=25:d=3', '-pix_fmt', 'yuv420p', clip], e => e ? fail(e) : done()));
    const { taken } = await addReferences(dir, ctx.ffmpeg(), [clip]);
    const intent = 'Use seconds one to two in the intro.';
    ctx.requestText = () => intent;
    const use = (extra: object) => runTool('use_reference', { name: taken[0], intent, ...extra }, ctx);
    for (const bad of [{ from: 1 }, { to: 2 }, { from: 2, to: 1 }, { from: 0, to: 4 }, { seconds: 1 }])
      expect((await use(bad)).ok).toBe(false);
    const result = await use({ from: 1, to: 2 });
    expect(result.ok, result.text).toBe(true);
    expect(JSON.parse(result.text)).toMatchObject({ kind: 'clip', path: expect.stringMatching(/^media\/.*\.mp4$/) });
  });
});

describe('study_reference', () => {
  it('studies a dropped project clip across official skills without a chat attachment', async () => {
    const name = 'media/launch.mp4';
    await mkdir(join(dir, 'media'));
    await new Promise<void>((done, fail) =>
      execFile(ffmpegStatic!, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=25:d=1', '-pix_fmt', 'yuv420p', join(dir, name)], e => e ? fail(e) : done()),
    );
    expect((await runTool('study_reference', {}, ctx)).text).toContain(name);
    for (const skill of ['video-breakdown', 'video-recreate', 'motion-extract']) {
      ctx.officialSkill = () => skill;
      const result = await runTool('study_reference', { name, scan: true }, ctx);
      expect(result.ok, result.text).toBe(true);
      expect(JSON.parse(result.text)).toMatchObject({ id: name, video: { frames: 25 } });
      expect((await runTool('use_reference', { name }, ctx)).ok).toBe(false);
    }
    expect((await runTool('study_reference', { name: 'launch.mp4', frames: 2 }, ctx)).image).toBeTruthy();
    const saved = await runTool('reference_notes', { name, revision: 0, observations: 'One uninterrupted shot.' }, ctx);
    expect(saved.ok, saved.text).toBe(true);
    expect((await runTool('reference_notes', { name }, ctx)).text).toContain('One uninterrupted shot.');
  });

  it('lists the references, refuses a range outside one, and answers frames as one picture with their times', async () => {
    expect((await runTool('study_reference', {}, ctx)).text).toContain('no reference files');
    const clip = join(dir, 'launch.mp4');
    await new Promise<void>((done, fail) =>
      execFile(ffmpegStatic!, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=25:d=3', '-pix_fmt', 'yuv420p', clip], (e) => (e ? fail(e) : done())),
    );
    await addReferences(dir, ffmpegStatic!, [clip]);
    expect((await runTool('study_reference', {}, ctx)).text).toMatch(/launch\.mp4: 3 s, 160×90 at 25 fps, without sound/);
    expect(await runTool('study_reference', { name: 'other.mp4' }, ctx)).toMatchObject({ ok: false, text: expect.stringContaining('launch.mp4') });
    expect(await runTool('study_reference', { name: 'launch.mp4', from: 2, to: 9 }, ctx)).toMatchObject({ ok: false, text: expect.stringContaining('0 to 3 s') });
    expect((await runTool('study_reference', { name: 'launch.mp4', frames: 13 }, ctx)).ok).toBe(false);
    const studied = await runTool('study_reference', { name: 'launch.mp4', from: 0.5, to: 2.5, frames: 3 }, ctx);
    expect(studied.ok).toBe(true);
    const name = 'launch.mp4';
    const scan = await runTool('study_reference', { name, scan: true }, ctx);
    expect(JSON.parse(scan.text)).toMatchObject({ video: { frames: 75 }, audio: null });
    expect((await runTool('study_reference', { name, scan: true, frames: 2 }, ctx)).ok).toBe(false);
    expect(JSON.parse(scan.text).video.dynamics).toBeUndefined();
    expect((await runTool('study_reference', { name, detail: true }, ctx)).ok).toBe(false);
    const tracked = await runTool('study_reference', { name, scan: true, detail: true, track: [.5,.5], to: 1 }, ctx);
    expect(JSON.parse(tracked.text).video.dynamics.samples).toHaveLength(10);
    expect(JSON.parse(tracked.text).video.track.samples).toHaveLength(25);
    expect((await runTool('study_reference', { name, track: [.5,.5] }, ctx)).ok).toBe(false);
    expect((await runTool('study_reference', { name, scan: true, track: [2,.5] }, ctx)).ok).toBe(false);
    const seek = await runTool('study_reference', { name, times: [0.4, 1.8] }, ctx);
    expect(seek.ok).toBe(true);
    expect(seek.text).toContain('0.4 s, 1.8 s');
    for (const times of [[], [3], [0, -1], [NaN], Array(13).fill(1)]) {
      expect((await runTool('study_reference', { name, times }, ctx)).ok).toBe(false);
    }
    const notes = (args = {}) => runTool('reference_notes', { name, ...args }, ctx);
    expect(JSON.parse((await notes()).text).revision).toBe(0);
    expect((await notes({ revision: 0, observations: 'At 0.4 s: reveal' })).ok).toBe(true);
    expect((await notes({ revision: 0, observations: 'stale' })).ok).toBe(false);
    expect(JSON.parse((await notes()).text)).toMatchObject({ revision: 1, observations: 'At 0.4 s: reveal' });
    const close = vi.fn();
    const frame = vi.fn(async () => ({ toJPEG: () => Buffer.from(seek.image!.split(',')[1]!, 'base64') }));
    ctx.build = vi.fn().mockResolvedValue({ ok: true, version: 3, errors: [] });
    ctx.stage = vi.fn().mockResolvedValue({ film: { seconds: 2, fps: 30 }, frame, close });
    const paired = await runTool('compare_reference', { name, from: 0, to: 3, start: 0, end: 2, detail:true }, ctx);
    expect(paired.ok, paired.text).toBe(true);
    expect(paired.text).toContain('Aligned sheet errors');
    expect(paired.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(frame).toHaveBeenNthCalledWith(2, 1);
    expect(close).toHaveBeenCalledOnce();
    const spans = { name, from: 0, to: 3, start: 0, end: 2 };
    const point = await runTool('compare_reference', { ...spans, checkpoints: [{ source: 1, target: .7 }] }, ctx);
    expect(point.ok, point.text).toBe(true);
    expect(frame).toHaveBeenLastCalledWith(.7);
    expect((await runTool('compare_reference', { ...spans, checkpoints: [{ source: 3, target: .7 }] }, ctx)).ok).toBe(false);
    await mkdir(join(dir, 'media'), { recursive: true });
    await new Promise<void>((done, fail) => execFile(ffmpegStatic!, ['-v','error','-f','lavfi','-i',
      'sine=frequency=600:duration=0.1',join(dir,'media/hit.wav')], e => e ? fail(e) : done()));
    const hit = { src: 'media/hit.wav', at: 1.25, dur: null, trim: 0, until: 2, fadeIn: 0, fadeOut: 0, volume: 0, loop: false };
    ctx.stage = vi.fn().mockResolvedValue({ film: { seconds: 2, fps: 30, sounds: [hit], narration: [] }, frame, close });
    const sound = await runTool('compare_reference', { ...spans, start: 1, audio: true, detail:true }, ctx);
    expect(sound.ok, sound.text).toBe(true);
    expect(JSON.parse(sound.text).target.micro).toHaveLength(50);
    expect(JSON.parse(sound.text)).toMatchObject({ source: null, target: { onsets: [1.25] } });
    expect(studied.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(studied.content).toEqual([expect.objectContaining({ type: 'image' }), expect.objectContaining({ type: 'text' })]);
    expect(studied.text).toContain('Frames, left to right and top to bottom: 0.5 s,');
  }, 60_000);
});

it('maps retimed shots using frame boundaries and deduplicates short shots', () => {
  expect(comparisonTimes(14, 18, 2, 5, 30, 25)[1]).toEqual({ source: 16, target: 3.5 });
  expect(comparisonTimes(0, 1, 0, 1 / 30, 30, 24)).toHaveLength(1);
  expect(() => comparisonTimes(0, 1, 0, 0.001, 30, 24)).toThrow('at least one frame');
});

it('checks local one-file motions, expands tokens and refuses nonlocal slugs', async () => {
  const folder = join(dir, 'motions', 'rise');
  await mkdir(folder, { recursive: true });
  for (const slug of ['@scope/rise', '../rise', 'rise']) {
    expect((await runTool('check_motion', { slug }, ctx)).ok).toBe(false);
  }
  const body = ['Essence', 'Colour', 'Type', 'Motion', 'Avoid'].map((h) => '## ' + h + '\nKeep one strong anchor.').join('\n\n');
  await writeFile(join(folder, 'MOTION.md'), '---\nspec: motion/0.5\nname: Rise\ntokens:\n  color:\n    ink: "#123456"\n  font:\n    title: "Inter"\n---\n' + body);
  const result = await runTool('check_motion', { slug: 'rise' }, ctx);
  expect(result.ok, result.text).toBe(true);
  expect(JSON.parse(result.text).tokens.color.ink.$value.hex).toBe('#123456');
});

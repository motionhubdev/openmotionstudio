import { spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import { createInterface } from 'node:readline';
import { assetKind } from '../shared/asset-kinds';
import { checkReferenceFiles, MAX_REFERENCE_SECONDS, mediaInput } from './references';

/** The caller owns the private scratch directory and removes it after import or cancellation. */
export async function trimMedia(ffmpeg: string, source: string, output: string, signal: AbortSignal,
    progress: (percent: number) => void) {
  signal.throwIfAborted();
  const kind = assetKind(source);
  const ext = extname(source).toLowerCase();
  if ((kind !== 'clip' && kind !== 'audio') || ext !== extname(output).toLowerCase()) throw new Error('Invalid trim format.');
  // Reserve only a new path. The second attempt may overwrite our own incomplete output.
  await (await open(output, 'wx')).close();
  const streams = kind === 'clip' ? ['-map', '0:V:0', '-map', '0:a:0?'] : ['-map', '0:a:0'];
  const args = ['-nostdin', '-y', '-v', 'error', '-xerror', '-progress', 'pipe:1', '-nostats',
    ...mediaInput(kind, source),
    '-t', String(MAX_REFERENCE_SECONDS), ...streams, '-map_chapters', '-1'];
  const encode = kind === 'audio' ? [] : ext === '.webm'
    ? ['-c:v', 'libvpx-vp9', '-speed', '4', '-c:a', 'libopus']
    : ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '18', '-c:a', 'aac'];
  async function write(codecs: string[]) {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpeg, [...args, ...codecs, output], { windowsHide: true, timeout: 1_800_000 });
      const stop = () => child.kill('SIGKILL');
      signal.addEventListener('abort', stop, { once: true });
      let error = '';
      child.stderr.on('data', chunk => { error = (error + chunk).slice(-2048); });
      createInterface({ input: child.stdout }).on('line', line => {
        const time = /^out_time_us=(\d+)$/.exec(line);
        if (time) progress(Math.min(99, Math.floor(Number(time[1]) / (MAX_REFERENCE_SECONDS * 10_000))));
      });
      child.once('error', reject);
      child.once('close', code => {
        signal.removeEventListener('abort', stop);
        if (signal.aborted) reject(signal.reason);
        else if (code !== 0) reject(new Error(error.trim() || 'ffmpeg could not trim the file.'));
        else resolve();
      });
    });
    const [file] = await checkReferenceFiles(ffmpeg, [output]);
    // Stream copying may include frames past the requested end (B-frame reordering).
    if (Math.abs(file!.probed.seconds - MAX_REFERENCE_SECONDS) > 0.05) throw new Error('The trimmed duration is incorrect.');
    return file!;
  }
  let cut;
  try {
    cut = await write(['-c', 'copy']);
  } catch (error) {
    signal.throwIfAborted();
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw error;
    cut = await write(encode);
  }
  signal.throwIfAborted();
  progress(100);
  return cut;
}

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addReferences } from './references';

/** The attachment importer probes a named file and stores only its content-addressed copy. */
export async function keepReferenceDownload(dir: string, name: string, bytes: Buffer, ffmpeg: string): Promise<string[]> {
  const staging = await mkdtemp(join(tmpdir(), 'oms-reference-'));
  try {
    const file = join(staging, name);
    await writeFile(file, bytes, { flag: 'wx' });
    const { taken } = await addReferences(dir, ffmpeg, [file]);
    return [`Saved for study only. Call study_reference with name: ${taken[0]}.`];
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

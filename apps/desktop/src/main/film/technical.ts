import { watchFile, unwatchFile } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { BuildResult, FilmReview } from '../../shared/api';
import { buildDir } from './film';
import { reviewBuild } from './review';
import { safePreviewFile } from './serve';
import type { Stage } from './stage';
import { soundFile } from './mix';

const changed = 'The film changed during the check. Check it again.';

/** One project's check. The bundler watches imports; the stage also reads project media directly by URL. */
export class TechnicalCheck {
  private controller = new AbortController();
  private result?: Promise<FilmReview>;
  private stamps = new Map<string, string>();
  private refresh?: () => void;
  private readonly invalidate = () => {
    const refresh = this.refresh;
    this.clear();
    refresh?.();
  };

  clear() {
    this.controller.abort(new Error(changed));
    this.refresh = undefined;
    this.result = undefined;
    for (const file of this.stamps.keys()) unwatchFile(file, this.invalidate);
    this.stamps.clear();
  }

  private async stamp(file: string) {
    const info = await stat(file, { bigint: true });
    return `${info.ino}:${info.size}:${info.ctimeNs}:${info.mtimeNs}`;
  }

  /** Check again at the save boundary, without waiting for a file notification or re-sampling frames. */
  async assertCurrent(result: Promise<FilmReview>) {
    if (result !== this.result) throw new Error(changed);
    for (const [file, stamp] of this.stamps) {
      const current = await this.stamp(file).catch(() => null);
      if (result !== this.result) throw new Error(changed);
      if (current !== stamp) {
        this.invalidate();
        throw new Error(changed);
      }
    }
  }

  run(build: BuildResult, dir: string, open: (version: number) => Promise<Stage>, ffmpeg: string, rebuild: () => void, recheck: boolean) {
    if (this.result && (!recheck || !this.refresh)) return this.result;
    this.clear();
    this.controller = new AbortController();
    const { signal } = this.controller;
    const stages: Stage[] = [];
    this.result = reviewBuild(build, async version => {
      signal.throwIfAborted();
      const stage = await open(version);
      stages.push(stage);
      return stage;
    }, signal, { dir, bundle: join(buildDir(dir), `film-${build.version}.js`), ffmpeg, technical: true }).then(async review => {
      signal.throwIfAborted();
      const paths = new Set(stages.flatMap(stage => [...stage.served]));
      const files = new Set<string>();
      for (const path of paths) {
        const file = await safePreviewFile(dir, encodeURIComponent(path), true);
        if (!file) throw new Error(changed);
        files.add(file);
      }
      // Audio is mixed after drawing, so a successful frame does not prove its tracks exist.
      if (review.film) {
        const { sounds, narration } = review.film;
        for (const src of new Set([...sounds, ...narration].map(track => track.src))) {
          signal.throwIfAborted();
          try {
            files.add(await soundFile(dir, src));
          } catch (error) {
            review.issues.push({ id: `sound-${src}`, kind: 'export', severity: 'error', text: error instanceof Error ? error.message : String(error) });
          }
        }
      }
      for (const file of files) {
        const stamp = await this.stamp(file);
        signal.throwIfAborted();
        this.stamps.set(file, stamp);
        watchFile(file, { persistent: false, interval: 1000 }, this.invalidate);
      }
      signal.throwIfAborted();
      this.refresh = rebuild;
      return review;
    }).catch(error => {
      if (!signal.aborted) this.clear();
      throw error;
    });
    return this.result;
  }
}

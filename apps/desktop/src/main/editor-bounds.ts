import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BaseWindow, Rectangle, Screen } from 'electron';

type Placement = Rectangle & { maximized: boolean };
type Displays = Pick<Screen, 'getPrimaryDisplay' | 'getDisplayMatching' | 'on'>;

function key(path: string): string {
  return createHash('sha256').update(process.platform === 'win32' ? path.toLowerCase() : path).digest('hex');
}

function decode(text: string): Map<string, Placement> {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid editor window settings.');
  const placements = new Map<string, Placement>();
  for (const [id, value] of Object.entries(data)) {
    const { x, y, width, height, maximized } = (value ?? {}) as Placement;
    if (!/^[a-f0-9]{64}$/.test(id) || typeof maximized !== 'boolean' || width <= 0 || height <= 0 ||
        ![x, y, width, height].every(n => Number.isInteger(n) && Math.abs(n) <= 0x7fffffff)) {
      throw new Error('Invalid editor window position.');
    }
    placements.set(id, { x, y, width, height, maximized });
  }
  return placements;
}

function minimum(area: Rectangle) {
  return { minWidth: Math.min(960, area.width), minHeight: Math.min(600, area.height) };
}

function fit(rect: Rectangle, area: Rectangle): Rectangle {
  const { minWidth, minHeight } = minimum(area);
  const width = Math.min(area.width, Math.max(minWidth, rect.width));
  const height = Math.min(area.height, Math.max(minHeight, rect.height));
  return {
    width, height,
    x: Math.max(area.x, Math.min(rect.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(rect.y, area.y + area.height - height)),
  };
}

/** Keep normal bounds separately from maximization. Only a newly created editor cascades. */
export class EditorBounds {
  private readonly windows = new Map<BaseWindow, string>();
  private pending = Promise.resolve();

  private constructor(
    private readonly file: string | null,
    private readonly screen: Displays,
    private readonly report: (error: unknown) => void,
    private readonly placements: Map<string, Placement>,
  ) {
    const refit = () => { for (const window of this.windows.keys()) this.refit(window); };
    screen.on('display-removed', refit);
    screen.on('display-metrics-changed', refit);
  }

  static async load(userData: string, screen: Displays, report: (error: unknown) => void): Promise<EditorBounds> {
    const file = join(userData, 'editor-bounds.json');
    try {
      return new EditorBounds(file, screen, report, decode(await readFile(file, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new EditorBounds(file, screen, report, new Map());
      // An unreadable file must not be replaced with an empty library at exit.
      report(error);
      return new EditorBounds(null, screen, report, new Map());
    }
  }

  forProject(path: string) {
    const saved = this.placements.get(key(path));
    const area = (saved ? this.screen.getDisplayMatching(saved) : this.screen.getPrimaryDisplay()).workArea;
    if (saved) return { ...fit(saved, area), ...minimum(area), maximized: saved.maximized };

    const step = 28;
    const width = Math.min(1440, area.width - 2 * step);
    const height = Math.min(900, area.height - 2 * step);
    const x = area.x + Math.floor((area.width - width) / 2);
    const y = area.y + Math.floor((area.height - height) / 2);
    const occupied = [...this.windows.keys()].filter(w => !w.isDestroyed()).map(w => w.getNormalBounds());
    const offsets = [[0, 0], [1, 1], [-1, -1], [1, -1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]] as const;
    const candidates = offsets.map(([dx, dy]) => fit({ x: x + dx * step, y: y + dy * step, width, height }, area));
    const free = candidates.find(rect => !occupied.some(r => r.x === rect.x && r.y === rect.y));
    return { ...(free ?? candidates[0]!), ...minimum(area), maximized: false };
  }

  private refit(window: BaseWindow): void {
    if (window.isDestroyed() || window.isMinimized() || window.isMaximized() || window.isFullScreen()) return;
    const bounds = window.getBounds();
    const area = this.screen.getDisplayMatching(bounds).workArea;
    const rect = fit(bounds, area);
    const { minWidth, minHeight } = minimum(area);
    window.setMinimumSize(minWidth, minHeight);
    if (rect.x !== bounds.x || rect.y !== bounds.y || rect.width !== bounds.width || rect.height !== bounds.height) {
      window.setBounds(rect);
    }
  }

  track(path: string, window: BaseWindow): void {
    this.windows.set(window, path);
    window.on('restore', () => this.refit(window));
    window.on('unmaximize', () => this.refit(window));
    window.on('leave-full-screen', () => this.refit(window));
    window.once('closed', () => this.windows.delete(window));
  }

  private capture(path: string, window: BaseWindow): void {
    if (window.isDestroyed()) return;
    const { x, y, width, height } = window.getNormalBounds();
    this.placements.set(key(path), { x, y, width, height, maximized: window.isMaximized() });
  }

  remember(path: string, window: BaseWindow): void {
    this.capture(path, window);
    this.save();
  }

  rename(oldPath: string, newPath: string): void {
    const saved = this.placements.get(key(oldPath));
    if (!saved) return;
    this.placements.delete(key(oldPath));
    this.placements.set(key(newPath), saved);
    this.save();
  }

  private save(): void {
    const file = this.file;
    if (!file) return;
    this.pending = this.pending.then(async () => {
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(Object.fromEntries(this.placements))}\n`);
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    }).catch(this.report);
  }

  flush(): Promise<void> {
    for (const [window, path] of this.windows) this.capture(path, window);
    if (this.windows.size) this.save();
    return this.pending;
  }
}

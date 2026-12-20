// Types for the parts of @motionhub/cli's library (tools/hub.mjs, tools/check.mjs) the Studio uses. The
// package ships JavaScript only.

declare module '@motionhub/cli/hub' {
  export const HUB: string;
  export const MOTIONS: string;
  export const LOCK: string;

  type Localized = Record<string, string>;

  /** One row of motionhub.dev's index (/api/motions.json), its paths relative to the site. */
  export interface HubMotion {
    slug: string;
    private?: boolean;
    scope?: string;
    version: string;
    name: Localized;
    line: Localized;
    lang?: string;
    tags: string[];
    catalogs?: string[];
    fit?: { for?: Localized; not?: Localized };
    license?: { text?: string; code?: string };
    poster?: string;
    reel?: string;
    package: { url: string; sha256: string; bytes: number };
  }

  export interface Lock {
    lockfileVersion: number;
    motions: Record<string, { version: string; sha256: string }>;
  }

  export function index(base?: string, options?: { fetch: typeof fetch }): Promise<HubMotion[]>;
  export function search(rows: HubMotion[], words: string[]): HubMotion[];
  export function getMotion(id: string, out: string, base?: string, rows?: HubMotion[], options?: { fetch: typeof fetch }): Promise<HubMotion>;
  export function motionPath(id: string, root?: string): string;
  /** The regular files of a ustar archive, by path; a link or other special entry is refused. */
  export function untar(tar: Buffer): Map<string, Buffer>;
  export function readLock(root?: string): Lock;
  export function writeLock(lock: Lock, root?: string): void;
}

// The checker (tools/check.mjs): motion versions it can read.
declare module '@motionhub/cli' {
  export const SPECS: readonly string[];
  export function checkMotion(dir: string, options: { hub: boolean }): { code: string; at: string; message: string }[];
  export function parseFrontMatter(raw: string): { data: { tokens?: unknown } } | null;
  export function expandTokens(short: unknown): Record<string, unknown>;
}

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

  export function index(base?: string): Promise<HubMotion[]>;
  export function search(rows: HubMotion[], words: string[]): HubMotion[];
  export function getMotion(id: string, out: string, base?: string, rows?: HubMotion[]): Promise<HubMotion>;
  export function motionPath(id: string, root?: string): string;
  /** The regular files of a ustar archive, by path; a link or other special entry is refused. */
  export function untar(tar: Buffer): Map<string, Buffer>;
  export function readLock(root?: string): Lock;
  export function writeLock(lock: Lock, root?: string): void;
}

// The checker (tools/check.mjs): the newest motion spec it checks, which the agent's skill asks for.
declare module '@motionhub/cli' {
  export const SPEC: string;
}

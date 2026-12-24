import { REFERENCE_EXTENSIONS, type Asset } from './api';

const extensions: Record<Asset['kind'], string[]> = {
  clip: REFERENCE_EXTENSIONS,
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg'],
  font: ['woff', 'woff2', 'ttf', 'otf'],
  // What a <Sound> plays (ADR 0010), and what the preview's Web Audio and the export's ffmpeg both read.
  audio: ['mp3', 'wav', 'm4a', 'ogg'],
};
export const ASSET_EXTENSIONS = Object.values(extensions).flat();
export function assetKind(file: string): Asset['kind'] | null {
  const ext = /[^/\\]\.([a-z\d]+)$/i.exec(file)?.[1]?.toLowerCase();
  if (!ext) return null;
  return (Object.keys(extensions) as Asset['kind'][]).find(kind => extensions[kind].includes(ext)) ?? null;
}

import { extname } from 'node:path';
import type { Asset } from '../shared/api';

const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg']);
const FONTS = new Set(['.woff', '.woff2', '.ttf', '.otf']);
/** What a <Sound> plays (ADR 0010), and what the preview's Web Audio and the export's ffmpeg both read. */
const AUDIO = new Set(['.mp3', '.wav', '.m4a', '.ogg']);
export const ASSET_EXTENSIONS = [...IMAGES, ...FONTS, ...AUDIO].map((ext) => ext.slice(1));
export const assetKind = (file: string): Asset['kind'] | null => {
  const ext = extname(file).toLowerCase();
  return IMAGES.has(ext) ? 'image' : FONTS.has(ext) ? 'font' : AUDIO.has(ext) ? 'audio' : null;
};

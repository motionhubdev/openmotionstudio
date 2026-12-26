// A loudness preset sets integrated loudness (EBU R128, in LUFS) with true peak under -1 dBTP,
// or leaves the mix as it is, held under -1 dBFS. Picture settings are independent.

export interface ExportPreset {
  id: string;
  /** What it is for, as the export dialog lists it. */
  name: string;
  /** Integrated loudness in LUFS; null keeps the mix as mixed. */
  loudness: number | null;
}

export const EXPORT_PRESETS: readonly ExportPreset[] = [
  { id: 'original', name: 'As mixed', loudness: null },
  // YouTube, X, Instagram and TikTok play at about -14 LUFS and turn louder files down.
  { id: 'web', name: 'Web and social video', loudness: -14 },
  // Apple Podcasts and Spotify's speech level.
  { id: 'speech', name: 'Speech and podcasts', loudness: -16 },
  // EBU R128, for broadcast and festivals.
  { id: 'broadcast', name: 'Broadcast (EBU R128)', loudness: -23 },
];

/** The preset named `id`, or an error that lists them. */
export function exportPreset(id: string): ExportPreset {
  const preset = EXPORT_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`No export preset is called "${id}": ${EXPORT_PRESETS.map((p) => p.id).join(', ')}.`);
  return preset;
}

export const resolutionPresets = ['720', '1080', '1440', '2160'] as const;
export const frameRates = [24, 25, 30, 50, 60] as const;

export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
  quality: 'standard' | 'high' | 'ultra';
  codec: 'h264' | 'hevc';
  muted: boolean;
  subtitles: 'both' | 'track' | 'srt' | 'none';
  preset: string;
}

/** Keep the person's choices, not the dimensions of the last film they saved. */
export interface ExportPreferences extends Omit<ExportSettings, 'width' | 'height'> {
  resolution: 'original' | typeof resolutionPresets[number] | 'custom';
  customWidth: number;
  /** Zero follows the film, including fractional rates. */
  fps: number;
}

export const defaultPreferences: ExportPreferences = {
  resolution: 'original', customWidth: 1920, fps: 0, quality: 'high', codec: 'h264',
  muted: false, subtitles: 'both', preset: 'original',
};

const validSide = (n: unknown): n is number => typeof n === 'number' && n >= 16 && n <= 8192 && n % 2 === 0;
const dimensionError = 'Export dimensions must be even numbers from 16 to 8192, up to 8192 × 4320 pixels in total.';

function preferences(value: unknown): ExportPreferences {
  const invalid = 'Choose valid export settings.';
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(invalid);
  const { resolution, customWidth, fps, quality, codec, muted, subtitles, preset } = value as ExportPreferences;
  if (Object.keys(value).some(key => !Object.hasOwn(defaultPreferences, key)) ||
      (resolution !== 'original' && resolution !== 'custom' && !resolutionPresets.includes(resolution)) ||
      (fps !== 0 && !frameRates.some(rate => rate === fps)) ||
      !['standard', 'high', 'ultra'].includes(quality) || !['h264', 'hevc'].includes(codec) ||
      typeof muted !== 'boolean' || !['both', 'track', 'srt', 'none'].includes(subtitles) ||
      !EXPORT_PRESETS.some(p => p.id === preset)) throw new Error(invalid);
  if (!validSide(customWidth)) throw new Error(dimensionError);
  return { resolution, customWidth, fps, quality, codec, muted, subtitles, preset };
}

/** Only saved preferences may fall back to defaults. Never silently change a submitted export. */
export function readPreferences(value: unknown): ExportPreferences {
  try {
    return preferences(value);
  } catch {
    return { ...defaultPreferences };
  }
}

export function resolveExport(film: { width: number; height: number; fps: number; captions?: boolean | 'words' }, value: unknown): ExportSettings {
  const { resolution, customWidth, fps, quality, codec, muted, subtitles, preset } = preferences(value);
  if (![film.width, film.height].every(n => Number.isSafeInteger(n) && n > 0) || !Number.isFinite(film.fps) || film.fps <= 0)
    throw new Error('The film has an invalid size or frame rate.');
  // Presets name the short side in either orientation. Only the derived side needs rounding for 4:2:0.
  const scale = resolution === 'original' ? 1 : resolution === 'custom' ? customWidth / film.width
    : Number(resolution) / Math.min(film.width, film.height);
  const side = (n: number) => resolution === 'original' ? n : 2 * Math.round(n * scale / 2);
  const width = side(film.width);
  const height = side(film.height);
  if (!validSide(width) || !validSide(height) || width * height > 8192 * 4320) throw new Error(dimensionError);
  // A second track would show the same words over captions already drawn in the frame.
  const text = film.captions ? (subtitles === 'both' || subtitles === 'srt' ? 'srt' : 'none') : subtitles;
  return { width, height, fps: fps || film.fps, quality, codec, muted, subtitles: text, preset };
}

/** Decimal MB, not a bitrate target. CRF output also depends on movement and detail in the picture. */
export function estimateMB(settings: ExportSettings, seconds: number, audio: boolean): number {
  const bitsPerPixel = { standard: 0.08, high: 0.13, ultra: 0.21 }[settings.quality];
  const video = settings.width * settings.height * settings.fps * bitsPerPixel * (settings.codec === 'hevc' ? 0.65 : 1);
  const sound = audio && !settings.muted ? 192000 : 0;
  return (video + sound) * seconds / 8_000_000;
}

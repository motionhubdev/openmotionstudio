// The export's presets: what an MP4 is made for, and so how loud its sound is made. The picture is the film's own in each;
// a preset sets the sound's integrated loudness (EBU R128, in LUFS) with its true peak under -1 dBTP, or leaves the mix
// as it is, held under -1 dBFS.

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

/** Footage decodes an imported clip as a blob; the source of the <video> alone loses its identity. */
export function drawnMedia(element: Element): string | undefined {
  const src = element instanceof HTMLImageElement && element.naturalWidth ? element.currentSrc
    : element instanceof HTMLVideoElement && element.readyState >= 2 ? element.dataset.clip || element.currentSrc : undefined;
  return src && src.length <= 4096 && !/^(blob|data):/.test(src) ? src : undefined;
}

// A plugin's mark, wherever a service is named: its icon white on its brand colour, as the main process sends it with
// the plugin (a provider gets its preset's), or the name's initials where it has none. The icons are the plugins' own
// (plugins/<kind>/<id>/icon.svg, plugins/ICONS.md); drawn through <img>, an SVG runs nothing.
import { useState } from 'react';
import type { PluginMark } from '../../shared/api';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** Rounded tiles can have clear corners. Inset only cutouts that touch the edge. */
function fitSiteIcon(img: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  const size = 28;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, size, size);
  const pixels = ctx.getImageData(0, 0, size, size).data;
  let solid = 0;
  for (let i = 0; i < size; i++) {
    for (const index of [i, (size - 1) * size + i, size * i, size * i + size - 1]) {
      if (pixels[index * 4 + 3]! > 64) solid++;
    }
  }
  img.classList.toggle('inset', solid > 0 && solid < size * 2);
}

/** `className` sizes it for where it sits: the model menu's logo, a Settings row's avatar, a preset's mark. */
export function ServiceMark({ mark, name, className = 'provider-logo', siteIcon }: { siteIcon?: string; mark: PluginMark | null | undefined; name: string; className?: string }) {
  const [failed, setFailed] = useState<string>();
  if (siteIcon && failed !== siteIcon) return (
    <span className={`${className} custom-icon marked`} aria-hidden="true">
      <img key={siteIcon} src={siteIcon} alt="" onLoad={e => fitSiteIcon(e.currentTarget)} onError={() => setFailed(siteIcon)} />
    </span>
  );
  return mark && failed !== mark.url ? (
    <span className={`${className} marked`} style={{ background: mark.background }} aria-hidden="true">
      <img src={mark.url} alt="" onError={() => setFailed(mark.url)} />
    </span>
  ) : (
    <span className={`${className} initials`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

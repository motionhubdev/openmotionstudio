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

/** `className` sizes it for where it sits: the model menu's logo, a Settings row's avatar, a preset's mark. */
export function ServiceMark({ mark, name, className = 'provider-logo' }: { mark: PluginMark | null | undefined; name: string; className?: string }) {
  const [failed, setFailed] = useState<string>();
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

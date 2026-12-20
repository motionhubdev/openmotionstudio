// The composer's @ picker: what the next message can point at, the film's scenes, layers and lines and the project's
// assets and motions, in groups, narrowed by what is typed after the @. A pick joins the message's tray. Typed after a
// /, the same picker offers the person's skills (ADR 0065); a pick names one for the conversation.

import { SystemMessage, usePreferences } from './preferences';
import { useEffect, useState } from 'react';
import { type Asset, type ProjectMotion, type Reference, type ReferenceVideo, type SkillView, referenceVideo } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { sceneTitle } from './outline';
import { timecode } from './preview';
import { reason } from './reason';

export type PickGroup = 'Scenes' | 'Layers' | 'Lines' | 'Assets' | 'Motions' | 'References' | 'Skills';

/** What the picker matches and shows a pick by. */
interface PickWords {
  /** Its words for matching and showing: a scene's title, a layer's or motion's name, a line's text, a file's name. */
  label: string;
  /** Where it is, shown beside it: a scene's name, a file's path; a skill's description. */
  where?: string;
}
/** A pick after an @: the reference it adds to the tray. */
export type ReferencePick = PickWords & { group: Exclude<PickGroup, 'Skills'>; ref: Reference };
/** A pick after a /: the skill it names for the conversation (ADR 0065). */
export type SkillPick = PickWords & { group: 'Skills'; skill: string; command?: boolean };
/** One thing the picker offers. */
export type Pickable = ReferencePick | SkillPick;

/** The person's skills a / can name: those that can be read and are not named already. */
export function skillPicks(skills: SkillView[], named: string[]): SkillPick[] {
  return skills.filter((s) => !s.broken && !named.includes(s.name)).map((s) => ({ group: 'Skills', skill: s.name, label: s.name, where: s.description }));
}

/** Everything the next message can point at, in the picker's order. */
export function pickables(film: FilmInfo | null, assets: Asset[], motions: ProjectMotion[], references: ReferenceVideo[] = []): ReferencePick[] {
  const picks: ReferencePick[] = [];
  for (const scene of film?.scenes ?? []) {
    picks.push({ group: 'Scenes', label: sceneTitle(scene), where: timecode(scene.start), ref: { kind: 'scene', label: sceneTitle(scene), scene: scene.id, time: scene.start } });
  }
  for (const layer of film?.layers ?? []) {
    picks.push({ group: 'Layers', label: layer.id, where: 'the whole film', ref: { kind: 'layer', label: layer.id, layer: layer.id, time: 0 } });
  }
  for (const scene of film?.scenes ?? []) {
    const time = scene.start + Math.min(0.5, scene.duration / 2);
    for (const layer of scene.layers) {
      picks.push({ group: 'Layers', label: layer.id, where: sceneTitle(scene), ref: { kind: 'layer', label: layer.id, scene: scene.id, layer: layer.id, time } });
    }
  }
  for (const scene of film?.scenes ?? []) {
    for (const line of scene.lines) {
      picks.push({ group: 'Lines', label: line.text, where: sceneTitle(scene), ref: { kind: 'line', label: line.text, scene: scene.id, line: line.id, time: scene.start } });
    }
  }
  for (const asset of assets) {
    picks.push({
      group: 'Assets',
      label: asset.name,
      where: asset.path,
      ref: { kind: 'asset', label: asset.name, path: asset.path, detail: `Use this local ${asset.kind}: ${asset.path}` },
    });
  }
  for (const motion of motions) {
    picks.push({
      group: 'Motions',
      label: motion.name,
      where: motion.id,
      ref: { kind: 'motion', label: motion.name, path: motion.path, detail: `The project's motion ${motion.id}, in ${motion.path}: ${motion.line}` },
    });
  }
  for (const video of references) if (!video.missing) picks.push({ group: 'References', label: video.name, where: `${Math.round(video.seconds)} s`, ref: referenceVideo(video) });
  return picks;
}


/** How many of each group the picker shows while nothing narrows it. */
const PER_GROUP = 5;

/**
 * The picks that match what was typed after the @: every word of it found in a pick's words or where it is, those
 * whose words start with it first, in their groups' order. With nothing typed, the first few of each group.
 */
export function matchPicks<T extends Pickable>(picks: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) {
    const seen = new Map<PickGroup, number>();
    return picks.filter((p) => {
      const n = seen.get(p.group) ?? 0;
      seen.set(p.group, n + 1);
      return n < PER_GROUP;
    });
  }
  const order: PickGroup[] = ['Scenes', 'Layers', 'Lines', 'Assets', 'Motions', 'References', 'Skills'];
  return picks
    .map((pick, at) => {
      const text = `${pick.label} ${pick.where ?? ''}`.toLowerCase();
      return words.every((w) => text.includes(w)) ? { pick, at, starts: pick.label.toLowerCase().startsWith(words[0]!) } : null;
    })
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .sort((a, b) => order.indexOf(a.pick.group) - order.indexOf(b.pick.group) || Number(b.starts) - Number(a.starts) || a.at - b.at)
    .map((m) => m.pick)
    .slice(0, 30);
}

/**
 * What the person is typing after an @ (a reference) or a / (a skill) just before the caret, or null when the caret is
 * not in one. A second / closes it, so a path typed is text.
 */
export function mentionAt(text: string, caret: number): { start: number; query: string; sign: '@' | '/' } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)([@/])([^\s@/]*)$/.exec(before);
  return match ? { start: caret - match[3]!.length - 1, query: match[3]!, sign: match[2] as '@' | '/' } : null;
}

/** The picker over the composer: its matches in groups, the one in hand lit; the composer's keys move and pick. */
export function ReferencePicker({
  matches,
  active,
  loading,
  error,
  onPick,
  onHover,
  empty,
  label,
}: {
  matches: Pickable[];
  active: number;
  loading: boolean;
  error: string | null;
  onPick(pick: Pickable): void;
  onHover(index: number): void;
  /** What it says when nothing matches, in place of its own words. */
  empty?: string;
  /** Its name for assistive technology, in place of its own. */
  label?: string;
}) {
  const { t: tr } = usePreferences();
  return (
    <div className="reference-picker" role="listbox" aria-label={label ?? tr("Point the message at")}>
      {matches.map((pick, i) => (
        <div key={`${pick.group}:${i}`} role="presentation">
          {(i === 0 || matches[i - 1]!.group !== pick.group) && <div className="label picker-group">{tr(pick.group)}</div>}
          <button
            type="button"
            id={'skill' in pick && pick.command ? 'skill-' + pick.skill : undefined}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'active' : undefined}
            // The composer keeps the focus, so the caret and what was typed stay.
            onPointerDown={(e) => e.preventDefault()}
            onPointerEnter={() => onHover(i)}
            onClick={() => onPick(pick)}
          >
            <span className="picker-label">{pick.label}</span>
            {pick.where && <small className="mono">{'ref' in pick && pick.ref.kind === 'layer' && !pick.ref.scene && pick.where === 'the whole film' ? tr(pick.where) : pick.where}</small>}
          </button>
        </div>
      ))}
      {!matches.length && <p className="note">{loading ? tr("Looking through the project…") : error ? <SystemMessage text={error} error /> : empty ?? tr("Nothing here by that name.")}</p>}
      <p className="hint picker-keys">{tr("↑↓ to move · Enter to add · Esc to close")}</p>
    </div>
  );
}

/** The project's assets, motions and reference videos, asked for while the picker is open. */
export function useProjectFiles(open: boolean): { assets: Asset[]; motions: ProjectMotion[]; references: ReferenceVideo[]; loading: boolean; error: string | null } {
  const [files, setFiles] = useState<{ assets: Asset[]; motions: ProjectMotion[]; references: ReferenceVideo[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    Promise.all([window.studio.projectAssets(), window.studio.projectMotions(), window.studio.references()]).then(
      ([assets, motions, list]) => live && setFiles({ assets, motions, references: list.references, error: null }),
      (e) => live && setFiles({ assets: [], motions: [], references: [], error: reason(e) }),
    );
    return () => {
      live = false;
    };
  }, [open]);
  return { assets: files?.assets ?? [], motions: files?.motions ?? [], references: files?.references ?? [], loading: open && !files, error: files?.error ?? null };
}

// The composer's @ picker: what the next message can point at, the film's scenes, layers and lines and the project's
// assets and motions, in groups, narrowed by what is typed after the @. A pick joins the message's tray. Typed after a
// /, the same picker offers the person's skills (ADR 0065); a pick names one for the conversation.

import { SystemMessage, usePreferences } from './preferences';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { BuiltinCommand } from '../../shared/builtin-commands';
import { builtinTask, matchCommands, officialTask, type TaskCommand } from '../../shared/skill-commands';
import type { SkillCommand } from '../../shared/api';
import { type Asset, type ProjectMotion, type Reference, type ReferenceVideo, type SkillView, referenceVideo } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { sceneTitle } from './outline';
import { timecode } from './preview';
import { reason } from './reason';
import { referenceInfo } from './reference-view';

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
export type SkillPick = PickWords & { group: 'Skills'; skill: string };
type DomainPick = PickWords & { group: 'Built-in commands'; domain: string };
type CommandPick = PickWords & { group: 'Built-in commands' | 'Installed official skills'; skill: string; task: TaskCommand };
/** One thing the picker offers. */
export type Pickable = ReferencePick | SkillPick | DomainPick | CommandPick;

/** Browse by domain or search across both languages without losing the source of a choice. */
export function slashPicks(builtins: BuiltinCommand[], installed: SkillCommand[], personal: SkillPick[], query: string, chinese: boolean, domain?: string): Pickable[] {
  const result: Pickable[] = [];
  const add = (c: SkillCommand, task: TaskCommand, group: CommandPick['group']) => {
    result.push({ group, skill: c.id, task, label: chinese ? c.nameZh : c.name, where: '/' + c.id });
  };
  if (!domain && !query) {
    const groups = new Set<string>();
    for (const c of builtins) {
      if (groups.has(c.group)) continue;
      groups.add(c.group);
      result.push({ group: 'Built-in commands', domain: c.group, label: chinese ? c.groupZh : c.group });
    }
  } else {
    for (const c of matchCommands(builtins, query)) {
      if (!domain || domain === c.group) add(c, builtinTask(c.id), 'Built-in commands');
    }
  }
  if (!domain) {
    for (const c of matchCommands(installed, query)) add(c, officialTask(c), 'Installed official skills');
    result.push(...(query ? matchPicks(personal, query) : personal));
  }
  return result;
}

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
  for (const file of references) if (!file.missing) picks.push({ group: 'References', label: file.name, where: referenceInfo(file), ref: referenceVideo(file) });
  return picks;
}


/** How many of each group the picker shows while nothing narrows it. */
const PER_GROUP = 5;

/**
 * The picks that match what was typed after the @: every word of it found in a pick's words or where it is, those
 * whose words start with it first, in their groups' order. With nothing typed, the first few of each group.
 */
export function matchPicks<T extends ReferencePick | SkillPick>(picks: T[], query: string): T[] {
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
  back,
}: {
  back?: { label: string; click(): void };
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
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    if (active <= 0) el.scrollTop = 0;
    else el.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [active, back?.label]);
  return (
    <div className="reference-picker" ref={list} role="listbox" aria-label={label ?? tr("Point the message at")}>
      {back && <button type="button" className="picker-back" aria-label={tr('Back')} onPointerDown={e => e.preventDefault()} onClick={back.click}><ChevronLeft size={14}/>{back.label}</button>}
      {matches.map((pick, i) => (
        <div key={`${pick.group}:${i}`} role="presentation">
          {!back && (i === 0 || matches[i - 1]!.group !== pick.group) && <div className="label picker-group">{pick.group === 'Skills' ? tr('Personal skills') : tr(pick.group)}</div>}
          <button
            type="button"
            id={'task' in pick ? (pick.group === 'Built-in commands' ? 'builtin-' : 'skill-') + pick.skill : undefined}
            data-domain={'domain' in pick ? pick.domain : undefined}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'active' : undefined}
            // The composer keeps the focus, so the caret and what was typed stay.
            onPointerDown={(e) => e.preventDefault()}
            onPointerEnter={() => onHover(i)}
            onClick={() => onPick(pick)}
          >
            {'skill' in pick ? <>
              <span className="picker-label mono" title={'/' + pick.skill}>/{pick.skill}</span>
              <small title={'task' in pick ? pick.label : pick.where}>{'task' in pick ? pick.label : pick.where}</small>
            </> : <>
              <span className="picker-label">{pick.label}</span>
              {'domain' in pick && <ChevronRight size={14} aria-hidden="true" />}
              {pick.where && <small className="mono">{'ref' in pick && pick.ref.kind === 'layer' && !pick.ref.scene && pick.where === 'the whole film' ? tr(pick.where) : pick.where}</small>}
            </>}
          </button>
        </div>
      ))}
      {!matches.length && <p className="note">{loading ? tr("Looking through the project…") : error ? <SystemMessage text={error} error /> : empty ?? tr("Nothing here by that name.")}</p>}
      <p className="hint picker-keys">{tr("↑↓ to move · Enter to add · Esc to close")}</p>
    </div>
  );
}

/** The project's assets, motions and reference files, asked for while the picker is open. */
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

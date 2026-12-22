import type { Lane, Side } from '../types';
import { Context, LANES } from './context';

export type ModeId = 'epic' | 'legend' | 'mythic' | 'tournament';
export interface Step { kind: 'ban' | 'pick'; side: Side; n: number }
export interface Mode { id: ModeId; name: string; note: string; steps: Step[] }

const other = (s: Side): Side => (s === 'blue' ? 'red' : 'blue');
function steps(kind: Step['kind'], order: string, start: Record<Side, number>): Step[] {
  return [...order].map((ch) => { const side: Side = ch === 'B' ? 'blue' : 'red'; return { kind, side, n: ++start[side] }; });
}
function build(...phases: [Step['kind'], string][]): Step[] {
  const n = { ban: { blue: 0, red: 0 }, pick: { blue: 0, red: 0 } };
  return phases.flatMap(([k, o]) => steps(k, o, n[k]));
}
const SNAKE = 'BRRBBRRBBR';

export const MODES: Mode[] = [
  { id: 'mythic', name: 'Mythic and above', note: '5 bans each, then picks 1-2-2-2-2-1.', steps: build(['ban', 'BRBRBRBRBR'], ['pick', SNAKE]) },
  { id: 'legend', name: 'Legend', note: '4 bans each, then picks 1-2-2-2-2-1.', steps: build(['ban', 'BRBRBRBR'], ['pick', SNAKE]) },
  { id: 'epic', name: 'Epic', note: '3 bans each, then picks 1-2-2-2-2-1.', steps: build(['ban', 'BRBRBR'], ['pick', SNAKE]) },
  { id: 'tournament', name: 'Tournament', note: '3 bans each, 3 picks each, 2 more bans, last 2 picks.', steps: build(['ban', 'BRBRBR'], ['pick', 'BRRBBR'], ['ban', 'RBRB'], ['pick', 'RBBR']) },
];
export const modeOf = (id: ModeId) => MODES.find((m) => m.id === id)!;

/** A hero id, or 0 for a skipped ban. Slots line up with the mode's steps. */
export interface Draft { id: string; mode: ModeId; mySide: Side; practice: boolean; slots: number[]; lanes: Record<number, Lane>; startedAt: number }

export const newDraft = (mode: ModeId, mySide: Side, practice: boolean): Draft => ({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, mode, mySide, practice, slots: [], lanes: {}, startedAt: Date.now() });
export const current = (d: Draft): Step | null => modeOf(d.mode).steps[d.slots.length] ?? null;
export const isDone = (d: Draft) => d.slots.length === modeOf(d.mode).steps.length;
export const taken = (d: Draft) => new Set(d.slots.filter((s) => s > 0));

export function chosen(d: Draft, side: Side, kind: Step['kind']): { index: number; step: Step; hero: number | null }[] {
  return modeOf(d.mode).steps.flatMap((step, index) => (step.side === side && step.kind === kind ? [{ index, step, hero: d.slots[index] ?? null }] : []));
}
export const picks = (d: Draft, side: Side) => chosen(d, side, 'pick').flatMap((s) => (s.hero ? [s.hero] : []));
export const picksLeft = (d: Draft, side: Side) => 5 - picks(d, side).length;

export function choose(d: Draft, hero: number): Draft {
  const step = current(d);
  if (!step) throw new Error('The draft is complete.');
  if (hero === 0 && step.kind === 'pick') throw new Error('A pick cannot be skipped.');
  if (hero !== 0 && taken(d).has(hero)) throw new Error('That hero is already picked or banned.');
  return { ...d, slots: [...d.slots, hero] };
}
export const undo = (d: Draft): Draft => ({ ...d, slots: d.slots.slice(0, -1) });
/** Swap the hero in a slot that has already been filled. */
export function replace(d: Draft, index: number, hero: number): Draft {
  if (index >= d.slots.length) throw new Error('That slot is still empty.');
  if (hero === 0 && modeOf(d.mode).steps[index]!.kind === 'pick') throw new Error('A pick cannot be skipped.');
  if (hero !== 0 && d.slots.some((s, i) => s === hero && i !== index)) throw new Error('That hero is already picked or banned.');
  const lanes = { ...d.lanes }; delete lanes[d.slots[index]!];
  return { ...d, lanes, slots: d.slots.map((s, i) => (i === index ? hero : s)) };
}
export { other };

/** Puts each hero in a lane. Uses the player's own choice first, then the hero's official lanes. */
export function assignLanes(c: Context, heroes: number[], fixed: Record<number, Lane> = {}): { lanes: Map<number, Lane>; offRole: number[]; open: Lane[] } {
  let best: Lane[] = [], bestCost = Infinity;
  const costOf = (id: number, lane: Lane) => {
    if (fixed[id]) return fixed[id] === lane ? 0 : 1000;
    const i = c.hero(id).lanes.indexOf(lane); return i === 0 ? 0 : i > 0 ? 1 : 10;
  };
  const walk = (i: number, free: Lane[], acc: Lane[], cost: number) => {
    if (cost >= bestCost) return;
    if (i === heroes.length) { best = acc; bestCost = cost; return; }
    for (const l of free) walk(i + 1, free.filter((x) => x !== l), [...acc, l], cost + costOf(heroes[i]!, l));
  };
  walk(0, LANES, [], 0);
  const lanes = new Map(heroes.map((h, i) => [h, best[i]!]));
  return { lanes, offRole: heroes.filter((h) => !fixed[h] && !c.hero(h).lanes.includes(lanes.get(h)!)), open: LANES.filter((l) => !best.includes(l)) };
}

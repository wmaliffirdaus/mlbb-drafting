import type { Lane, Side } from '../types';
import { Context, LANES } from './context';

export type ModeId = 'epic' | 'legend' | 'mythic' | 'tournament';
export interface Step { kind: 'ban' | 'pick'; side: Side; n: number; /** Bans in the same round happen at the same moment, hidden from the other team. */ round?: number }
export interface Mode { id: ModeId; name: string; note: string; steps: Step[]; /** Bans per team in each blind round. */ rounds?: number[] }

const other = (s: Side): Side => (s === 'blue' ? 'red' : 'blue');
function steps(kind: Step['kind'], order: string, start: Record<Side, number>): Step[] {
  return [...order].map((ch) => { const side: Side = ch === 'B' ? 'blue' : 'red'; return { kind, side, n: ++start[side] }; });
}
function build(...phases: [Step['kind'], string][]): Step[] {
  const n = { ban: { blue: 0, red: 0 }, pick: { blue: 0, red: 0 } };
  return phases.flatMap(([k, o]) => steps(k, o, n[k]));
}
const SNAKE = 'BRRBBRRBBR';
/** Ranked: both teams ban together in rounds. `first` only decides whose bans are entered first. */
function ranked(rounds: number[], first: Side = 'blue'): Step[] {
  const n: Record<Side, number> = { blue: 0, red: 0 };
  const bans = rounds.flatMap((size, r) => [first, other(first)].flatMap((side) => Array.from({ length: size }, (): Step => ({ kind: 'ban', side, n: ++n[side], round: r + 1 }))));
  return [...bans, ...build(['pick', SNAKE])];
}

export const MODES: Mode[] = [
  { id: 'mythic', name: 'Mythic and above', note: '5 bans each, both teams at once, then picks 1-2-2-2-2-1.', rounds: [2, 2, 1], steps: ranked([2, 2, 1]) },
  { id: 'legend', name: 'Legend', note: '4 bans each, both teams at once, then picks 1-2-2-2-2-1.', rounds: [2, 2], steps: ranked([2, 2]) },
  { id: 'epic', name: 'Epic', note: '3 bans each, both teams at once, then picks 1-2-2-2-2-1.', rounds: [2, 1], steps: ranked([2, 1]) },
  { id: 'tournament', name: 'Tournament', note: '3 bans each, 3 picks each, 2 more bans, last 2 picks.', steps: build(['ban', 'BRBRBR'], ['pick', 'BRRBBR'], ['ban', 'RBRB'], ['pick', 'RBBR']) },
];
export const modeOf = (id: ModeId) => MODES.find((m) => m.id === id)!;
/** Ranked bans used to be stored one team at a time. Drafts from then keep that order, or bans would change sides. */
const OLD_STEPS: Partial<Record<ModeId, Step[]>> = { mythic: build(['ban', 'BRBRBRBRBR'], ['pick', SNAKE]), legend: build(['ban', 'BRBRBRBR'], ['pick', SNAKE]), epic: build(['ban', 'BRBRBR'], ['pick', SNAKE]) };
const RED_FIRST = new Map(MODES.map((m) => [m.id, m.rounds ? ranked(m.rounds, 'red') : m.steps]));
/** You always enter your own team's bans first, because in game you see the enemy's only after the round. */
export const stepsOf = (d: Pick<Draft, 'mode' | 'order' | 'mySide'>): Step[] =>
  (d.order ? undefined : OLD_STEPS[d.mode]) ?? (d.order === 3 && d.mySide === 'red' ? RED_FIRST.get(d.mode)! : modeOf(d.mode).steps);

/** One of our players: the lane they queued for and the heroes they often play, as shown on the draft screen. */
export interface Mate { lane: Lane | null; heroes: number[] }

/** A hero id, or 0 for a skipped ban. Slots line up with the mode's steps. */
export interface Draft { id: string; mode: ModeId; mySide: Side; practice: boolean; slots: number[]; lanes: Record<number, Lane>; startedAt: number; /** Our five players from top to bottom. Player 1 makes pick 1. */ team?: Mate[]; /** Which of them holds this phone. */ me?: number; /** 3 = ranked bans in blind rounds, own team first. 2 = same, blue first. Missing = one at a time. */ order?: 2 | 3 }

export const newDraft = (mode: ModeId, mySide: Side, practice: boolean): Draft => ({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, mode, mySide, practice, slots: [], lanes: {}, startedAt: Date.now(), order: 3 });
/**
 * The slot whose turn it is, or -1. Live tracking can fill later slots first, so once the last slot is filled this is
 * your own team's first pick that is still open. An open enemy pick at that point is one that could not be read.
 */
export function turnAt(d: Draft): number {
  const steps = stepsOf(d); return d.slots.length < steps.length ? d.slots.length : steps.findIndex((s, i) => s.kind === 'pick' && s.side === d.mySide && !d.slots[i]);
}
export const current = (d: Draft): Step | null => stepsOf(d)[turnAt(d)] ?? null;
export const isDone = (d: Draft) => turnAt(d) < 0;
export const taken = (d: Draft) => new Set(d.slots.filter((s) => s > 0));
/** How many bans the team on turn makes together from here. Picks are always one at a time, so advice can follow each one. */
export function banGroup(d: Draft): number {
  const steps = stepsOf(d), now = current(d); if (now?.kind !== 'ban') return 1;
  let n = 0; for (let i = d.slots.length; steps[i]?.kind === 'ban' && steps[i]!.side === now.side; i++) n++;
  return n;
}
/** Heroes that cannot go in this step. Both teams can hit the same hero only within one blind round. */
export function blocked(d: Draft, step: Step, except = -1): Set<number> {
  const steps = stepsOf(d), shared = step.kind === 'ban' && !!modeOf(d.mode).rounds;
  return new Set(d.slots.filter((s, i) => s > 0 && i !== except && !(shared && steps[i]!.kind === 'ban' && steps[i]!.side !== step.side && steps[i]!.round === step.round)));
}
/** The draft as the team on turn sees it: bans the other team is making in the same round are hidden. */
export function seenBy(d: Draft): Draft {
  const steps = stepsOf(d), now = current(d); if (now?.kind !== 'ban' || !now.round) return d;
  return { ...d, slots: d.slots.map((s, i) => (steps[i]!.round === now.round && steps[i]!.side !== now.side ? 0 : s)) };
}
/** Empty slots the other team is filling at this same moment. */
export function alsoBanning(d: Draft): number[] {
  const now = current(d); if (now?.kind !== 'ban' || !now.round) return [];
  return stepsOf(d).flatMap((s, i) => (i >= d.slots.length && s.round === now.round && s.side !== now.side ? [i] : []));
}

export function chosen(d: Draft, side: Side, kind: Step['kind']): { index: number; step: Step; hero: number | null }[] {
  return stepsOf(d).flatMap((step, index) => (step.side === side && step.kind === kind ? [{ index, step, hero: d.slots[index] ?? null }] : []));
}
export const picks = (d: Draft, side: Side) => chosen(d, side, 'pick').flatMap((s) => (s.hero ? [s.hero] : []));
export const picksLeft = (d: Draft, side: Side) => 5 - picks(d, side).length;

export function choose(d: Draft, hero: number): Draft {
  const step = current(d);
  if (!step) throw new Error('The draft is complete.');
  if (hero === 0 && step.kind === 'pick') throw new Error('A pick cannot be skipped.');
  if (hero !== 0 && blocked(d, step).has(hero)) throw new Error('That hero is already picked or banned.');
  const at = turnAt(d); return { ...d, slots: at < d.slots.length ? d.slots.map((s, i) => (i === at ? hero : s)) : [...d.slots, hero] };
}
export const undo = (d: Draft): Draft => ({ ...d, slots: d.slots.slice(0, -1) });
/** Swap the hero in a slot that has already been filled. */
export function replace(d: Draft, index: number, hero: number): Draft {
  if (index >= d.slots.length) throw new Error('That slot is still empty.');
  if (hero === 0 && stepsOf(d)[index]!.kind === 'pick') throw new Error('A pick cannot be skipped.');
  if (hero !== 0 && blocked(d, stepsOf(d)[index]!, index).has(hero)) throw new Error('That hero is already picked or banned.');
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
/** The draft as if this team took this hero with its next pick. */
export function withPick(d: Draft, side: Side, hero: number): Draft {
  const steps = stepsOf(d), at = steps.findIndex((s, i) => s.kind === 'pick' && s.side === side && !d.slots[i]); if (at < 0) return d;
  return { ...d, slots: Array.from({ length: Math.max(d.slots.length, at + 1) }, (_, i) => (i === at ? hero : d.slots[i] ?? 0)) };
}

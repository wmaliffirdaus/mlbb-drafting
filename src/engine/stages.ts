import type { Hero, Lane, Rank, Side } from '../types';
import { Context } from './context';
import { assignLanes, picks, picksLeft, type Draft } from './draft';
import { chance, winPoints } from './winrate';

/**
 * Who is ahead early, mid and late.
 *
 * Moonton publishes how often each hero wins matches that end after 10, 12, ... 20 minutes. A hero who wins more of the
 * short matches than usual moves the early estimate up, and so on. The three stages average out to the normal win
 * estimate, so they never tell a different story.
 */
export type StageId = 'early' | 'mid' | 'late';
/** Positions in the measured curve, which every hero has at the same six times. */
const STAGES: { id: StageId; name: string; at: [number, number] }[] = [{ id: 'early', name: 'Early', at: [0, 1] }, { id: 'mid', name: 'Mid', at: [2, 3] }, { id: 'late', name: 'Late', at: [4, 5] }];
const POINTS = 6;
/** A hero is named for a stage when they win at least this many points more there than in their other matches. */
const NAMED = 1.5;
/** Closer than this many percent counts as even. */
export const EVEN = 2;

const curveOf = (h: Hero, lane?: Lane) => { const own = lane && h.builds[lane]?.timeline; return own && own.length === POINTS ? own : h.builds[h.lanes[0]!]?.timeline ?? []; };
/** Points above or below the hero's own average at each time. */
function swing(h: Hero, lane?: Lane): number[] | null {
  const t = curveOf(h, lane); if (t.length !== POINTS) return null;
  const mean = t.reduce((a, x) => a + x[1], 0) / POINTS; return t.map((x) => (x[1] - mean) * 100);
}
/** The usual swing of all heroes. Taking it away leaves what is special about this hero. */
const usual = new WeakMap<Context, number[]>();
function typical(c: Context) {
  let u = usual.get(c); if (u) return u;
  const all = c.data.heroes.flatMap((h) => { const s = swing(h); return s ? [s] : []; });
  u = Array.from({ length: POINTS }, (_, i) => all.reduce((a, s) => a + s[i]!, 0) / Math.max(1, all.length)); usual.set(c, u); return u;
}

export interface Stage { id: StageId; name: string; from: number; to: number; blue: number; red: number; /** Heroes who are at their best in this stage. */ best: Record<Side, number[]> }
export interface StageReport { stages: Stage[]; /** The minute from which the other team is ahead, if the lead changes. */ turn: { minute: number; to: Side } | null; /** Picks not known yet. */ open: number }

export function stageReport(c: Context, d: Draft, rank: Rank): StageReport {
  const u = typical(c), base = winPoints(c, d, rank);
  const team = (side: Side) => { const ids = picks(d, side), lanes = assignLanes(c, ids, d.lanes).lanes; return ids.map((id) => ({ id, s: swing(c.hero(id), lanes.get(id))?.map((x, i) => x - u[i]!) ?? Array.from({ length: POINTS }, () => 0) })); };
  const teams = { blue: team('blue'), red: team('red') };
  const shift = (i: number) => teams.blue.reduce((a, h) => a + h.s[i]!, 0) - teams.red.reduce((a, h) => a + h.s[i]!, 0);
  const minutes = curveOf(c.data.heroes[0]!).map((x) => x[0]);
  const stages = STAGES.map(({ id, name, at }): Stage => {
    const blue = chance(base, at.reduce((a, i) => a + shift(i), 0) / at.length);
    const best = (side: Side) => teams[side].map((h) => ({ id: h.id, v: at.reduce((a, i) => a + h.s[i]!, 0) / at.length })).filter((h) => h.v >= NAMED).sort((a, b) => b.v - a.v).slice(0, 2).map((h) => h.id);
    return { id, name, from: minutes[at[0]] ?? 0, to: minutes[at[1]] ?? 0, blue, red: 1 - blue, best: { blue: best('blue'), red: best('red') } };
  });
  // The lead only counts as changed when both the first and the last stage have a clear leader.
  const lead = (s: Stage): Side | null => { const p = percent(s).blue - 50; return Math.abs(p) <= EVEN ? null : p > 0 ? 'blue' : 'red'; };
  const first = lead(stages[0]!), last = lead(stages[2]!); let turn: StageReport['turn'] = null;
  if (first && last && first !== last) { const sign = last === 'blue' ? 1 : -1; let i = POINTS - 1; while (i > 0 && (chance(base, shift(i - 1)) - 0.5) * sign > 0) i--; turn = { minute: minutes[i]!, to: last }; }
  return { stages, turn, open: picksLeft(d, 'blue') + picksLeft(d, 'red') };
}
/** Whole numbers that add up to 100. */
export const percent = (s: Pick<Stage, 'blue'>) => { const blue = Math.round(s.blue * 100); return { blue, red: 100 - blue }; };

/** One plain sentence for the player. */
export function stageSummary(r: StageReport, me: Side): string {
  const mine = r.stages.map((s) => percent(s)[me] - 50), who = (n: number) => (n > 0 ? 'Your team' : 'The enemy');
  if (mine.every((n) => Math.abs(n) <= EVEN)) return 'Close at every stage.';
  if (r.turn) return r.turn.to === me ? `The enemy starts ahead. Your team takes over from about ${r.turn.minute} minutes, so play for time.` : `Your team starts ahead. The enemy takes over from about ${r.turn.minute} minutes, so try to finish early.`;
  const top = mine.reduce((a, n, i) => (Math.abs(n) > Math.abs(mine[a]!) ? i : a), 0), name = r.stages[top]!.name.toLowerCase();
  if (mine.every((n) => n > EVEN) || mine.every((n) => n < -EVEN)) return `${who(mine[0]!)} is ahead at every stage, most in the ${name} game.`;
  return `${who(mine[top]!)} is ahead in the ${name} game. The rest is ${mine.some((n, i) => i !== top && Math.sign(n) !== Math.sign(mine[top]!) && Math.abs(n) > EVEN) ? 'mixed' : 'closer'}.`;
}

import type { Rank, Reason, Side } from '../types';
import { Context, hardCc, isDurable } from './context';
import { assignLanes, other, picks, picksLeft, stepsOf, taken, type Draft } from './draft';
import { edge, pairing, type Edge } from './matchup';
import { metaTable } from './meta';
import { suggestPicks } from './recommend';

/**
 * Estimated chance of winning from the draft alone.
 *
 * Every part is in points of win rate, so they can be added: hero win rates, the 25 matchups, the pairs in each
 * team and gaps in the line-up. No public match records exist to calibrate the total against, so it is
 * deliberately held back (HOLD, LIMIT): players decide more than the draft does.
 */
const HOLD = 0.6;
const LIMIT = 0.25;
/** Weight of skill rules and Moonton's lists next to measured match data. */
const JUDGED = 0.25;
/** An open slot is worth the average of this many of the best heroes left, because nobody picks perfectly. */
const LIKELY = 5;

/** Points above 50% this patch. Rarely picked heroes count for less. */
export function strength(c: Context, id: number, rank: Rank) {
  const m = metaTable(c, rank).get(id);
  return m ? (m.win - 0.5) * 100 * (m.pick / (m.pick + 0.0015)) : 0;
}
const versus = (e: Edge) => (e.measured ?? 0) + JUDGED * (e.points - (e.measured ?? 0));
export const duel = (c: Context, a: number, b: number) => versus(edge(c, a, b));
export function duo(c: Context, a: number, b: number) {
  const p = pairing(c, a, b), m = Math.max(-5, p.measured ?? 0);
  return Math.max(-3, m) + JUDGED * (p.points - m);
}
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** Points lost to gaps in the line-up. Gaps count for more as fewer picks are left to fix them. */
export function shape(c: Context, team: number[], lanes: Draft['lanes']) {
  const hs = team.map((i) => c.hero(i)); let p = -5 * assignLanes(c, team, lanes).offRole.length;
  if (team.length >= 3) {
    const late = (team.length - 2) / 3;
    if (!hs.some(isDurable)) p -= 2 * late;
    if (sum(hs.map(hardCc)) < team.length) p -= 1.5 * late;
    if (['physical', 'magic'].some((t) => hs.every((h) => h.mech.dmg === t))) p -= 2 * late;
  }
  return p;
}

/** Points in blue's favour to a chance. `extra` points are not held back yet. */
export const chance = (points: number, extra = 0) => Math.max(LIMIT, Math.min(1 - LIMIT, 1 / (1 + Math.exp(-(points + extra * HOLD) / 25))));

export type Factor = 'heroes' | 'matchups' | 'synergy' | 'shape' | 'open';
export interface WinEstimate { blue: number; red: number; /** Points in blue's favour, after holding back. */ factors: Record<Factor, number> }

/** The estimate for any two line-ups. `order` lists who still has to pick. */
function estimate(c: Context, blue: number[], red: number[], order: Side[], gone: Set<number>, lanes: Draft['lanes'], rank: Rank): WinEstimate {
  const team = { blue, red };
  const both = (f: (t: number[]) => number) => f(blue) - f(red);
  const factors: Record<Factor, number> = {
    heroes: both((t) => sum(t.map((i) => strength(c, i, rank)))),
    matchups: sum(blue.flatMap((a) => red.map((b) => duel(c, a, b)))),
    synergy: both((t) => sum(t.flatMap((a, i) => t.slice(i + 1).map((b) => duo(c, a, b))))),
    shape: both((t) => shape(c, t, lanes)),
    open: 0,
  };
  if (order.length) {
    const left = c.data.heroes.filter((h) => !gone.has(h.id));
    const plan = (s: Side) => ({
      open: assignLanes(c, team[s], lanes).open,
      list: left.map((h) => ({ h, v: strength(c, h.id, rank) + sum(team[other(s)].map((e) => duel(c, h.id, e))) + sum(team[s].map((m) => duo(c, h.id, m))) })).sort((a, b) => b.v - a.v),
    });
    const plans = { blue: plan('blue'), red: plan('red') }, used = new Set<number>();
    for (const s of order) {
      const p = plans[s], best = p.list.filter((x) => !used.has(x.h.id) && x.h.lanes.some((l) => p.open.includes(l))).slice(0, LIKELY);
      if (!best[0]) continue;
      factors.open += (s === 'blue' ? 1 : -1) * (sum(best.map((x) => x.v)) / best.length);
      used.add(best[0].h.id); const lane = best[0].h.lanes.find((l) => p.open.includes(l)); p.open = p.open.filter((l) => l !== lane);
    }
  }
  for (const k of Object.keys(factors) as Factor[]) factors[k] *= HOLD;
  const p = chance(sum(Object.values(factors)));
  return { blue: p, red: 1 - p, factors };
}

/** Who still picks, in order. A slot being edited holds 0 and counts as open. */
const toPick = (d: Draft) => stepsOf(d).flatMap((s, i) => (s.kind === 'pick' && !d.slots[i] ? [s.side] : []));
export const winChance = (c: Context, d: Draft, rank: Rank) => estimate(c, picks(d, 'blue'), picks(d, 'red'), toPick(d), taken(d), d.lanes, rank);
/** The same estimate in points, before it is limited to a range. */
export const winPoints = (c: Context, d: Draft, rank: Rank) => sum(Object.values(winChance(c, d, rank).factors));

/** The estimate for `side` if it picked this hero now. */
export function winWith(c: Context, d: Draft, side: Side, hero: number, rank: Rank) {
  const t = { blue: picks(d, 'blue'), red: picks(d, 'red') }; t[side] = [...t[side], hero];
  const order = toPick(d); const at = order.indexOf(side); if (at >= 0) order.splice(at, 1);
  return estimate(c, t.blue, t.red, order, taken(d).add(hero), d.lanes, rank)[side];
}

/** Both percentages as whole numbers that always add up to 100. */
export const whole = (w: WinEstimate) => { const blue = Math.round(w.blue * 100); return { blue, red: 100 - blue }; };

/** Compared with the other heroes still open, because every hero has some counter. */
export type Risk = 'low' | 'some' | 'high';
export interface BestPick {
  id: number; /** Our win estimate after this pick. */ win: number; risk: Risk; caution: Reason | null; reasons: Reason[];
  /** What this hero adds to our side of the estimate, in the same points. */
  parts: { counter: number; synergy: number; heroes: number; shape: number };
  /** Every enemy picked so far, best matchup first. */
  against: { id: number; points: number; /** Win rate points measured in real matches. */ measured: number | null; /** What the skills or Moonton's lists say, when it agrees with the points. */ reason: Reason | null }[];
  /** Loses to the enemy picks taken together, however strong the hero is this patch. */
  countered: boolean;
  /** Plays a lane the team still needs. */
  fits: boolean;
}
/** From here on a matchup is called good or bad. */
export const CLEAR = 0.7;

/**
 * Picks with the highest win estimate first, for the lanes still open. A hero who loses to the enemy picks overall, or who is easy to punish with
 * picks the enemy still has, comes after all others, so a strong patch alone never puts anyone on top.
 */
export function bestPicks(c: Context, d: Draft, side: Side, rank: Rank, n = 7): BestPick[] {
  const mine = picks(d, side), enemy = picks(d, other(side)), gone = taken(d), meta = metaTable(c, rank);
  const why = new Map(suggestPicks(c, d, side, rank, c.data.heroes.length).map((s) => [s.id, s.reasons]));
  const base = shape(c, mine, d.lanes), off = assignLanes(c, mine, d.lanes).offRole.length, toCome = picksLeft(d, other(side)), pressure = Math.min(1, toCome / 3);
  const foeLanes = assignLanes(c, enemy).open;
  const pool = toCome ? c.data.heroes.filter((h) => !gone.has(h.id) && (meta.get(h.id)?.pick ?? 0) >= 0.004 && h.lanes.some((l) => foeLanes.includes(l))) : [];
  const rows = c.data.heroes.filter((h) => !gone.has(h.id)).map((h) => {
    const now = enemy.map((e) => ({ e: edge(c, h.id, e), v: duel(c, h.id, e) })).sort((a, b) => b.v - a.v);
    const later = pool.filter((x) => x.id !== h.id).map((x) => ({ e: edge(c, h.id, x.id), v: duel(c, h.id, x.id) })).sort((a, b) => a.v - b.v).slice(0, 3);
    const last = now[now.length - 1], worst = Math.min(0, last?.v ?? 0), exposed = later.length ? (Math.min(0, sum(later.map((x) => x.v)) / later.length)) * pressure : 0;
    const danger = Math.min(worst, exposed);
    const bad = worst <= exposed ? last : later[0];
    const reason = danger < -0.6 ? bad?.e.reasons[0] : undefined;
    const caution = reason ? { ...reason, text: worst <= exposed ? reason.text : `${c.hero(bad!.e.b).name} is still open. ${reason.text}` } : null;
    const total = sum(now.map((x) => x.v));
    return {
      id: h.id, win: winWith(c, d, side, h.id, rank), reasons: why.get(h.id)?.length ? why.get(h.id)! : [{ text: `Wins ${((meta.get(h.id)?.win ?? 0) * 100).toFixed(1)}% of matches this patch.`, basis: 'measured' as const, weight: 0 }], danger, caution, countered: total < -CLEAR, fits: assignLanes(c, [...mine, h.id], d.lanes).offRole.length <= off,
      parts: { counter: total * HOLD, synergy: sum(mine.map((m) => duo(c, h.id, m))) * HOLD, heroes: strength(c, h.id, rank) * HOLD, shape: (shape(c, [...mine, h.id], d.lanes) - base) * HOLD },
      // A reason that points the other way would only confuse.
      against: now.map(({ e, v }) => ({ id: e.b, points: v, measured: e.measured, reason: e.points * v > 0 ? e.reasons.find((r) => r.basis !== 'measured') ?? null : null })),
    };
  });
  const scale = rows.map((r) => r.danger).sort((a, b) => b - a);
  const [low, some] = [0.4, 0.75].map((q) => scale[Math.floor(scale.length * q)]!) as [number, number];
  const rate = (x: number): Risk => (x >= low || x > -0.6 ? 'low' : x >= some ? 'some' : 'high');
  const group = (r: BestPick) => (!r.fits ? 3 : r.risk === 'high' ? 2 : r.countered ? 1 : 0);
  return rows.map(({ danger, ...r }): BestPick => ({ ...r, risk: rate(danger) })).sort((a, b) => group(a) - group(b) || b.win - a.win).slice(0, n);
}

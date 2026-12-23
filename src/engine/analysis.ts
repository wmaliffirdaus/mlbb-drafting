import type { Hero, Lane, Rank, Side } from '../types';
import { Context, LANE_NAME, count, hardCc, has, isBurst, isDurable, isMobile, isSquishy, isSustain, list } from './context';
import { assignLanes, other, picks, type Draft } from './draft';
import { edge, pairing, type Edge, type Pair } from './matchup';
import { EVEN, percent, stageReport } from './stages';

export type MetricId = 'control' | 'teamfight' | 'damage' | 'durability' | 'mobility' | 'sustain' | 'early' | 'late';
export const METRIC_NAME: Record<MetricId, string> = { control: 'Crowd control', teamfight: 'Team fight', damage: 'Damage', durability: 'Durability', mobility: 'Mobility', sustain: 'Sustain', early: 'Early game', late: 'Late game' };
export const METRICS = Object.keys(METRIC_NAME) as MetricId[];

/** Win rate at the start and end of the match-length curve, compared with the hero's own middle. */
function curve(h: Hero): [number, number] {
  const t = h.builds[h.lanes[0]!]?.timeline ?? []; if (t.length < 3) return [0, 0];
  const mean = t.reduce((a, x) => a + x[1], 0) / t.length;
  return [t[0]![1] - mean, t[t.length - 1]![1] - mean];
}
const VALUE: Record<MetricId, (h: Hero) => number> = {
  control: (h) => Math.min(hardCc(h), 3) + Math.min(count(h, 'aoecc'), 2) * 0.5 + h.bars[2] / 50,
  teamfight: (h) => Math.min(count(h, 'aoecc'), 3) + (has(h, 'teamheal') ? 1 : 0) + (has(h, 'teamshield') ? 0.7 : 0) + h.bars[2] / 60 + h.bars[0] / 120,
  damage: (h) => h.bars[1],
  durability: (h) => h.bars[0],
  mobility: (h) => Math.min(count(h, 'dash'), 3),
  sustain: (h) => Math.min(count(h, 'heal'), 2) + (has(h, 'teamheal') ? 2 : 0) + (has(h, 'shield') ? 0.5 : 0) + (h.spec.includes('Regen') ? 1 : 0),
  early: (h) => curve(h)[0],
  late: (h) => curve(h)[1],
};
const norms = new WeakMap<Context, Record<MetricId, [number, number]>>();
function norm(c: Context) {
  let n = norms.get(c); if (n) return n;
  n = {} as Record<MetricId, [number, number]>;
  for (const m of METRICS) { const v = c.data.heroes.map(VALUE[m]); const mean = v.reduce((a, b) => a + b, 0) / v.length; n[m] = [mean, Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) || 1]; }
  norms.set(c, n); return n;
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export interface TeamReport {
  side: Side; heroes: number[]; lanes: Map<number, Lane>; offRole: number[];
  /** 0-100, where 50 is an average team of the same size */
  metrics: Record<MetricId, number>;
  physical: number; synergy: number; matchup: number;
  bestPair: Pair | null; worstPair: Pair | null; bestEdges: Edge[]; threats: Edge[];
  strengths: string[]; weaknesses: string[]; plan: { phase: string; text: string }[];
  rating: number; grade: string; parts: { label: string; points: number; note: string }[];
}

export function analyseTeam(c: Context, d: Draft, side: Side, rank: Rank): TeamReport {
  const ids = picks(d, side), foe = picks(d, other(side));
  const hs = ids.map((i) => c.hero(i)), es = foe.map((i) => c.hero(i)); const n = Math.max(hs.length, 1);
  const { lanes, offRole } = assignLanes(c, ids, d.lanes); const nm = norm(c);
  const metrics = Object.fromEntries(METRICS.map((m) => {
    const [mean, sd] = nm[m]; const z = (hs.reduce((t, h) => t + VALUE[m](h), 0) - n * mean) / (Math.sqrt(n) * sd);
    return [m, hs.length ? Math.round(clamp(50 + 18 * z, 4, 96)) : 50];
  })) as Record<MetricId, number>;

  const dmg = hs.reduce<[number, number]>((t, h) => { const w = h.bars[1]; t[0] += h.mech.dmg === 'physical' ? w : h.mech.dmg === 'mixed' ? w / 2 : 0; t[1] += w; return t; }, [0, 0]);
  const physical = dmg[1] ? dmg[0] / dmg[1] : 0.5;
  const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => pairing(c, a, b))).sort((a, b) => b.points - a.points);
  const synergy = pairs.length ? pairs.reduce((t, p) => t + p.points, 0) / pairs.length : 0;
  const edges = ids.flatMap((a) => foe.map((b) => edge(c, a, b))).sort((a, b) => b.points - a.points);
  const matchup = edges.length ? edges.reduce((t, e) => t + e.points, 0) / edges.length : 0;
  const wins = ids.flatMap((i) => { const s = c.stat(i, rank); return s ? [s[0]] : []; });
  const form = wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length - 0.5 : 0;

  const front = hs.filter(isDurable), heal = hs.filter((h) => has(h, 'teamheal')), mobile = hs.filter(isMobile), cc = hs.filter((h) => count(h, 'aoecc') >= 2), burst = hs.filter((h) => isBurst(h) && !isDurable(h));
  const N = (x: Hero[]) => list(x.slice(0, 3).map((h) => h.name));

  const strengths: string[] = [], weaknesses: string[] = [];
  if (metrics.control >= 62) strengths.push(`Plenty of crowd control${cc.length ? `, led by ${N(cc)}` : ''}.`);
  if (metrics.teamfight >= 62) strengths.push('Strong when both teams group up.');
  if (front.length >= 2) strengths.push(`${N(front)} can hold a front line.`);
  if (metrics.mobility >= 62) strengths.push(`Fast to reach fights and pick targets${mobile.length ? ` with ${N(mobile)}` : ''}.`);
  if (heal.length) strengths.push(`${N(heal)} can heal the team through long fights.`);
  if (metrics.early >= 62) strengths.push('Wins more of its short matches, so it can press an early lead.');
  if (metrics.late >= 62) strengths.push('Gets better the longer the match runs.');
  if (physical > 0.3 && physical < 0.7 && hs.length === 5) strengths.push('Mixed damage makes it hard to itemise against.');
  if (synergy >= 0.8) strengths.push('These heroes win more often together than apart.');

  if (hs.length && !front.length) weaknesses.push('No durable front line, so carries are easy to reach.');
  if (metrics.control <= 38) weaknesses.push('Low crowd control. Catching mobile enemies will be hard.');
  if (physical >= 0.8 && hs.length >= 4) weaknesses.push('Almost all physical damage. One or two armor items will blunt it.');
  if (physical <= 0.2 && hs.length >= 4) weaknesses.push('Almost all magic damage. One or two magic defense items will blunt it.');
  if (metrics.early <= 38) weaknesses.push('Slow start. It loses more of its short matches.');
  if (metrics.late <= 38) weaknesses.push('Falls off if the match goes long.');
  if (metrics.mobility <= 35) weaknesses.push('Low mobility, so bad positions are hard to escape.');
  if (synergy <= -0.8 && pairs.length) weaknesses.push('Some of these heroes win less often together.');
  for (const o of offRole) weaknesses.push(`${c.hero(o).name} is not usually played in ${LANE_NAME[lanes.get(o)!]}.`);
  const threats = edges.filter((e) => e.points < -0.8 && e.reasons.length).reverse().slice(0, 4);
  if (threats[0]) weaknesses.push(`${c.hero(threats[0].b).name} is a problem for ${c.hero(threats[0].a).name}.`);

  // ---- rating: every point is shown to the player ----
  const parts: TeamReport['parts'] = [];
  const part = (label: string, points: number, note: string) => parts.push({ label, points: Math.round(points), note });
  part('Hero strength', clamp(form * 100 * 2.5, -14, 14), `Average win rate ${((form + 0.5) * 100).toFixed(1)}% this patch.`);
  part('Matchups', clamp(matchup * 8, -16, 16), edges.length ? `Average edge of ${matchup >= 0 ? '+' : ''}${matchup.toFixed(2)} points across ${edges.length} matchups.` : 'No enemies yet.');
  part('Synergy', clamp(synergy * 5, -12, 12), pairs.length ? `Average of ${synergy >= 0 ? '+' : ''}${synergy.toFixed(2)} points per pair.` : 'No pairs yet.');
  const comp = (front.length ? 3 : -7) + (metrics.control >= 45 ? 3 : metrics.control <= 35 ? -4 : 0) + (hs.length >= 4 ? (physical > 0.8 || physical < 0.2 ? -5 : 2) : 0) - offRole.length * 6;
  part('Composition', clamp(comp, -20, 8), offRole.length ? `${list(offRole.map((o) => c.hero(o).name))} out of position.` : front.length ? 'Lanes covered, with a front line.' : 'Lanes covered, but no front line.');
  const rating = Math.round(clamp(50 + parts.reduce((t, p) => t + p.points, 0), 5, 95));
  const grade = rating >= 70 ? 'A' : rating >= 60 ? 'B' : rating >= 48 ? 'C' : rating >= 36 ? 'D' : 'E';

  // ---- game plan ----
  const at = (l: Lane) => ids.find((i) => lanes.get(i) === l);
  const name = (i?: number) => (i ? c.hero(i).name : '');
  const starter = [...hs].filter((h) => hardCc(h)).sort((a, b) => count(b, 'aoecc') + b.bars[0] / 100 - count(a, 'aoecc') - a.bars[0] / 100)[0];
  const target = [...es].filter(isSquishy).sort((a, b) => b.bars[1] - a.bars[1])[0];
  const carry = name(at('gold')) || name(ids[0]);
  const plan: TeamReport['plan'] = [];
  // Compared with this enemy, so the plan always agrees with the stage percentages.
  const stage = stageReport(c, d, rank).stages.map((x) => percent(x)[side] - 50), early = stage[0]!, late = stage[2]!;
  const jungler = name(at('jungle')) || 'your jungler', roamer = name(at('roam')) || 'your roamer';
  plan.push({ phase: 'Early', text: early > EVEN ? `You are the stronger team early. Have ${jungler} and ${roamer} fight for the first Turtle and pressure a side lane.` : early < -EVEN ? `Play for time. Clear waves, give up a contested Turtle if you must, and keep ${carry} farming safely.` : `The early game is even. Contest the Turtle only when ${jungler} and ${roamer} arrive first.` });
  plan.push({ phase: 'Mid', text: metrics.teamfight >= metrics.mobility ? `Group around objectives${starter ? ` and let ${starter.name} start with ${(starter.mech.tags.aoecc ?? Object.values(starter.mech.tags)[0])![0]}` : ''}. ${burst.length ? `Follow with ${N(burst)}.` : 'Follow up together.'}` : `Avoid even five-on-five fights. Use ${N(mobile) || 'your fastest heroes'} to catch one enemy at a time, then take the objective.` });
  plan.push({ phase: 'Late', text: late > EVEN ? `You are the stronger team late. Protect ${carry}, fight near Lord and do not chase.` : late < -EVEN ? 'Try to finish before the late game. Turn each won fight straight into Lord or a turret.' : `The late game is even. Stay together and let ${carry} hit from safety.` });
  if (target) plan.push({ phase: 'Focus', text: `Bring down ${target.name} first. They deal a lot of damage and are fragile.` });
  if (threats[0]) plan.push({ phase: 'Watch for', text: threats[0].reasons[0]!.text });
  if (es.filter(isSustain).length >= 2) plan.push({ phase: 'Items', text: `Buy healing reduction early against ${N(es.filter(isSustain))}.` });

  return { side, heroes: ids, lanes, offRole, metrics, physical, synergy, matchup, bestPair: pairs.find((p) => p.points > 0.5 && p.reasons.length) ?? null, worstPair: [...pairs].reverse().find((p) => p.points < -0.8 && p.reasons.length) ?? null, bestEdges: edges.filter((e) => e.points > 0.8 && e.reasons.length).slice(0, 4), threats, strengths, weaknesses, plan, rating, grade, parts };
}

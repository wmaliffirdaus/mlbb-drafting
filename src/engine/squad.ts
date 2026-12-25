import type { Lane, Rank } from '../types';
import { Context, LANE_NAME, LANES, hardCc, isDurable, list } from './context';
import { chosen, other, picks, stepsOf, taken, type Draft } from './draft';
import { pairing } from './matchup';
import { duel, duo, shape, strength, winChance } from './winrate';

/** The best line-ups our five players can make from the heroes they often play. */
export interface Member { row: number; lane: Lane; hero: number; /** Already picked. */ locked: boolean; /** One of this player's own heroes. */ own: boolean }
export interface Squad { win: number; members: Member[]; strong: string[]; weak: string[] }

/** Line-ups that get a full win estimate. The rest are ruled out by adding up the parts, which is much quicker. */
const CLOSE = 16;
/** Points lost when a player's hero is not usually played in their lane. */
const OFF_LANE = 4;

/** The lane of every player. Unknown ones get the lanes that are left. */
export function lanesOf(d: Draft): Lane[] {
  const known = (d.team ?? []).map((t) => t.lane), used = new Set(known), left = LANES.filter((l) => !used.has(l)); return Array.from({ length: 5 }, (_, i) => known[i] ?? left.shift() ?? LANES[i]!);
}

export function bestSquads(c: Context, d: Draft, rank: Rank, n = 3): Squad[] {
  const me = d.mySide, team = d.team; if (!team || team.filter((t) => t.heroes.length).length < 2) return [];
  const gone = taken(d), foe = picks(d, other(me)), lanes = lanesOf(d), row = chosen(d, me, 'pick');
  const alone = (h: number) => strength(c, h, rank) + foe.reduce((a, e) => a + duel(c, h, e), 0);
  const options = row.map(({ hero }, i): Member[] => {
    const lane = lanes[i]!; if (hero) return [{ row: i, lane, hero, locked: true, own: !!team[i]?.heroes.includes(hero) }];
    const own = (team[i]?.heroes ?? []).filter((h) => !gone.has(h)); if (own.length) return own.map((h) => ({ row: i, lane, hero: h, locked: false, own: true }));
    // Nothing left of their own, so offer strong heroes for the lane.
    return c.data.heroes.filter((h) => !gone.has(h.id) && h.lanes[0] === lane).map((h) => ({ h: h.id, v: alone(h.id) })).sort((a, b) => b.v - a.v).slice(0, 4).map(({ h }) => ({ row: i, lane, hero: h, locked: false, own: false }));
  });
  const all: { m: Member[]; v: number }[] = [];
  const walk = (i: number, m: Member[], v: number) => {
    if (i === options.length) { const ids = m.map((x) => x.hero); all.push({ m, v: v + shape(c, ids, Object.fromEntries(m.map((x) => [x.hero, x.lane]))) }); return; }
    for (const o of options[i]!) if (!m.some((x) => x.hero === o.hero)) walk(i + 1, [...m, o], v + alone(o.hero) - (c.hero(o.hero).lanes.includes(o.lane) ? 0 : OFF_LANE) + m.reduce((a, x) => a + duo(c, o.hero, x.hero), 0));
  };
  walk(0, [], 0);
  const steps = stepsOf(d), full = (m: Member[]): Draft => {
    const at = new Map(steps.flatMap((s, i) => (s.kind === 'pick' && s.side === me ? [[i, m[s.n - 1]!.hero] as const] : []))), len = Math.max(d.slots.length, ...at.keys(), 0);
    return { ...d, slots: Array.from({ length: Math.min(steps.length, len + 1) }, (_, i) => at.get(i) ?? d.slots[i] ?? 0), lanes: Object.fromEntries(m.map((x) => [x.hero, x.lane])) };
  };
  const off = (m: Member[]) => m.filter((x) => !c.hero(x.hero).lanes.includes(x.lane)).length;
  const rated = all.sort((a, b) => b.v - a.v).slice(0, CLOSE).map(({ m }) => ({ m, win: winChance(c, full(m), rank)[me] })).sort((a, b) => off(a.m) - off(b.m) || b.win - a.win);
  // Show real alternatives, not the same team with one other hero, unless there is nothing else.
  const out: typeof rated = [], differs = (a: Member[], b: Member[]) => a.filter((x, i) => x.hero !== b[i]!.hero).length;
  for (const need of [2, 1]) for (const r of rated) if (out.length < n && !out.includes(r) && out.every((o) => differs(o.m, r.m) >= need)) out.push(r);
  return out.sort((a, b) => off(a.m) - off(b.m) || b.win - a.win).map(({ m, win }) => ({ win, members: [...m].sort((a, b) => LANES.indexOf(a.lane) - LANES.indexOf(b.lane)), ...explain(c, m) }));
}

function explain(c: Context, m: Member[]): Pick<Squad, 'strong' | 'weak'> {
  const hs = m.map((x) => c.hero(x.hero)), strong: string[] = [], weak: string[] = [], name = (h: { name: string }) => h.name;
  const pairs = m.flatMap((a, i) => m.slice(i + 1).map((b) => pairing(c, a.hero, b.hero))).filter((p) => p.measured !== null).sort((a, b) => b.measured! - a.measured!);
  for (const p of pairs.filter((x) => x.measured! >= 0.8).slice(0, 2)) strong.push(`${c.hero(p.a).name} and ${c.hero(p.b).name} win more together (+${p.measured!.toFixed(1)} points).`);
  const front = hs.filter(isDurable), cc = hs.filter((h) => hardCc(h) >= 2), dmg = new Set(hs.map((h) => h.mech.dmg));
  if (front.length) strong.push(`${list(front.slice(0, 2).map(name))} can take the front line.`); else weak.push('No durable front line.');
  if (cc.length >= 2) strong.push(`Good crowd control from ${list(cc.slice(0, 3).map(name))}.`); else if (hs.reduce((a, h) => a + hardCc(h), 0) < 5) weak.push('Little crowd control.');
  if (dmg.size === 1 && !dmg.has('mixed')) weak.push(`Only ${[...dmg][0]} damage, which is easy to build against.`);
  const last = pairs[pairs.length - 1]; if (last && last.measured! <= -1.5) weak.push(`${c.hero(last.a).name} and ${c.hero(last.b).name} win less together (${last.measured!.toFixed(1)} points).`);
  for (const x of m) if (!c.hero(x.hero).lanes.includes(x.lane)) weak.push(`${c.hero(x.hero).name} is not usually played in ${LANE_NAME[x.lane]}.`);
  return { strong, weak };
}

import type { Rank } from '../types';
import { Context } from './context';

export type Tier = 'S' | 'A' | 'B' | 'C' | 'D';
export interface MetaRow { id: number; win: number; pick: number; ban: number; score: number; tier: Tier }

const cache = new WeakMap<Context, Map<Rank, Map<number, MetaRow>>>();
const zs = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; return v.map((x) => (x - m) / s); };

/** Tiers are this app's estimate. They come only from the verified win, pick and ban rates. */
export function metaTable(c: Context, rank: Rank): Map<number, MetaRow> {
  let byRank = cache.get(c); if (!byRank) cache.set(c, (byRank = new Map()));
  const hit = byRank.get(rank); if (hit) return hit;
  const rows = c.data.heroes.flatMap((h) => { const s = c.stat(h.id, rank); return s ? [{ id: h.id, win: s[0], pick: s[1], ban: s[2] }] : []; });
  // A rarely picked hero's win rate is noisier and comes from specialists, so it counts for less.
  const win = zs(rows.map((r) => (r.win - 0.5) * (r.pick / (r.pick + 0.0015))));
  const ban = zs(rows.map((r) => Math.sqrt(r.ban))), pick = zs(rows.map((r) => Math.sqrt(r.pick)));
  const scored = rows.map((r, i) => ({ ...r, score: win[i]! * 0.5 + ban[i]! * 0.35 + pick[i]! * 0.15 })).sort((a, b) => b.score - a.score);
  const cut: [number, Tier][] = [[0.08, 'S'], [0.27, 'A'], [0.58, 'B'], [0.85, 'C'], [1.01, 'D']];
  const table = new Map(scored.map((r, i) => [r.id, { ...r, tier: cut.find(([q]) => i / scored.length < q)![1] }]));
  byRank.set(rank, table); return table;
}

/** What it costs to leave a hero open: how much it wins and how often players remove it. */
export const banValue = (r: MetaRow) => (r.win - 0.5) * 60 + Math.sqrt(r.ban) * 5;
export const priorityBans = (c: Context, rank: Rank, n = 10) => [...metaTable(c, rank).values()].sort((a, b) => banValue(b) - banValue(a)).slice(0, n);
export const priorityPicks = (c: Context, rank: Rank, n = 10) => [...metaTable(c, rank).values()].filter((r) => r.ban < 0.4 && r.win > 0.5).sort((a, b) => b.score - a.score).slice(0, n);

/** Winning clearly more than half, while few people pick or ban them. */
export function underrated(c: Context, rank: Rank, n = 10) {
  const rows = [...metaTable(c, rank).values()];
  const mid = (k: 'pick' | 'ban') => rows.map((r) => r[k]).sort((a, b) => a - b)[Math.floor(rows.length / 2)]!;
  const pick = mid('pick'), ban = Math.max(mid('ban'), 0.03);
  return rows.filter((r) => r.win >= 0.515 && r.pick <= pick && r.pick >= 0.0008 && r.ban <= ban).sort((a, b) => b.win - a.win).slice(0, n);
}

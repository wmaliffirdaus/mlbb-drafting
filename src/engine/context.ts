import type { Bundle, Hero, Lane, Rank } from '../types';

export const LANES: Lane[] = ['exp', 'jungle', 'mid', 'gold', 'roam'];
export const LANE_NAME: Record<Lane, string> = { exp: 'EXP', jungle: 'Jungle', mid: 'Mid', gold: 'Gold', roam: 'Roam' };

/** Everything the engine needs, indexed once. */
export class Context {
  readonly byId = new Map<number, Hero>();
  private readonly index = new Map<number, number>();
  constructor(readonly data: Bundle) {
    for (const h of data.heroes) this.byId.set(h.id, h);
    data.matrix.ids.forEach((id, i) => this.index.set(id, i));
  }
  hero(id: number): Hero {
    const h = this.byId.get(id);
    if (!h) throw new Error(`Unknown hero ${id}`);
    return h;
  }
  /** [win rate, share of picks, ban rate], or null when the source has no row. */
  stat(id: number, rank: Rank) { return this.data.stats[rank]?.[id] ?? null; }

  /** Table value in percentage points, scaled down when the pair is rarely seen. */
  private shrunk(kind: 'vs' | 'mate', a: number, b: number): number | null {
    const i = this.index.get(a), j = this.index.get(b);
    if (i === undefined || j === undefined) return null;
    const raw = this.data.matrix[kind][i]?.[j];
    if (raw === null || raw === undefined) return null;
    const pa = this.stat(a, 'all')?.[1] ?? 0, pb = this.stat(b, 'all')?.[1] ?? 0;
    const w = pa && pb ? 1 / (1 + this.data.meta.checks.noise[kind] / (pa * pb)) : 0;
    return (raw / 100) * w;
  }
  /** Points of win rate a gains against b, beyond what their overall win rates predict. */
  versus(a: number, b: number) { return this.shrunk('vs', a, b); }
  /** Points of win rate a and b gain together. */
  together(a: number, b: number) { return this.shrunk('mate', a, b); }
}

export const has = (h: Hero, tag: string) => (h.mech.tags[tag]?.length ?? 0) > 0;
export const count = (h: Hero, tag: string) => h.mech.tags[tag]?.length ?? 0;
export const skillFor = (h: Hero, tag: string) => h.mech.tags[tag]?.[0] ?? '';
export const HARD_CC = ['suppress', 'stun', 'airborne', 'immobilize', 'displace', 'disable'];
/** Number of different skills that take control away from an enemy. */
export const hardCc = (h: Hero) => new Set(HARD_CC.flatMap((t) => h.mech.tags[t] ?? [])).size;
/** Can stand in front. Tough healers and mages do not count, because they are not there to soak damage. */
export const isDurable = (h: Hero) => (h.bars[0] >= 70 && ['Tank', 'Fighter'].some((r) => h.roles.includes(r))) || (h.roles.includes('Tank') && h.bars[0] >= 60);
export const isSquishy = (h: Hero) => h.bars[0] <= 40;
export const isMobile = (h: Hero) => count(h, 'dash') >= 2;
export const isBurst = (h: Hero) => h.spec.includes('Burst') || h.spec.includes('Finisher');
export const isSustain = (h: Hero) => h.spec.includes('Regen') || has(h, 'teamheal') || count(h, 'heal') >= 2;
export const isBasicAttacker = (h: Hero) => h.roles.includes('Marksman') || Object.values(h.builds).some((l) => l!.builds.some((b) => b.items.filter((i) => [3005, 3002, 3003, 2009, 2008, 2006, 3015].includes(i)).length >= 2));

export function list(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

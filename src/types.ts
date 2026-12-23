export type Lane = 'exp' | 'jungle' | 'mid' | 'gold' | 'roam';
export type Side = 'blue' | 'red';
export type Rank = 'all' | 'epic' | 'legend' | 'mythic' | 'honor' | 'glory';
export type Change = 'buff' | 'nerf' | 'adjust' | 'new';

export interface Build { items: number[]; emblem: number; talents: number[]; spell: number; pick: number; win: number }
export interface Relation { ids: number[]; desc: string }
export interface Hero {
  id: number; name: string; title: string; roles: string[]; lanes: Lane[]; spec: string[];
  /** Moonton's 0-100 bars: durability, offense, control, difficulty */
  bars: [number, number, number, number];
  img: string;
  /** The picture the game shows in a pick slot, used to recognise picks. */
  art: string;
  skills: { name: string; desc: string; cd: string }[];
  /** Read from the skill text. Each tag lists the skills it came from. */
  mech: { dmg: 'physical' | 'magic' | 'mixed'; tags: Record<string, string[]> };
  builds: Partial<Record<Lane, { builds: Build[]; timeline: [number, number][] }>>;
  patch: { change: Change; note: string } | null;
  good: Relation; bad: Relation; pair: Relation;
}
export interface Item { name: string; type: string; attrs: string; effect: string; img: string }
export interface Bundle {
  meta: {
    schema: number; updatedAt: string; windowDays: number;
    patch: { version: string; date: number; title: string; changes: { id: number; change: Change }[] };
    source: { name: string; url: string; upstream: string };
    checks: { signAgreement: number; noise: { vs: number; mate: number } };
  };
  heroes: Hero[];
  /** rank -> hero id -> [win rate, share of picks, ban rate] */
  stats: Record<Rank, Record<string, [number, number, number]>>;
  matrix: { ids: number[]; vs: (number | null)[][]; mate: (number | null)[][] };
  items: Record<string, Item>;
  talents: Record<string, { name: string; tier: number; desc: string; img: string }>;
  emblems: Record<string, { name: string; attrs: string; img: string }>;
  spells: Record<string, { name: string; note: string; desc: string; img: string }>;
}

/** Where a statement comes from. Shown next to it in the app. */
export type Basis = 'measured' | 'official' | 'mechanics' | 'estimate';
export interface Reason { text: string; basis: Basis; weight: number }

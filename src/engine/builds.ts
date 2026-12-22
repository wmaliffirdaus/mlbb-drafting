import type { Build, Hero, Lane } from '../types';
import { Context, hardCc, has, isBasicAttacker, isBurst, isDurable, isSquishy, isSustain, list } from './context';

export type Style = 'marksman' | 'assassin' | 'bruiser' | 'mage' | 'tank';
/** Items named by the rules below. Tests check that each still exists and still does what the rule says. */
export const I = {
  warrior: 2301, tough: 2302, magicBoots: 2303, arcane: 2304, swift: 2305, rapid: 2306,
  malefic: 3001, despair: 3008, halberd: 3013, maleficGun: 3015, hunter: 3009, dhs: 2006, wind: 2011, rose: 3012, queens: 2208,
  glaive: 3101, crystal: 3102, glowing: 3105, bloodWings: 3108, genius: 3111, crown: 2107,
  dominance: 3206, athena: 3205, radiant: 3210, cuirass: 3203, immortality: 3207, chastise: 3212, blade: 2207,
} as const;
const BASIC = [3005, 3002, 3003, 2009, 2008, 2006, 3015, 2011];

export function styleOf(c: Context, h: Hero, items: number[]): Style {
  const type = (t: string) => items.filter((i) => c.data.items[i]?.type === t).length;
  if (type('Defense') >= 2) return h.roles.some((r) => r === 'Tank' || r === 'Support') ? 'tank' : 'bruiser';
  if (type('Magic') > type('Attack')) return 'mage';
  if (items.filter((i) => BASIC.includes(i)).length >= 2) return 'marksman';
  if (h.roles[0] === 'Mage' && h.mech.dmg === 'magic') return 'mage';
  if (h.roles[0] === 'Tank') return 'tank';
  return h.roles[0] === 'Fighter' ? 'bruiser' : h.roles[0] === 'Marksman' ? 'marksman' : 'assassin';
}
const FILL: Record<Style, number[]> = {
  marksman: [I.maleficGun, I.wind, I.despair, I.halberd, I.rose, I.immortality],
  assassin: [I.malefic, I.despair, I.immortality, I.hunter],
  bruiser: [I.queens, I.dominance, I.athena, I.immortality, I.cuirass],
  mage: [I.glaive, I.crystal, I.bloodWings, I.crown, I.genius],
  tank: [I.dominance, I.athena, I.cuirass, I.immortality, I.radiant],
};
/** Both carry the Armor Buster passive, so one is enough. */
const PEN: number[] = [I.malefic, I.maleficGun];
const BOOTS: Record<Style, number> = { marksman: I.swift, assassin: I.warrior, bruiser: I.tough, mage: I.arcane, tank: I.tough };

export interface FullBuild { key: string; title: string; lane: Lane; style: Style; boots: number; core: number[]; fill: number[]; source: Build }

/** Builds the source recorded from real matches. Unfinished sets from very short games are dropped. */
function recorded(h: Hero, lane: Lane): Build[] {
  const all = h.builds[lane]?.builds ?? [];
  const complete = all.filter((b) => b.win >= 0.35);
  return [...(complete.length ? complete : all)].sort((a, b) => b.pick - a.pick);
}
const sameSet = (a: number[], b: number[]) => [...a].sort().join() === [...b].sort().join();

export function buildsFor(c: Context, id: number, lane?: Lane): FullBuild[] {
  const h = c.hero(id); const l = lane && h.builds[lane]?.builds.length ? lane : h.lanes[0]!;
  const own = recorded(h, l), main = own[0]!;
  // A different item set first, then the hero's other lane, then the same items with another emblem or spell.
  const elsewhere = h.lanes.filter((x) => x !== l).flatMap((x) => recorded(h, x).map((b) => ({ b, x })));
  const alt = own.map((b) => ({ b, x: l })).find(({ b }) => !sameSet(b.items, main.items)) ?? elsewhere.find(({ b }) => !sameSet(b.items, main.items)) ?? (own[1] && { b: own[1], x: l });
  const complete = (b: Build, title: string, at: Lane): FullBuild => {
    const style = styleOf(c, h, b.items);
    const fill = FILL[style].filter((i) => !b.items.includes(i) && !(PEN.includes(i) && b.items.some((x) => PEN.includes(x)))).slice(0, Math.max(0, 5 - b.items.length));
    return { key: `${at}-${b.items.join('.')}-${b.talents.join('.')}-${b.spell}`, title, lane: at, style, boots: BOOTS[style], core: b.items, fill, source: b };
  };
  return [complete(main, 'Main build', l), ...(alt ? [complete(alt.b, 'Alternative build', alt.x)] : [])];
}

export interface Setup { label: string; emblem: number; talents: number[]; spell: number; pick: number; win: number }
/** Emblem, talents and spell combinations players actually use, most popular first. */
export function setupsFor(c: Context, id: number, lane?: Lane): Setup[] {
  const h = c.hero(id); const l = lane && h.builds[lane]?.builds.length ? lane : h.lanes[0]!;
  const seen = new Set<string>(); const out: Setup[] = [];
  for (const b of [...recorded(h, l), ...h.lanes.filter((x) => x !== l).flatMap((x) => recorded(h, x))]) {
    const k = `${b.emblem}|${b.talents.join()}|${b.spell}`; if (seen.has(k)) continue; seen.add(k);
    out.push({ label: '', emblem: b.emblem, talents: b.talents, spell: b.spell, pick: b.pick, win: b.win });
  }
  const safest = [...out].sort((a, b) => b.win - a.win)[0];
  out.forEach((s, i) => { s.label = i === 0 ? 'Recommended' : s === safest ? 'Highest win rate' : `Alternative`; });
  return out.slice(0, 3);
}

export interface Counter { item: number; when: string; why: string; triggers: string[]; boots?: boolean }
type Group = 'attack' | 'mage' | 'front';
const group = (s: Style): Group => (s === 'mage' ? 'mage' : s === 'tank' || s === 'bruiser' ? 'front' : 'attack');

interface CounterRule { when: string; test: (enemy: Hero[]) => Hero[]; min: number; pick: Partial<Record<Style | Group, number>>; why: string; boots?: boolean }
const COUNTERS: CounterRule[] = [
  { when: 'They heal or shield a lot', min: 2, test: (e) => e.filter((h) => isSustain(h) || has(h, 'teamshield')), pick: { attack: I.halberd, mage: I.glowing, bruiser: I.halberd, tank: I.dominance }, why: 'Lifebane cuts their healing and shields to 60%.' },
  { when: 'Three or more magic damage heroes', min: 3, test: (e) => e.filter((h) => h.mech.dmg !== 'physical'), pick: { front: I.athena, mage: I.athena, attack: I.athena }, why: 'Its Shield passive reduces magic damage taken by 25%.' },
  { when: 'Three or more physical damage heroes', min: 3, test: (e) => e.filter((h) => h.mech.dmg === 'physical'), pick: { front: I.cuirass, attack: I.wind, mage: I.crown }, why: '' },
  { when: 'They rely on basic attacks', min: 2, test: (e) => e.filter(isBasicAttacker), pick: { front: I.chastise }, why: 'It lowers the attack speed of anyone who hits you to 75%.' },
  { when: 'They have two or more durable heroes', min: 2, test: (e) => e.filter(isDurable), pick: { marksman: I.maleficGun, assassin: I.malefic, bruiser: I.malefic, mage: I.glaive }, why: 'Penetration keeps your damage useful against their defense.' },
  { when: 'They can burst you down', min: 2, test: (e) => e.filter((h) => isBurst(h) && h.bars[1] >= 60 && !isDurable(h)), pick: { mage: I.crown, attack: I.immortality, front: I.immortality }, why: '' },
  { when: 'They chain crowd control', min: 3, test: (e) => e.filter((h) => hardCc(h) >= 2), pick: { attack: I.tough, mage: I.tough, front: I.tough }, why: 'Fortitude shortens control and slows by 25%.', boots: true },
];
const WHY: Record<number, string> = {
  [I.cuirass]: 'Being hit by skills lowers the attacker\'s physical damage, up to three stacks.',
  [I.wind]: 'Its active makes you immune to physical damage for a moment.',
  [I.crown]: 'Its active freezes you in place, immune to all damage.',
  [I.immortality]: 'It brings you back after a lethal burst.',
};

/** Item changes for a given enemy team. With no enemies, returns every situation as a guide. */
export function counterItems(c: Context, b: FullBuild, enemyIds: number[]): Counter[] {
  const enemy = enemyIds.map((id) => c.hero(id)); const out: Counter[] = [];
  for (const r of COUNTERS) {
    const item = r.pick[b.style] ?? r.pick[group(b.style)];
    if (!item || !c.data.items[item] || out.some((o) => o.item === item)) continue;
    const hit = r.test(enemy);
    // Mid-draft, the same share of a smaller enemy line-up is enough.
    if (enemy.length && hit.length < Math.max(Math.ceil((r.min * enemy.length) / 5), Math.min(enemy.length, 2))) continue;
    out.push({ item, when: r.when, why: r.why || WHY[item] || '', triggers: hit.map((h) => h.name), boots: r.boots });
  }
  return out;
}

/** The main build rearranged for the enemy team: counter items take the flexible slots. */
export function adapted(c: Context, b: FullBuild, enemyIds: number[]) {
  const counters = enemyIds.length ? counterItems(c, b, enemyIds) : [];
  const boots = counters.find((x) => x.boots)?.item ?? b.boots;
  const wanted = counters.filter((x) => !x.boots && !b.core.includes(x.item)).map((x) => x.item);
  const fill = [...wanted, ...b.fill.filter((i) => !wanted.includes(i))].slice(0, b.fill.length);
  return { boots, core: b.core, fill, changed: new Set([...wanted.slice(0, b.fill.length), ...(boots !== b.boots ? [boots] : [])]), counters };
}

export function buffNote(lane: Lane): string {
  if (lane === 'jungle') return 'Enchant the boots with a jungling blessing.';
  if (lane === 'roam') return 'Enchant the boots with a roaming blessing: Conceal to start fights, Encourage to support carries, Favor to heal, Dire Hit for damage.';
  return '';
}
export { isSquishy, list };

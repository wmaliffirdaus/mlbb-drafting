import { alike, matchAt, matchPick, normal, sample, sure, surePick, type Pixels, type PickRef, type Ref } from './match';

/**
 * Where MLBB draws each slot, measured on real draft screens (Legend, 2576 x 1158).
 * One unit is 1/899 of the screen height. x counts from the player's own edge: left for our team, right for the enemy.
 */
export const LAYOUT = {
  bans: { x: 165, gap: 91, y: 38, size: 64, count: 5 },
  // The part of the picture that no flag, badge, spell or name covers.
  picks: { mine: 158, enemy: 144, top: 117, gap: 143.35, width: 108, height: 81, count: 5 },
};
const UNITS = 899, CELL = 3;

export interface TeamReading { bans: (number | null)[]; picks: (number | null)[] }
/** The player's own team is always on the left. */
export interface Reading { mine: TeamReading; enemy: TeamReading }
export interface Refs { heads: Ref[]; art: PickRef[] }

/** Remembers each pick slot, because most of them look the same from one picture to the next. */
export type Memo = Map<string, { look: Float32Array; hero: number | null }>;

/**
 * Reads the bans first. Picks take longer, so they are only read during a draft, and stop once `budget` milliseconds are
 * used. What is left over is read from the next picture, and finished slots come from memory.
 */
export function readScreen(p: Pixels, refs: Refs, memo?: Memo, budget = Infinity): Reading {
  const u = p.height / UNITS, { bans, picks } = LAYOUT, end = performance.now() + budget;
  const ban = (mine: boolean) => Array.from({ length: bans.count }, (_, i) => { const x = (bans.x + i * bans.gap) * u, m = matchAt(p, refs.heads, mine ? x : p.width - x, bans.y * u, bans.size * u); return sure(m) ? m.id : null; });
  const out: Reading = { mine: { bans: ban(true), picks: [] }, enemy: { bans: ban(false), picks: [] } };
  if (count(out) < 2) return out;
  // Turn by turn between the teams, so neither side waits for the other.
  for (let i = 0; i < picks.count; i++) for (const mine of [true, false]) {
    const x = (mine ? picks.mine : picks.enemy) * u, left = mine ? x : p.width - x - picks.width * u, into = out[mine ? 'mine' : 'enemy'].picks; into[i] = null;
    const g = sample(p, left, (picks.top + i * picks.gap) * u, picks.width * u, picks.height * u, picks.width / CELL, picks.height / CELL); if (!g) continue;
    const key = `${mine}${i}`, look = normal(g.grey), old = memo?.get(key);
    if (old && alike(old.look, look)) { into[i] = old.hero; continue; }
    if (performance.now() > end) continue;
    const m = matchPick(g, refs.art), hero = surePick(m) ? m.id : null; memo?.set(key, { look, hero }); into[i] = hero;
  }
  return out;
}
export const count = (r: Reading | null) => (r ? [...r.mine.bans, ...r.mine.picks, ...r.enemy.bans, ...r.enemy.picks].filter((x) => x !== null).length : 0);

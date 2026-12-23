import { NAME_SLACK, alike, dot, matchAt, matchName, matchPick, normal, sample, sure, sureName, surePick, type Grid, type NameRef, type Pixels, type PickRef, type Ref } from './match';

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

export interface TeamReading {
  bans: (number | null)[]; picks: (number | null)[];
  /** Pick slots that surely hold no hero yet. Only the enemy's are known: our own team mates can show a hero they would like. */
  empty?: boolean[];
  /** Pick slots whose turn it is now. */
  active?: boolean[];
  /** Slots that showed a known hero before and now clearly show someone we cannot name. */
  changed?: boolean[];
}
/** The player's own team is always on the left. */
export interface Reading { mine: TeamReading; enemy: TeamReading }
export interface Refs { heads: Ref[]; art: PickRef[]; names: NameRef[] }

/** Remembers each pick slot, because most of them look the same from one picture to the next. */
export type Memo = Map<string, { look: Float32Array; hero: number | null; at: number; /** The last hero we were sure of here, and how that looked. */ known?: { hero: number; look: Float32Array } }>;

type Rgb = [number, number, number];
const mean = (g: Grid): Rgb => { const s: Rgb = [0, 0, 0]; for (let i = 0; i < g.rgb.length; i++) s[i % 3]! += g.rgb[i]!; return s.map((v) => v / (g.w * g.h)) as Rgb; };
/** An open slot is plain team red with a faint figure. Hero pictures never are. */
function isRed(g: Grid) {
  let red = 0, sum = 0, sq = 0; const n = g.w * g.h;
  for (let i = 0; i < n; i++) { const r = g.rgb[i * 3]!, gr = g.rgb[i * 3 + 1]!, b = g.rgb[i * 3 + 2]!, v = (r + gr + b) / 3; if (r > 1.35 * gr && r > 1.2 * b && Math.abs(gr - b) < 0.35 * r) red++; sum += v; sq += v * v; }
  return red > 0.95 * n && Math.sqrt(sq / n - (sum / n) ** 2) < 25;
}

/**
 * Reads the bans first. Picks take longer, so they are only read during a draft, and stop once `budget` milliseconds are
 * used. Every picture reads at least one, longest waiting first, so all of them get a turn however slow the phone is.
 */
export function readScreen(p: Pixels, refs: Refs, memo?: Memo, budget = Infinity): Reading {
  const u = p.height / UNITS, { bans, picks } = LAYOUT, end = performance.now() + budget;
  const ban = (mine: boolean) => Array.from({ length: bans.count }, (_, i) => { const x = (bans.x + i * bans.gap) * u, m = matchAt(p, refs.heads, mine ? x : p.width - x, bans.y * u, bans.size * u); return sure(m) ? m.id : null; });
  const team = (mine: boolean): TeamReading => ({ bans: ban(mine), picks: [], ...(mine ? {} : { empty: [] }), active: [], changed: [] });
  const out: Reading = { mine: team(true), enemy: team(false) };
  if (count(out) < 2) return out;
  const todo: { key: string; to: TeamReading; i: number; g: Grid; look: Float32Array; at: number; open: boolean }[] = [];
  const settle = (t: { key: string; to: TeamReading; i: number; look: Float32Array; open: boolean }, hero: number | null) => {
    const known = memo?.get(t.key)?.known, same = known ? dot(known.look, t.look) : 0;
    // Still the same picture, only a little less clear than before.
    if (hero === null && known && same > 0.9) hero = known.hero;
    t.to.picks[t.i] = hero; t.to.changed![t.i] = hero === null && !!known && same < 0.6 && t.open;
    return hero === null ? known : { hero, look: t.look };
  };
  for (let i = 0; i < picks.count; i++) for (const mine of [true, false]) {
    const y = (picks.top + i * picks.gap) * u, h = picks.height * u, box = (from: number, width: number, cols: number, rows: number) => sample(p, (mine ? from * u : p.width - (from + width) * u), y, width * u, h, cols, rows);
    const to = out[mine ? 'mine' : 'enemy']; to.picks[i] = null; to.active![i] = to.changed![i] = false; if (!mine) to.empty![i] = false;
    const g = box(mine ? picks.mine : picks.enemy, picks.width, picks.width / CELL, picks.height / CELL), edge = box(20, 60, 4, 4), inner = box(330, 40, 4, 4); if (!g || !edge || !inner) continue;
    const [r, gr, b] = mean(edge), [r2, gr2, b2] = mean(inner);
    // Our own turn has not been seen in a picture yet. It is taken to be the same signal in blue.
    to.active![i] = mine ? b > 180 && r < 120 : r > 180 && gr < 120 && b < 120;
    if (!mine && isRed(g)) { to.empty![i] = true; continue; }
    // Another window over the slot hides the team colour on at least one side of it.
    const open = mine ? b > 1.5 * r && b2 > 1.5 * r2 : r > 1.5 * gr && r2 > 1.3 * gr2;
    const key = `${mine}${i}`, look = normal(g.grey), old = memo?.get(key), t = { key, to, i, g, look, at: old?.at ?? 0, open };
    if (old && alike(old.look, look)) settle(t, old.hero); else todo.push(t);
  }
  todo.sort((a, b) => a.at - b.at);
  for (const [k, t] of todo.entries()) {
    if (k > 0 && performance.now() > end) break;
    const m = matchPick(t.g, refs.art), known = settle(t, surePick(m) ? m.id : null); memo?.set(t.key, { look: t.look, hero: t.to.picks[t.i]!, at: performance.now(), known });
  }
  return out;
}

/**
 * The loading screen after the draft prints every hero's name, even under a skin. Measured on a 1600 x 719 picture:
 * one unit is 1/719 of the screen height, and x counts from the middle of the screen.
 */
export const LOADING = { units: 719, gap: 195.5, top: { x: -678, y: 234 }, bottom: { x: -276.3, y: 609 }, width: 150, height: 22 };
export interface Names { top: (number | null)[]; bottom: (number | null)[] }
/** Null on any other screen. */
export function readNames(p: Pixels, refs: Refs): Names | null {
  const u = p.height / LOADING.units, { gap, width, height } = LOADING, out: Names = { top: [], bottom: [] };
  for (const row of ['top', 'bottom'] as const) for (let i = 0; i < 5; i++) {
    const w = width + NAME_SLACK * 2, h = height + NAME_SLACK * 2, g = sample(p, p.width / 2 + (LOADING[row].x + i * gap - NAME_SLACK) * u, (LOADING[row].y - NAME_SLACK) * u, w * u, h * u, w, h), m = g && matchName(g, refs.names);
    out[row][i] = sureName(m) ? m.id : null;
    if (row === 'top' && i === 2 && out.top.every((x) => x === null)) return null;
  }
  const all = [...out.top, ...out.bottom].filter((x) => x !== null);
  return all.length >= 4 && new Set(all).size === all.length ? out : null;
}
export const count = (r: Reading | null) => (r ? [...r.mine.bans, ...r.mine.picks, ...r.enemy.bans, ...r.enemy.picks].filter((x) => x !== null).length : 0);

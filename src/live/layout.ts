import type { Mates } from './team';
import { NAME_SLACK, alike, dot, matchAt, matchName, matchPick, contrast, normal, sample, sure, sureName, surePick, type Grid, type NameRef, type Pixels, type PickRef, type Ref } from './match';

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
  /** Pick slots that surely hold no final hero yet. On our own team they can show a hero that someone asked for. */
  empty?: boolean[];
  /** Slots whose turn it is now. */
  active?: boolean[];
  /** How many players have locked in. Missing when a slot is hidden. */
  locked?: number;
  /** Slots behind another window, such as our own. */
  hidden?: boolean[];
  /** Slots that showed a known hero before and now clearly show someone we cannot name. */
  changed?: boolean[];
}
/** The player's own team is always on the left. */
export interface Reading { mine: TeamReading; enemy: TeamReading; /** Lanes and often played heroes of our own players. */ mates?: Mates }
export interface Refs { heads: Ref[]; art: PickRef[]; names: NameRef[] }

/** Remembers each pick slot, because most of them look the same from one picture to the next. */
export type Memo = Map<string, { look: Float32Array; hero: number | null; at: number; contrast: number; light: number; /** The last hero we were sure of here, and how that looked. */ known?: { hero: number; look: Float32Array } }>;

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
  const team = (mine: boolean): TeamReading => ({ bans: ban(mine), picks: [], empty: [], active: [], changed: [], hidden: [] });
  const out: Reading = { mine: team(true), enemy: team(false) };
  if (count(out) < 2) return out;
  interface Slot { key: string; mine: boolean; i: number; g: Grid; look: Float32Array; at: number; open: boolean; contrast: number }
  const todo: Slot[] = [];
  const settle = (t: Slot, hero: number | null, light: number) => {
    const to = out[t.mine ? 'mine' : 'enemy'], known = memo?.get(t.key)?.known, same = known ? dot(known.look, t.look) : 0;
    // Still the same picture, only a little less clear than before.
    if (hero === null && known && same > 0.9) hero = known.hero;
    to.changed![t.i] = hero === null && !!known && same < 0.6 && t.open;
    // A hero that a team mate only asked for is drawn at about half strength. A locked one is at 0.7 or more.
    to.picks[t.i] = t.mine && (to.empty![t.i] || light < 0.61) ? null : hero;
    return hero === null ? known : { hero, look: t.look };
  };
  let locked = 0, panels = 0;
  for (let i = 0; i < picks.count; i++) for (const mine of [true, false]) {
    const y = (picks.top + i * picks.gap) * u, h = picks.height * u, box = (from: number, width: number, cols: number, rows: number) => sample(p, (mine ? from * u : p.width - (from + width) * u), y, width * u, h, cols, rows);
    const to = out[mine ? 'mine' : 'enemy']; to.picks[i] = null; to.empty![i] = to.active![i] = to.changed![i] = to.hidden![i] = false;
    const g = box(mine ? picks.mine : picks.enemy, picks.width, picks.width / CELL, picks.height / CELL), edge = box(20, 60, 4, 4), inner = box(330, 40, 4, 4); if (!g || !edge || !inner) continue;
    const [r, gr, b] = mean(edge), [r2, gr2, b2] = mean(inner);
    if (mine && b > 40 && b > 1.5 * r && b > 1.2 * gr) {
      // The panel beside a locked hero is a plain, slightly lighter blue. Measured: 20 44 83 when locked, 8 37 66 before.
      panels++; if (r > 0.18 * b && b < 130) locked++; else to.empty![i] = true;
      // A lit slot is light blue: measured 65 176 254.
      to.active![i] = b > 180 && gr > 110;
    }
    if (!mine) { to.active![i] = r > 180 && gr < 120 && b < 120; if (isRed(g)) { to.empty![i] = true; continue; } }
    // Another window over the slot hides the team colour on at least one side of it. Small icons can cover our inner side.
    const open = mine ? b > 1.5 * r && b2 > 1.1 * r2 : r > 1.5 * gr && r2 > 1.3 * gr2;
    const key = `${mine}${i}`, look = normal(g.grey), old = memo?.get(key), t: Slot = { key, mine, i, g, look, at: old?.at ?? 0, open, contrast: contrast(g) };
    // The same picture can turn from asked for into locked, so its strength is always measured again.
    if (old && alike(old.look, look)) { settle(t, old.hero, old.light * (t.contrast / (old.contrast || 1))); to.hidden![i] = !open && old.hero === null; } else todo.push(t);
  }
  if (panels === picks.count) out.mine.locked = locked;
  todo.sort((a, b) => a.at - b.at);
  for (const [k, t] of todo.entries()) {
    if (k > 0 && performance.now() > end) break;
    const m = matchPick(t.g, refs.art), hero = surePick(m) ? m.id : null, light = m?.light ?? 0, known = settle(t, hero, light); memo?.set(t.key, { look: t.look, hero, at: performance.now(), contrast: t.contrast, light, known });
    out[t.mine ? 'mine' : 'enemy'].hidden![t.i] = !t.open && hero === null;
  }
  const foe = out.enemy; if (foe.picks.every((h, i) => h !== null || foe.empty![i])) foe.locked = foe.picks.filter((h) => h !== null).length;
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

import type { Side } from '../types';
import { matchAt, sure, type Pixels, type Ref } from './match';

/** Centre and size of one portrait, in screen heights. x is measured from the left edge, the middle or the right edge, so wider phones still line up. */
export interface Box { from: 'left' | 'middle' | 'right'; x: number; y: number; size: number }
type Team = { bans: Box[]; picks: Box[] };
export interface Layout { left: Team; right: Team }
export type Reading = Record<Side, { bans: (number | null)[]; picks: (number | null)[] }>;

/** Where MLBB draws each slot. Stays null until it has been measured on real draft screenshots: guessed positions would give wrong heroes. */
export const LAYOUT: Layout | null = null;

export function readScreen(p: Pixels, layout: Layout, refs: Ref[], leftSide: Side): Reading {
  const one = (b: Box) => { const base = b.from === 'left' ? 0 : b.from === 'right' ? p.width : p.width / 2; const m = matchAt(p, refs, base + b.x * p.height, b.y * p.height, b.size * p.height); return sure(m) ? m.id : null; };
  const team = (t: Team) => ({ bans: t.bans.map(one), picks: t.picks.map(one) });
  const l = team(layout.left), r = team(layout.right);
  return leftSide === 'blue' ? { blue: l, red: r } : { blue: r, red: l };
}

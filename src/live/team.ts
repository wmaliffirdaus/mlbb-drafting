import type { Lane } from '../types';
import { alike, dot, matchAt, normal, sample, sure, type Pixels, type Ref } from './match';

/**
 * What the draft screen shows beside each player of our own team: the lane symbol, up to three heroes they often play,
 * and which player holds this phone. Measured in units of 1/899 of the screen height, first player at the top.
 */
const ROW = 143.35, UNITS = 899;
const BIG = { x: 168, y: 127, size: 62 }, SMALL = { x: 115.6, y: 153.6, size: 34.5 }, ICONS = { x: [261, 304.6, 348.9], y: 131.3, size: 38.5 }, NAME = { x: 114, y: 220, w: 190, h: 22 };
/** The five symbols as brightness on 12 by 12 cells. */
const SYMBOL: Record<Lane, string> = {
  mid: 'bcc800005883fa810005eff5e400005effe4b10006eeee8010006eeee7000006deed7000005cddd8100014cddd8111135cccc7111168accc711112a8acc7111169b8665211149994',
  roam: '8e95efffe800fd4dffff9000fa3666661002ea0000000059eb55300005e9eeea20105de9dda11115ddd9da21111668d9a211111114c83223444444c8224bcccc67c834abbbb94aa3',
  exp: '00039deeee80005effffff9003efda99996009ea200000001da1101100002d4abbbbbb603a9ddddddd8128b65555553125c51111111122ab42222211226ccbcccc713327bbbbbb72',
  jungle: '00000399999200000bffffd100017effff70049ceeeeee2019eceeeeee501accdeeeeed25cadc669ddd469cd71115dc43ac994116c617c911116ba1137b731133211335521111112',
  gold: '00004dd41000001affffd700055eb78dfe401d43000294001cd72111000004cddcb952000028cddddc2111112247bd611274111239712acb756a833135accccb511133249b721112',
};
const REF = Object.entries(SYMBOL).map(([lane, s]) => [lane as Lane, normal(Float32Array.from(s, (c) => parseInt(c, 16) * 17))] as const);

export interface Mates {
  lanes: (Lane | null)[];
  /** Heroes each player often plays, as far as they can be read. */
  heroes: number[][];
  /** Players who have not shown a hero yet. */
  open: boolean[];
  /** The row of the player who holds this phone. Only the colour of the name is looked at, never the name. */
  me: number | null;
}
export type IconMemo = Map<string, { look: Float32Array; hero: number | null }>;

function symbol(p: Pixels, u: number, i: number, at: typeof BIG): Lane | null {
  let best: Lane | null = null, top = 0, second = 0;
  for (const dx of [-0.05, 0, 0.05]) for (const dy of [-0.05, 0, 0.05]) {
    const g = sample(p, (at.x + dx * at.size) * u, (at.y + i * ROW + dy * at.size) * u, at.size * u, at.size * u, 12, 12); if (!g) continue;
    const grey = new Float32Array(144); for (let k = 0; k < 144; k++) grey[k] = 0.3 * g.rgb[k * 3]! + 0.59 * g.rgb[k * 3 + 1]! + 0.11 * g.rgb[k * 3 + 2]!;
    const look = normal(grey);
    for (const [lane, ref] of REF) { const s = dot(look, ref); if (lane === best) top = Math.max(top, s); else if (s > top) { second = top; top = s; best = lane; } else second = Math.max(second, s); }
  }
  return top > 0.8 && top - second > 0.15 ? best : null;
}
/** Our own name is yellow. Club names are a paler gold, and all other names are white. */
function ownRow(p: Pixels, u: number): number | null {
  const share = Array.from({ length: 5 }, (_, i) => {
    let yellow = 0, n = 0;
    for (let y = Math.round((NAME.y + i * ROW) * u); y < (NAME.y + NAME.h + i * ROW) * u; y++) for (let x = Math.round(NAME.x * u); x < (NAME.x + NAME.w) * u; x++) { const k = (y * p.width + x) * 4, r = p.data[k]!, g = p.data[k + 1]!, b = p.data[k + 2]!; n++; if (r > 150 && g > 140 && b < 0.65 * g && g > 0.82 * r) yellow++; }
    return yellow / (n || 1);
  });
  const order = share.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]); return order[0]![0] > 0.012 && order[0]![0] > 2.5 * order[1]![0] ? order[0]![1] : null;
}

/** Null on any other screen: at least three large lane symbols, or `drafting`, must show that this is a draft. */
export function readMates(p: Pixels, heads: Ref[], drafting: boolean, memo?: IconMemo): Mates | null {
  const u = p.height / UNITS, big = Array.from({ length: 5 }, (_, i) => symbol(p, u, i, BIG)), open = big.map((x) => x !== null);
  if (!drafting && (open.filter(Boolean).length < 3 || new Set(big.filter(Boolean)).size < 3)) return null;
  const heroes = open.map((yes, i) => (yes ? ICONS.x.flatMap((x, k) => {
    const cx = x * u, cy = (ICONS.y + i * ROW) * u, size = ICONS.size * u, key = `${i}-${k}`, g = sample(p, cx - size / 2, cy - size / 2, size, size, 12, 12), look = g && normal(g.rgb), old = memo?.get(key);
    if (!look) return []; if (old && alike(old.look, look)) return old.hero ? [old.hero] : [];
    const m = matchAt(p, heads, cx, cy, size), hero = sure(m) ? m.id : null; memo?.set(key, { look, hero }); return hero ? [hero] : [];
  }) : []));
  return { lanes: big.map((x, i) => x ?? symbol(p, u, i, SMALL)), heroes: heroes.map((h) => [...new Set(h)]), open, me: ownRow(p, u) };
}

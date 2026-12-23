/** Recognises hero portraits in a picture of the draft screen. Pure pixel maths, so it runs offline and in tests. */
export interface Pixels { data: Uint8Array | Uint8ClampedArray; width: number; height: number }
export interface Ref { id: number; color: Float32Array; grey: Float32Array }
export interface Match { id: number; score: number; margin: number }

const N = 14;
/** Cells inside the round portrait. Corners show the screen behind it. */
const CELLS = Array.from({ length: N * N }, (_, i) => i).filter((i) => Math.hypot((i % N) + 0.5 - N / 2, Math.floor(i / N) + 0.5 - N / 2) <= N * 0.44);

function unit(v: Float32Array, stride: number): Float32Array {
  for (let k = 0; k < stride; k++) { let m = 0; for (let i = k; i < v.length; i += stride) m += v[i]!; m /= v.length / stride; for (let i = k; i < v.length; i += stride) v[i]! -= m; }
  let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s);
  // A flat area has no portrait in it. Leaving it at zero makes it match nothing.
  if (s < 6 * Math.sqrt(v.length)) return v.fill(0);
  for (let i = 0; i < v.length; i++) v[i]! /= s;
  return v;
}
/** Describes the square centred on (cx, cy), or null when it leaves the picture. */
export function describe(p: Pixels, cx: number, cy: number, size: number): Omit<Ref, 'id'> | null {
  const x0 = cx - size / 2, y0 = cy - size / 2, step = size / N;
  if (x0 < -0.5 || y0 < -0.5 || x0 + size > p.width + 0.5 || y0 + size > p.height + 0.5) return null;
  const color = new Float32Array(CELLS.length * 3), grey = new Float32Array(CELLS.length);
  CELLS.forEach((cell, k) => {
    const l = x0 + (cell % N) * step, t = y0 + Math.floor(cell / N) * step;
    const xa = Math.max(0, Math.round(l)), xb = Math.min(p.width, Math.max(xa + 1, Math.round(l + step))), ya = Math.max(0, Math.round(t)), yb = Math.min(p.height, Math.max(ya + 1, Math.round(t + step)));
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { const i = (y * p.width + x) * 4; r += p.data[i]!; g += p.data[i + 1]!; b += p.data[i + 2]!; n++; }
    if (!n) return;
    color[k * 3] = r / n; color[k * 3 + 1] = g / n; color[k * 3 + 2] = b / n; grey[k] = (0.3 * r + 0.59 * g + 0.11 * b) / n;
  });
  return { color: unit(color, 3), grey: unit(grey, 1) };
}
export const makeRef = (id: number, p: Pixels): Ref => ({ id, ...describe(p, p.width / 2, p.height / 2, Math.min(p.width, p.height))! });

const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
/** Best hero for one slot. Tries small shifts and sizes, because no two phones place the slot on exactly the same pixel. */
export function matchAt(p: Pixels, refs: Ref[], cx: number, cy: number, size: number): Match | null {
  const best = new Map<number, number>();
  const score = (list: Ref[], k: number, dx: number, dy: number) => {
    const d = describe(p, cx + dx * size, cy + dy * size, size * k); if (!d) return;
    // Banned heroes can be drawn without colour, so brightness alone may also decide.
    for (const r of list) { const s = Math.max(dot(d.color, r.color), dot(d.grey, r.grey)); if (s > (best.get(r.id) ?? -1)) best.set(r.id, s); }
  };
  // A rough look at everyone, then a careful look at the likely ones. Empty slots stop after the first step.
  for (const [dx, dy] of [[0, 0], [-0.05, -0.05], [0.05, 0.05], [-0.05, 0.05], [0.05, -0.05]] as const) score(refs, 1, dx, dy);
  const order = [...best].sort((x, y) => y[1] - x[1]); if (!order[0] || order[0][1] < 0.35) return null;
  const top = new Set(order.slice(0, 12).map(([id]) => id)), likely = refs.filter((r) => top.has(r.id));
  for (const k of [0.92, 1, 1.08]) for (const dx of [-0.06, 0, 0.06]) for (const dy of [-0.06, 0, 0.06]) score(likely, k, dx, dy);
  const [a, b] = [...best].sort((x, y) => y[1] - x[1]);
  return a ? { id: a[0], score: a[1], margin: a[1] - (b?.[1] ?? 0) } : null;
}
/** An unsure reading is dropped: a gap is easy to fix, a wrong hero quietly spoils the advice. */
export const sure = (m: Match | null): m is Match => !!m && m.score >= 0.72 && m.margin >= 0.08;

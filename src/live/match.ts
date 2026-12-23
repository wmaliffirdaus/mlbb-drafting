/** Recognises hero portraits in a picture of the draft screen. Pure pixel maths, so it runs offline and in tests. */
export interface Pixels { data: Uint8Array | Uint8ClampedArray; width: number; height: number }
export interface Ref { id: number; color: Float32Array; grey: Float32Array }
export interface Match { id: number; score: number; margin: number; /** Pick slots only: strength of the picture compared with the original artwork. */ light?: number }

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

export const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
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

// ---------- pick slots ----------
/** Colours on a grid where one cell is 3 layout units, plus brightness at half that detail for the first search. */
export interface Grid { w: number; h: number; rgb: Float32Array; cw: number; ch: number; grey: Float32Array }
export interface PickRef { id: number; grids: Grid[] }

function grid(w: number, h: number, rgb: Float32Array): Grid {
  const cw = w >> 1, ch = h >> 1, grey = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let s = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) { const k = ((y * 2 + j) * w + x * 2 + i) * 3; s += 0.3 * rgb[k]! + 0.59 * rgb[k + 1]! + 0.11 * rgb[k + 2]!; } grey[y * cw + x] = s / 4; }
  return { w, h, rgb, cw, ch, grey };
}
/** Averages a rectangle of the picture down to w by h cells. */
export function sample(p: Pixels, x0: number, y0: number, width: number, height: number, w: number, h: number): Grid | null {
  if (x0 < 0 || y0 < 0 || x0 + width > p.width + 0.5 || y0 + height > p.height + 0.5) return null;
  const rgb = new Float32Array(w * h * 3), sx = width / w, sy = height / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Partly covered pixels count for the part that is covered, so odd screen sizes stay sharp.
    const l = x0 + x * sx, r = l + sx, t = y0 + y * sy, b = t + sy; let n = 0; const k = (y * w + x) * 3;
    for (let py = Math.floor(t); py < Math.min(p.height, b); py++) for (let px = Math.floor(l); px < Math.min(p.width, r); px++) {
      const a = (Math.min(b, py + 1) - Math.max(t, py)) * (Math.min(r, px + 1) - Math.max(l, px)); if (a <= 0) continue;
      const i = (py * p.width + px) * 4; for (let c = 0; c < 3; c++) rgb[k + c]! += a * p.data[i + c]!; n += a;
    }
    for (let c = 0; c < 3; c++) rgb[k + c]! /= n || 1;
  }
  return grid(w, h, rgb);
}
export function makePickRef(id: number, p: Pixels): PickRef {
  const rgb = new Float32Array(p.width * p.height * 3), flip = new Float32Array(rgb.length);
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) for (let c = 0; c < 3; c++) { const v = p.data[(y * p.width + x) * 4 + c]!; rgb[(y * p.width + x) * 3 + c] = v; flip[(y * p.width + p.width - 1 - x) * 3 + c] = v; }
  // The game mirrors some heroes so that they face the middle.
  return { id, grids: [grid(p.width, p.height, rgb), grid(p.width, p.height, flip)] };
}
/** Correlation of a prepared patch with the window of `ref` that starts at (ox, oy). */
function windowScore(patch: Float32Array, pw: number, ph: number, ref: Float32Array, rw: number, ch: number, ox: number, oy: number): number {
  let dotp = 0, spread = 0; const n = pw * ph;
  for (let c = 0; c < ch; c++) {
    let s = 0, q = 0;
    for (let y = 0; y < ph; y++) { let i = (y * pw) * ch + c, j = ((oy + y) * rw + ox) * ch + c; for (let x = 0; x < pw; x++, i += ch, j += ch) { const v = ref[j]!; dotp += patch[i]! * v; s += v; q += v * v; } }
    spread += q - (s * s) / n;
  }
  return spread > n * ch * 9 ? dotp / Math.sqrt(spread) : 0;
}
/** Best hero for a pick slot. The game moves each hero's picture a little to frame the face, so the position is searched. */
export function matchPick(patch: Grid, refs: PickRef[]): Match | null {
  const grey = unit(patch.grey.slice(), 1), rgb = unit(patch.rgb.slice(), 3); if (!grey.some((v) => v) || !rgb.some((v) => v)) return null;
  const rough = refs.flatMap((r) => r.grids.map((g) => { let s = -1, x = 0, y = 0; for (let oy = 2; oy <= g.ch - patch.ch; oy++) for (let ox = 4; ox <= g.cw - patch.cw; ox++) { const v = windowScore(grey, patch.cw, patch.ch, g.grey, g.cw, 1, ox, oy); if (v > s) { s = v; x = ox; y = oy; } } return { id: r.id, g, s, x, y }; })).sort((a, b) => b.s - a.s).slice(0, 14);
  const best = new Map<number, number>(); let top = -1, light = 0; const mine = deviation(patch.rgb);
  for (const { id, g, x, y } of rough) for (let oy = Math.max(0, y * 2 - 2); oy <= Math.min(g.h - patch.h, y * 2 + 2); oy++) for (let ox = Math.max(0, x * 2 - 2); ox <= Math.min(g.w - patch.w, x * 2 + 2); ox++) { const v = windowScore(rgb, patch.w, patch.h, g.rgb, g.w, 3, ox, oy); if (v > (best.get(id) ?? -1)) best.set(id, v); if (v > top) { top = v; light = (v * mine) / deviation(cutOut(g, ox, oy, patch.w, patch.h)); } }
  const [a, b] = [...best].sort((p, q) => q[1] - p[1]);
  return a ? { id: a[0], score: a[1], margin: a[1] - (b?.[1] ?? 0), light } : null;
}
/** Colour contrast, each channel around its own mean. */
function deviation(rgb: Float32Array) { let sq = 0; const n = rgb.length / 3; for (let c = 0; c < 3; c++) { let s = 0, q = 0; for (let i = c; i < rgb.length; i += 3) { s += rgb[i]!; q += rgb[i]! ** 2; } sq += q - (s * s) / n; } return Math.sqrt(sq / rgb.length); }
function cutOut(g: Grid, ox: number, oy: number, w: number, h: number) { const out = new Float32Array(w * h * 3); for (let y = 0; y < h; y++) out.set(g.rgb.subarray(((oy + y) * g.w + ox) * 3, ((oy + y) * g.w + ox + w) * 3), y * w * 3); return out; }
export const contrast = (g: Grid) => deviation(g.rgb);
export const surePick = (m: Match | null): m is Match => !!m && m.score >= 0.76 && m.margin >= 0.1;

// ---------- names on the loading screen ----------
/** A printed hero name, with a little empty space after it so that a short name does not match the start of a longer one. */
export interface NameRef { id: number; w: number; h: number; patch: Float32Array }
export function makeNameRef(id: number, p: Pixels): NameRef {
  let end = 0; for (let y = 0; y < p.height; y++) for (let x = end; x < p.width; x++) if (p.data[(y * p.width + x) * 4]! > 60) end = Math.max(end, x);
  const w = Math.min(p.width, end + 9), patch = new Float32Array(w * p.height);
  for (let y = 0; y < p.height; y++) for (let x = 0; x < w; x++) patch[y * w + x] = p.data[(y * p.width + x) * 4]!;
  return { id, w, h: p.height, patch: unit(patch, 1) };
}
/** Best name in a rectangle that is a few cells larger than the names on every side. */
export function matchName(area: Grid, refs: NameRef[]): Match | null {
  const grey = new Float32Array(area.w * area.h); for (let i = 0; i < grey.length; i++) grey[i] = 0.3 * area.rgb[i * 3]! + 0.59 * area.rgb[i * 3 + 1]! + 0.11 * area.rgb[i * 3 + 2]!;
  let best = -1, second = -1, id = 0;
  for (const r of refs) {
    let s = -1; for (let oy = 0; oy <= area.h - r.h; oy++) for (let ox = 0; ox <= Math.min(NAME_SLACK * 2, area.w - r.w); ox++) s = Math.max(s, windowScore(r.patch, r.w, r.h, grey, area.w, 1, ox, oy));
    if (s > best) { second = best; best = s; id = r.id; } else if (s > second) second = s;
  }
  return best > 0 ? { id, score: best, margin: best - second } : null;
}
export const NAME_SLACK = 3;
export const sureName = (m: Match | null): m is Match => !!m && m.score >= 0.75 && m.margin >= 0.08;

export const normal = (v: Float32Array) => unit(v.slice(), 1);
export const alike = (a: Float32Array, b: Float32Array) => dot(a, b) > 0.995;

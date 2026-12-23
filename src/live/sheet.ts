import { makePickRef, makeRef, type Pixels } from './match';
import type { Refs } from './layout';

/** Every hero picture in one image, made by scripts/make-sheet.mjs. The layout must match that file. */
const COLS = 12, W = 82, H = 70, HEAD = 56;
export const SHEET = 'img/reader.webp';

function cut(p: Pixels, x: number, y: number, width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let r = 0; r < height; r++) { const at = ((y + r) * p.width + x) * 4; data.set(p.data.subarray(at, at + width * 4), r * width * 4); }
  return { data, width, height };
}
/** `ids` are the heroes in data order. */
export function refsFrom(p: Pixels, ids: number[]): Refs {
  const rows = Math.ceil(ids.length / COLS);
  if (p.width !== COLS * W || p.height !== rows * (H + HEAD)) throw new Error('hero pictures do not match the hero data');
  const at = (i: number) => [(i % COLS) * W, Math.floor(i / COLS)] as const;
  return {
    heads: ids.map((id, i) => { const [x, y] = at(i); return makeRef(id, cut(p, x, rows * H + y * HEAD, HEAD, HEAD)); }),
    art: ids.map((id, i) => { const [x, y] = at(i); return makePickRef(id, cut(p, x, y * H, W, H)); }),
  };
}

import { readScreen, type Memo, type Reading, type Refs } from './layout';
import { makePickRef, makeRef, type Pixels } from './match';

export interface HeroImage { id: number; img: string; art: string }
export interface Answer { black: boolean; wide: boolean; reading: Reading | null; ms: number }

async function pixels(blob: Blob): Promise<Pixels> {
  const img = await createImageBitmap(blob), { width, height } = img;
  const cv = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height);
  const g = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null; if (!g) throw new Error('no canvas');
  g.drawImage(img, 0, 0); img.close(); return g.getImageData(0, 0, width, height);
}
/** Loads a few at a time. A picture that will not load only costs that one hero. */
async function each<T>(list: HeroImage[], url: (h: HeroImage) => string, make: (id: number, p: Pixels) => T): Promise<T[]> {
  const out: T[] = []; let i = 0, why = '';
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < list.length) { const h = list[i++]!; if (!url(h)) continue; try { const r = await fetch(url(h)); if (!r.ok) throw new Error(`${r.status}`); out.push(make(h.id, await pixels(await r.blob()))); } catch (e) { why = String(e); } } }));
  if (out.length < list.length / 2) throw new Error(`hero pictures did not load (${why})`);
  return out;
}
/** Some games block capture, and then every picture is black. */
function isBlack(p: Pixels) { for (let i = 0; i < p.data.length; i += 4 * 97) if (p.data[i]! + p.data[i + 1]! + p.data[i + 2]! > 40) return false; return true; }

/** Finds heroes in captured pictures. Works in a worker or on the page. */
export class Reader {
  private refs: Promise<Refs> | null = null; private memo: Memo = new Map();
  constructor(private readonly heroes: HeroImage[]) {}
  private load() {
    return (this.refs ??= (async () => ({ heads: await each(this.heroes, (h) => h.img, makeRef), art: await each(this.heroes, (h) => h.art, makePickRef) }))().catch((e) => { this.refs = null; throw e; }));
  }
  async read(jpeg: string): Promise<Answer> {
    const refs = await this.load(), t = performance.now(), raw = atob(jpeg), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const p = await pixels(new Blob([bytes], { type: 'image/jpeg' })), black = isBlack(p), wide = p.width > p.height;
    return { black, wide, reading: wide && !black ? readScreen(p, refs, this.memo, 1200) : null, ms: Math.round(performance.now() - t) };
  }
}

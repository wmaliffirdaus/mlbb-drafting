import { readScreen, type Memo, type Reading, type Refs } from './layout';
import { makePickRef, makeRef, type Pixels } from './match';

export interface HeroImage { id: number; img: string; art: string }
export interface Answer { black: boolean; wide: boolean; reading: Reading | null; ms: number; size: string }

/** On the page this uses a plain image and canvas, the one way known to work in every Android web view. */
async function onPage(src: string): Promise<Pixels> {
  const img = new Image(); img.src = src; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0); return g.getImageData(0, 0, cv.width, cv.height);
}
async function inWorker(blob: Blob): Promise<Pixels> {
  const img = await createImageBitmap(blob), { width, height } = img, g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no canvas in worker'); g.drawImage(img, 0, 0); img.close(); return g.getImageData(0, 0, width, height);
}
const page = typeof document !== 'undefined';
async function fromUrl(url: string): Promise<Pixels> { if (page) return onPage(url); const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); return inWorker(await r.blob()); }
async function fromJpeg(b64: string): Promise<Pixels> {
  if (page) return onPage(`data:image/jpeg;base64,${b64}`);
  const raw = atob(b64), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return inWorker(new Blob([bytes], { type: 'image/jpeg' }));
}
/** Loads a few at a time. A picture that will not load only costs that one hero. */
async function each<T>(list: HeroImage[], url: (h: HeroImage) => string, make: (id: number, p: Pixels) => T): Promise<T[]> {
  const out: T[] = []; let i = 0, why = '';
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < list.length) { const h = list[i++]!; if (!url(h)) continue; try { out.push(make(h.id, await fromUrl(url(h)))); } catch (e) { why = String(e); } } }));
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
    const refs = await this.load(), t = performance.now(), p = await fromJpeg(jpeg), black = isBlack(p), wide = p.width > p.height;
    return { black, wide, reading: wide && !black ? readScreen(p, refs, this.memo, page ? 250 : 1200) : null, ms: Math.round(performance.now() - t), size: `${p.width}x${p.height}` };
  }
}

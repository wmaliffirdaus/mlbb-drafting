import { count, readNames, readScreen, type Memo, type Names, type Reading, type Refs } from './layout';
import type { Pixels } from './match';
import { readMates, type IconMemo } from './team';
import { refsFrom } from './sheet';

/** Heroes in data order, and the address of the image that holds all their pictures. */
export interface Heroes { ids: number[]; sheet: string }
export interface Answer { black: boolean; wide: boolean; reading: Reading | null; names: Names | null; ms: number; size: string }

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
/** Some games block capture, and then every picture is black. */
function isBlack(p: Pixels) { for (let i = 0; i < p.data.length; i += 4 * 97) if (p.data[i]! + p.data[i + 1]! + p.data[i + 2]! > 40) return false; return true; }

/** Finds heroes in captured pictures. Works in a worker or on the page. */
export class Reader {
  private refs: Promise<Refs> | null = null; private memo: Memo = new Map(); private icons: IconMemo = new Map();
  constructor(private readonly heroes: Heroes) {}
  private load() {
    return (this.refs ??= fromUrl(this.heroes.sheet).then((p) => refsFrom(p, this.heroes.ids)).catch((e) => { this.refs = null; throw new Error(`hero pictures did not load (${e})`); }));
  }
  async read(jpeg: string, names: boolean): Promise<Answer> {
    const refs = await this.load(), t = performance.now(), p = await fromJpeg(jpeg), black = isBlack(p), wide = p.width > p.height;
    const reading = wide && !black ? readScreen(p, refs, this.memo, page ? 250 : 1200) : null;
    if (reading) { const mates = readMates(p, refs.heads, count(reading) >= 2, this.icons); if (mates) reading.mates = mates; }
    return { black, wide, reading, names: names && reading && count(reading) < 2 ? readNames(p, refs) : null, ms: Math.round(performance.now() - t), size: `${p.width}x${p.height}` };
  }
}

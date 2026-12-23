import { readScreen, type Memo, type Reading, type Refs } from './layout';
import { makePickRef, makeRef, type Pixels } from './match';

export type Ask = { heroes: { id: number; img: string; art: string }[] } | { jpeg: string };
export interface Answer { black: boolean; wide: boolean; reading: Reading | null; failed?: string }

async function pixels(blob: Blob): Promise<Pixels> {
  const img = await createImageBitmap(blob), g = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height);
}
const load = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return pixels(await r.blob()); };
/** Some games block capture, and then every picture is black. */
function isBlack(p: Pixels) { for (let i = 0; i < p.data.length; i += 4 * 97) if (p.data[i]! + p.data[i + 1]! + p.data[i + 2]! > 40) return false; return true; }

let heroes: Extract<Ask, { heroes: unknown }>['heroes'] = [], refs: Promise<Refs> | null = null; const memo: Memo = new Map();
const loadRefs = () => (refs ??= (async () => ({
  heads: await Promise.all(heroes.map(async (h) => makeRef(h.id, await load(h.img)))),
  art: await Promise.all(heroes.filter((h) => h.art).map(async (h) => makePickRef(h.id, await load(h.art)))),
}))().catch((e) => { refs = null; throw e; }));

addEventListener('message', async (e: MessageEvent<Ask>) => {
  if ('heroes' in e.data) { heroes = e.data.heroes; loadRefs().catch(() => {}); return; }
  let answer: Answer = { black: false, wide: false, reading: null };
  try {
    const p = await pixels(new Blob([Uint8Array.from(atob(e.data.jpeg), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }));
    answer.black = isBlack(p); answer.wide = p.width > p.height;
    if (answer.wide && !answer.black) answer.reading = readScreen(p, await loadRefs(), memo);
  } catch (err) { answer = { ...answer, failed: String(err) }; }
  postMessage(answer);
});

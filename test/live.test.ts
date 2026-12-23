import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bundle } from '../src/types';
import { newDraft, picks } from '../src/engine/draft';
import { readScreen, type Box, type Layout, type Reading } from '../src/live/layout';
import { makeRef, matchAt, sure, type Pixels, type Ref } from '../src/live/match';
import { Tracker } from '../src/live/track';

const data = JSON.parse(readFileSync('public/data/mlbb.json', 'utf8')) as Bundle;
const px = async (s: sharp.Sharp): Promise<Pixels> => { const { data: d, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: d, width: info.width, height: info.height }; };
const file = (id: number) => `public/img/${data.heroes.find((h) => h.id === id)!.img}`;
let refs: Ref[] = [];
beforeAll(async () => { refs = await Promise.all(data.heroes.map(async (h) => makeRef(h.id, await px(sharp(file(h.id)))))); });

/** A made-up screen: round portraits on a busy background, then saved as a lossy JPEG like a real capture. */
async function screen(at: { id: number; x: number; y: number; size: number; banned?: boolean }[], w = 1280, h = 576) {
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g"><stop stop-color="#16264d"/><stop offset="1" stop-color="#4d1622"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
  const tiles = await Promise.all(at.map(async (a) => {
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${a.size}" height="${a.size}"><circle cx="50%" cy="50%" r="50%"/></svg>`), line = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${a.size}" height="${a.size}"><path d="M4 4L${a.size - 4} ${a.size - 4}" stroke="#d33" stroke-width="3"/></svg>`);
    let s = sharp(file(a.id)).resize(a.size, a.size); if (a.banned) s = s.modulate({ saturation: 0, brightness: 0.75 });
    return { input: await s.composite([...(a.banned ? [{ input: line }] : []), { input: mask, blend: 'dest-in' as const }]).png().toBuffer(), left: Math.round(a.x - a.size / 2), top: Math.round(a.y - a.size / 2) };
  }));
  return px(sharp(await sharp(bg).composite(tiles).jpeg({ quality: 75 }).toBuffer()));
}

describe('portrait matching', () => {
  for (const [name, size, banned, found] of [['small bans', 34, true, 0.95], ['picks', 64, false, 0.97]] as const) it(`never names the wrong hero for ${name}`, async () => {
    const at = data.heroes.map((h, i) => ({ id: h.id, x: 45 + (i % 17) * 72, y: 40 + Math.floor(i / 17) * 68, size, banned })); const p = await screen(at);
    let right = 0; const wrong: string[] = [];
    for (const a of at) { const m = matchAt(p, refs, a.x + 2, a.y - 1, size * 1.04); if (sure(m)) { if (m.id === a.id) right++; else wrong.push(`${a.id}>${m.id}`); } }
    expect(wrong).toEqual([]); expect(right).toBeGreaterThanOrEqual(at.length * found);
  });
  it('sees nothing in empty slots', async () => { const p = await screen([]); expect(sure(matchAt(p, refs, 300, 200, 40))).toBe(false); });
});

const row = (from: Box['from'], dir: number, y: number, size: number, n = 5): Box[] => Array.from({ length: n }, (_, i) => ({ from, x: dir * (0.1 + i * 0.12), y, size }));
const layout: Layout = { left: { bans: row('left', 1, 0.08, 0.07), picks: row('left', 1, 0.4, 0.11) }, right: { bans: row('right', -1, 0.08, 0.07), picks: row('right', -1, 0.4, 0.11) } };
it('reads the same slots on a wider and a narrower phone', async () => {
  for (const w of [1024, 1280]) {
    const h = 576, p = await screen([{ id: 1, x: 0.1 * h, y: 0.08 * h, size: 40, banned: true }, { id: 10, x: w - 0.22 * h, y: 0.4 * h, size: 64 }], w, h);
    const r = readScreen(p, layout, refs, 'red'); expect(r.red.bans).toEqual([1, null, null, null, null]); expect(r.blue.picks).toEqual([null, 10, null, null, null]);
  }
});

const reading = (x: Partial<Record<'bb' | 'rb' | 'bp' | 'rp', (number | null)[]>>): Reading => ({ blue: { bans: x.bb ?? [], picks: x.bp ?? [] }, red: { bans: x.rb ?? [], picks: x.rp ?? [] } });
describe('tracking', () => {
  const start = () => newDraft('epic', 'blue', false); // steps: bb rr b r, then picks
  it('waits for a second matching reading', () => {
    const t = new Tracker(), d = start(), r = reading({ bb: [1, 2] }); expect(t.update(d, r)).toBe(d); expect(t.update(d, reading({ bb: [1, 3] })).slots).toEqual([1]);
  });
  it('fills late and out-of-order slots, and keeps heroes when the screen closes', () => {
    const t = new Tracker(1); let d = t.update(start(), reading({ bb: [1, null], rb: [1, 5] })); expect(d.slots).toEqual([1, 0, 1, 5]);
    d = t.update(d, reading({ bb: [1, 2], rb: [1, 5], rp: [7] })); expect(d.slots).toEqual([1, 2, 1, 5, 0, 0, 0, 7]); expect(picks(d, 'red')).toEqual([7]);
    expect(t.update(d, reading({}))).toBe(d);
  });
  it('follows a changed pick but never a correction made by hand', () => {
    const t = new Tracker(1); let d = t.update(start(), reading({ bp: [10] })); d = t.update(d, reading({ bp: [11] })); d = t.update(d, reading({ bp: [11] })); expect(picks(d, 'blue')).toEqual([11]);
    d = { ...d, slots: d.slots.map((s) => (s === 11 ? 12 : s)) }; for (let i = 0; i < 5; i++) d = t.update(d, reading({ bp: [11] })); expect(picks(d, 'blue')).toEqual([12]);
  });
  it('refuses a hero that cannot be there', () => { const t = new Tracker(1); const d = t.update(start(), reading({ bb: [1], bp: [1] })); expect(d.slots).toEqual([1]); });
});

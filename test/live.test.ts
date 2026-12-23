import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bundle } from '../src/types';
import { chosen, current, isDone, newDraft, picks, type Draft } from '../src/engine/draft';
import { readScreen, type Memo, type Reading, type Refs } from '../src/live/layout';
import { SHEET, refsFrom } from '../src/live/sheet';
import { makeRef, matchAt, matchPick, sample, sure, surePick, type Pixels, type Ref } from '../src/live/match';
import { Tracker, swapSide } from '../src/live/track';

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

describe('portrait matching', { timeout: 40_000 }, () => {
  for (const [name, size, banned, found] of [['small bans', 34, true, 0.95], ['picks', 64, false, 0.97]] as const) it(`never names the wrong hero for ${name}`, async () => {
    const at = data.heroes.map((h, i) => ({ id: h.id, x: 45 + (i % 17) * 72, y: 40 + Math.floor(i / 17) * 68, size, banned })); const p = await screen(at);
    let right = 0; const wrong: string[] = [];
    for (const a of at) { const m = matchAt(p, refs, a.x + 2, a.y - 1, size * 1.04); if (sure(m)) { if (m.id === a.id) right++; else wrong.push(`${a.id}>${m.id}`); } }
    expect(wrong).toEqual([]); expect(right).toBeGreaterThanOrEqual(at.length * found);
  });
  it('sees nothing in empty slots', async () => { const p = await screen([]); expect(sure(matchAt(p, refs, 300, 200, 40))).toBe(false); });
});

const refsAll = async (): Promise<Refs> => refsFrom(await px(sharp(`public/${SHEET}`)), data.heroes.map((h) => h.id));
const ID = (n: string | null) => (n ? data.heroes.find((h) => h.name === n)!.id : null);
const names = (r: Reading) => { const f = (x: (number | null)[]) => x.map((i) => (i ? data.heroes.find((h) => h.id === i)!.name : null)); return { mine: { bans: f(r.mine.bans), picks: f(r.mine.picks) }, enemy: { bans: f(r.enemy.bans), picks: f(r.enemy.picks) } }; };
describe('real draft screens', { timeout: 40_000 }, () => {
  // Slot areas cut from a player's own Legend draft. In the second one the enemy's first three picks are covered.
  const bans = { mine: ['Belerick', 'Saber', 'Dori', 'Marcel', null], enemy: ['Floryn', 'Lukas', 'Minotaur', 'Obsidia', null] }, mine = ['Hylos', 'Guinevere', 'Lancelot', 'Miya', 'Xavier'];
  for (const [file, enemy] of [['full', ['Aamon', 'Carmilla', 'Wanwan', 'Esmeralda', null]], ['covered', [null, null, null, 'Esmeralda', null]]] as const) it(`reads every visible hero (${file})`, async () => {
    const all = await refsAll();
    for (const h of [719, 640]) for (const quality of [90, 70]) { // other capture sizes and rougher pictures
      const p = await px(sharp(await sharp(`test/fixtures/legend-${file}.webp`).resize({ height: h }).jpeg({ quality }).toBuffer()));
      expect(names(readScreen(p, all)), `${h}px q${quality}`).toEqual({ mine: { bans: bans.mine, picks: mine }, enemy: { bans: bans.enemy, picks: enemy } });
    }
  });
  it('leaves heroes in skins empty on the last screen, and never guesses', async () => {
    expect(names(readScreen(await px(sharp('test/fixtures/legend-skins.webp')), await refsAll()))).toEqual({ mine: { bans: ['Diggie', 'Kaja', 'Phoveus', 'Dori', null], picks: [null, null, null, null, null] }, enemy: { bans: ['Obsidia', 'Thamuz', 'Sun', 'Argus', null], picks: [null, null, 'Natan', null, 'Sora'] } });
  });
  it('reads bans first and finishes the picks over the next pictures', async () => {
    const all = await refsAll(), memo: Memo = new Map(), p = await px(sharp('test/fixtures/legend-full.webp')); const a = readScreen(p, all, memo, 0); expect(names(a).mine.bans).toEqual(bans.mine); expect([...a.mine.picks, ...a.enemy.picks].filter(Boolean)).toHaveLength(1);
    let b = a; for (let i = 0; i < 9; i++) b = readScreen(p, all, memo, 0); // no time at all: one pick per picture
    expect(names(b).mine.picks).toEqual(mine); expect(names(b).enemy.picks[3]).toBe('Esmeralda');
  });
  it('gives the same answer from memory, and notices a change', async () => {
    const all = await refsAll(), memo: Memo = new Map(), p = await px(sharp('test/fixtures/legend-full.webp')), q = await px(sharp('test/fixtures/legend-covered.webp')), a = readScreen(p, all, memo);
    const t0 = performance.now(); expect(readScreen(p, all, memo)).toEqual(a); const again = performance.now() - t0; expect(readScreen(q, all, memo)).toEqual(readScreen(q, all)); console.log(`repeat reading ${again.toFixed(0)} ms`);
  });
  it('has the right portrait for every hero in the packed image', async () => {
    const { heads } = await refsAll(); for (const [i, h] of heads.entries()) { const best = refs.map((r) => ({ id: r.id, s: r.color.reduce((s, v, k) => s + v * h.color[k]!, 0) })).sort((a, b) => b.s - a.s)[0]!; expect([h.id, best.id]).toEqual([data.heroes[i]!.id, data.heroes[i]!.id]); expect(best.s).toBeGreaterThan(0.97); }
  });
  it('recognises every hero in a pick slot, mirrored or not', async () => {
    const { art } = await refsAll(); const wrong: string[] = []; let right = 0;
    for (const [k, h] of data.heroes.entries()) {
      // The game's own cut varies, so take a different one for each hero, blurred and compressed like a capture.
      let s = sharp(`public/img/${h.art}`).extract({ left: 22 + (k % 5), top: 14 + (k % 9), width: 36, height: 27 }); if (k % 2) s = s.flop();
      const p = await px(sharp(await sharp(await s.png().toBuffer()).resize(86, 65).modulate({ brightness: 0.85 }).jpeg({ quality: 75 }).toBuffer()));
      const m = matchPick(sample(p, 0, 0, 86, 65, 36, 27)!, art); if (surePick(m)) { if (m.id === h.id) right++; else wrong.push(h.name); }
    }
    expect(wrong).toEqual([]); expect(right).toBeGreaterThanOrEqual(130);
  });
  it('builds the whole draft from nothing, with the right mode and side', async () => {
    const r = readScreen(await px(sharp('test/fixtures/legend-full.webp')), await refsAll()); const t = new Tracker(); let d = t.update(null, r); expect(d).toBe(null); d = t.update(d, r)!;
    expect([d.mode, d.mySide, d.slots.length]).toEqual(['legend', 'blue', 17]); expect(picks(d, 'blue')).toEqual(mine.map(ID)); expect(picks(d, 'red')).toHaveLength(4); expect(current(d)).toMatchObject({ side: 'red', kind: 'pick', n: 5 });
  });
});

type Four = [mb: (number | null)[], eb?: (number | null)[], mp?: (number | null)[], ep?: (number | null)[]];
const reading = (...[mb, eb = [], mp = [], ep = []]: Four): Reading => ({ mine: { bans: mb, picks: mp }, enemy: { bans: eb, picks: ep } });
describe('tracking', () => {
  const start = () => newDraft('epic', 'blue', false); // steps: bb rr b r, then picks
  const feed = (t: Tracker, d: Draft | null, r: Reading, n = 3) => { for (let i = 0; i < n; i++) d = t.update(d, r); return d!; };
  it('waits for a second matching reading', () => {
    const t = new Tracker(), d = start(); expect(t.update(d, reading([1, 2]))).toBe(d); expect(t.update(d, reading([1, 3]))!.slots).toEqual([1]);
  });
  it('fills late and out-of-order slots, and keeps heroes when the screen closes', () => {
    const t = new Tracker(1); let d = t.update(start(), reading([1, null], [1, 5]))!; expect(d.slots).toEqual([1, 0, 1, 5]);
    d = t.update(d, reading([1, 2], [1, 5], [7]))!; expect(d.slots).toEqual([1, 2, 1, 5, 0, 0, 7]); expect(t.update(d, reading([]))).toBe(d);
  });
  it('follows a changed pick but never a correction made by hand', () => {
    const t = new Tracker(1); let d = feed(t, start(), reading([1], [2], [10])); d = feed(t, d, reading([1], [2], [11])); expect(picks(d, 'blue')).toEqual([11]);
    d = { ...d, slots: d.slots.map((s) => (s === 11 ? 12 : s)) }; expect(picks(feed(t, d, reading([1], [2], [11]), 5), 'blue')).toEqual([12]);
  });
  it('follows two team mates trading heroes', () => {
    const t = new Tracker(1); const d = feed(t, feed(t, start(), reading([1], [2], [10, 11], [20, 21])), reading([1], [2], [11, 10], [20, 21]), 5); expect(picks(d, 'blue')).toEqual([11, 10]);
  });
  it('refuses a pick that is already banned', () => { expect(new Tracker(1).update(start(), reading([1], [], [1]))!.slots).toEqual([1]); });
  it('starts by itself in Mythic and changes the mode when the bans say so', () => {
    const t = new Tracker(1); expect(t.update(null, reading([1]))).toBe(null); let d = t.update(null, reading([1, 2]))!; expect(d.mode).toBe('mythic');
    d = feed(t, d, reading([1, 2, 3], [4, 5, 6])); expect(d.mode).toBe('mythic'); d = feed(t, d, reading([1, 2, 3], [4, 5, 6], [7])); expect(d.mode).toBe('epic'); expect(picks(d, 'blue')).toEqual([7]);
    expect(feed(new Tracker(1), start(), reading([1, 2, 3, 8, 9], [4, 5, 6])).mode).toBe('mythic');
  });
  it('works out who picks first, and one unread hero does not flip it', () => {
    const t = new Tracker(1), b: Four = [[1, 2, 3], [4, 5, 6]]; let d = feed(t, start(), reading(...b, [], [20])); expect(d.mySide).toBe('red');
    d = feed(t, d, reading(...b, [10, 11], [20])); d = feed(t, d, reading(...b, [10, 11], [20, 21, 22])); d = feed(t, d, reading(...b, [10, null], [20, 21, 22])); d = feed(t, d, reading(...b, [10, 11, 12], [20, 21, 22, 23]));
    expect(d.mySide).toBe('red'); expect(picks(d, 'red')).toEqual([10, 11, 12]); expect(chosen(d, 'red', 'ban').map((x) => x.hero)).toEqual([1, 2, 3]);
    t.sideFixed = true; d = swapSide(d); expect(feed(t, d, reading(...b, [10, 11, 12], [20, 21, 22, 23])).mySide).toBe('blue'); expect(picks(d, 'blue')).toEqual([10, 11, 12]);
  });
  it('starts a new draft for the next match, but not for one misread ban', () => {
    const t = new Tracker(1); const a = feed(t, null, reading([1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 15], [16, 17, 18, 19, 20])); expect(isDone(a)).toBe(true);
    expect(feed(t, a, reading([1, 99], [6])).id).toBe(a.id); const b = feed(t, a, reading([30, 31], [32])); expect(b.id).not.toBe(a.id); expect(b.slots).toEqual([30, 31, 32]);
  });
  it('leaves practice drafts alone', () => { const d = newDraft('epic', 'blue', true); expect(feed(new Tracker(1), d, reading([1, 2], [3, 4]))).toBe(d); });
});

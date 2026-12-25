import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bundle } from '../src/types';
import { choose, chosen, current, isDone, newDraft, picks, stepsOf, type Draft } from '../src/engine/draft';
import { readNames, readScreen, type Memo, type Names, type Reading, type Refs } from '../src/live/layout';
import { refsFrom } from '../src/live/sheet';
import { makeRef, matchAt, matchName, matchPick, sample, sure, sureName, surePick, type Pixels, type Ref } from '../src/live/match';
import { Tracker, swapSide } from '../src/live/track';
import { readMates, type Mates } from '../src/live/team';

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

const refsAll = async (): Promise<Refs> => refsFrom(await px(sharp('src/live/reader.webp')), data.heroes.map((h) => h.id));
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

describe('requests, turns and the loading screen', { timeout: 40_000 }, () => {
  const load = (f: string) => px(sharp(`test/fixtures/${f}.webp`)), no = [false, false, false, false, false], last = [false, false, false, false, true];
  it('sees which enemy slot is open and lit', async () => {
    const all = await refsAll(), r = readScreen(await load('legend-full'), all); expect([r.enemy.empty, r.enemy.active, r.mine.locked]).toEqual([last, last, 5]);
    const c = readScreen(await load('legend-skins'), all); expect([c.enemy.empty, c.enemy.active, c.mine.locked]).toEqual([no, no, 5]);
  });
  // Two of our players have locked in and two only ask for a hero. The app's own window hides the enemy.
  it('tells locked heroes from heroes that were only asked for', async () => {
    const all = await refsAll(); for (const h of [719, 640]) for (const quality of [90, 70]) {
      const r = readScreen(await px(sharp(await sharp('test/fixtures/legend-request.webp').resize({ height: h }).jpeg({ quality }).toBuffer())), all);
      expect(names(r).mine.picks, `${h}px q${quality}`).toEqual(['Alice', 'Hylos', null, null, null]); expect([r.mine.locked, r.mine.empty, r.enemy.active]).toEqual([2, [false, false, true, true, true], [false, true, false, false, false]]);
    }
    const t = new Tracker(), r = readScreen(await load('legend-request'), all); let d = t.update(null, r); for (let i = 0; i < 4; i++) d = t.update(d, r); expect([d!.mySide, t.sideKnown, picks(d!, 'red').length, picks(d!, 'blue').length]).toEqual(['red', true, 2, 0]);
  });
  // Our last player is choosing. The enemy has all five heroes, and our team missed its last ban.
  it('keeps the draft open while our last player is still choosing', async () => {
    const all = await refsAll(); let r!: Reading; for (const h of [719, 640]) for (const quality of [90, 70]) {
      r = readScreen(await px(sharp(await sharp('test/fixtures/legend-turn.webp').resize({ height: h }).jpeg({ quality }).toBuffer())), all);
      expect(names(r)).toEqual({ mine: { bans: ['Eudora', 'Obsidia', 'Sun', null, null], picks: ['Miya', 'Lylia', 'Saber', 'Edith', null] }, enemy: { bans: ['Hirara', 'Belerick', 'Gloo', 'Gusion', null], picks: ['Nana', 'Hayabusa', 'Uranus', 'Hanabi', 'Kaja'] } });
      expect([r.mine.active, r.mine.empty, r.mine.locked, r.enemy.active, r.enemy.locked], `${h}px q${quality}`).toEqual([last, last, 4, no, 5]);
    }
    const t = new Tracker(); let d = t.update(null, r); for (let i = 0; i < 4; i++) d = t.update(d, r); const b = d!;
    expect([b.mode, b.mySide, isDone(b), picks(b, 'red').length, picks(b, 'blue').length]).toEqual(['legend', 'red', false, 4, 5]); expect(current(b)).toMatchObject({ side: 'red', kind: 'pick', n: 5 });
  });
  it('adds an asked hero the moment it is locked, and never by its picture alone', async () => {
    const all = await refsAll(), memo: Memo = new Map(), file = 'test/fixtures/legend-request.webp', k = 719 / 899, y = Math.round(398 * k), h = Math.round(92 * k), left = Math.round(150 * k), width = Math.round(120 * k);
    const bright = await sharp(file).extract({ left, top: y, width, height: h }).linear(1.75, -5).png().toBuffer(), panel = (c: string) => ({ input: { create: { width: Math.round(84 * k), height: h, channels: 3 as const, background: c } }, left: 0, top: y });
    expect(names(readScreen(await load('legend-request'), all, memo)).mine.picks[2]).toBe(null);
    expect(names(readScreen(await px(sharp(await sharp(file).composite([{ input: bright, left, top: y }, panel('#142c53')]).png().toBuffer())), all, memo)).mine.picks).toEqual(['Alice', 'Hylos', 'Suyou', null, null]);
    expect(names(readScreen(await px(sharp(await sharp(file).composite([panel('#111416')]).png().toBuffer())), all)).mine.picks).toEqual(['Alice', 'Hylos', null, null, null]);
  });
  it('tells a hero that left its slot from a slot behind another window', async () => {
    const all = await refsAll(), memo: Memo = new Map(); readScreen(await load('legend-full'), all, memo);
    const skins = readScreen(await load('legend-skins'), all, new Map(memo)); expect(skins.mine.changed).toEqual([true, true, true, true, true]);
    const covered = readScreen(await load('legend-covered'), all, new Map(memo)); expect(covered.enemy.picks.slice(0, 3)).toEqual([null, null, null]); expect(covered.enemy.changed).toEqual(no); expect(covered.enemy.hidden).toEqual([true, true, true, false, false]); expect(covered.mine.changed).toEqual(no);
  });
  it('reads the names on the loading screen, and only there', async () => {
    const all = await refsAll(), n = (x: Names | null) => x && [...x.top, ...x.bottom].map((i) => (i ? data.heroes.find((h) => h.id === i)!.name : null));
    for (const h of [719, 640]) for (const quality of [90, 70]) expect(n(readNames(await px(sharp(await sharp('test/fixtures/loading.webp').resize({ height: h }).jpeg({ quality }).toBuffer())), all)), `${h}px q${quality}`).toEqual(['Belerick', 'Novaria', 'Lukas', 'Hanabi', 'Alpha', 'Sora', 'Dori', 'Tigreal', null, null]);
    for (const f of ['legend-full', 'legend-covered', 'legend-skins']) expect(readNames(await load(f), all)).toBe(null);
  });
  it('never mixes up two printed names', async () => {
    const { names: list } = await refsAll(), wrong: string[] = [];
    for (const h of list) { const w = 156, rgb = new Float32Array(w * 28 * 3).fill(60); for (let y = 0; y < h.h; y++) for (let x = 0; x < h.w; x++) for (let c = 0; c < 3; c++) rgb[((y + 3) * w + x + 3) * 3 + c] = 60 + h.patch[y * h.w + x]! * 1500; const m = matchName({ w, h: 28, rgb, cw: 0, ch: 0, grey: rgb }, list); if (!sureName(m) || m.id !== h.id) wrong.push(`${data.heroes.find((x) => x.id === h.id)!.name} ${m?.score} ${m?.margin}`); }
    expect(wrong).toEqual([]);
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

  // ----- what the player reported: a team mate asked for one hero and then took another -----
type Marks = { empty?: number[]; lit?: number[]; locked?: number; waiting?: number[]; gone?: number[] };
  const at = (list: number[] = []) => [1, 2, 3, 4, 5].map((n) => list.includes(n));
  const marked = (four: Four, { empty, lit, locked, waiting, gone }: Marks): Reading => { const r = reading(...four); r.enemy.empty = at(empty); r.enemy.active = at(lit); r.mine.empty = at(waiting); r.mine.changed = at(gone); r.enemy.changed = at(); if (locked !== undefined) r.mine.locked = locked; return r; };
  const B: [number[], number[]] = [[1, 2, 3, 4], [5, 6, 7, 8]], ALL = [1, 2, 3, 4, 5];
  it('knows who went first from our own locks while the enemy picks', () => {
    for (const [locked, side] of [[1, 'blue'], [2, 'red'], [3, 'blue'], [4, 'red'], [5, 'blue']] as const) { const t = new Tracker(1); expect(feed(t, null, marked([...B, ALL.slice(0, locked).map((x) => x + 20)], { lit: [2], locked }), 4).mySide, `${locked}`).toBe(side); expect(t.sideKnown).toBe(true); }
    // Lit slots during the bans, before anyone has picked, say nothing.
    const t = new Tracker(1); feed(t, null, marked([...B], { lit: [1, 2], locked: 0 }), 4); expect(t.sideKnown).toBe(false);
    // Our locks beat a wrong guess from counting an enemy side that is half hidden.
    const u = new Tracker(1); let d = feed(u, null, reading(...B, [21, 22], [31]), 4); expect(d.mySide).toBe('red'); d = feed(u, d, marked([...B, [21, 22, 23], [31]], { lit: [3], locked: 3 }), 4); expect(d.mySide).toBe('blue'); expect(picks(d, 'blue')).toEqual([21, 22, 23]);
  });
  it('knows who went first from the enemy count while our team picks', () => {
    for (const [n, side] of [[1, 'red'], [2, 'blue'], [3, 'red'], [4, 'blue'], [5, 'red']] as const) { const r = marked([...B, [], ALL.slice(0, n).map((x) => x + 30)], {}); r.mine.active = at([5]); r.enemy.locked = n; expect(feed(new Tracker(1), null, r, 4).mySide, `${n}`).toBe(side); }
  });
  it('is not fooled by the short moment between two turns', () => {
    // We are red. The enemy is already lit while our second lock is still fading in.
    const t = new Tracker(1), foe = [31, 32, 33, 34, 35]; let d: Draft | null = null; const turn = (locked: number, n: number) => { d = feed(t, d, marked([...B, [21, 22, 23, 24].slice(0, locked), foe.slice(0, locked)], { lit: [5], locked }), n); };
    turn(1, 3); turn(2, 12); expect(d!.mySide).toBe('red'); turn(3, 3); turn(4, 12); expect(d!.mySide).toBe('red');
    const r = marked([...B, [21, 22, 23, 24], foe], {}); r.mine.active = at([5]); r.enemy.locked = 5; d = feed(t, d, r, 4); expect([d.mySide, isDone(d)]).toEqual(['red', false]);
  });
  it('is never complete while one of our own picks is open, whatever the side', () => {
    const t = new Tracker(1), four = [21, 22, 23, 24], foe = [31, 32, 33, 34, 35]; t.update(null, reading(...B)); let d = feed(t, null, reading(...B), 2); t.sideFixed = true; d = feed(t, { ...d, mySide: 'blue' }, reading(...B, four, foe), 4);
    expect([d.mySide, d.slots.length, isDone(d)]).toEqual(['blue', 18, false]); expect(current(d)).toMatchObject({ side: 'blue', kind: 'pick', n: 5 });
    const by = choose(d, 25); expect([isDone(by), picks(by, 'blue')]).toEqual([true, [...four, 25]]); d = feed(t, d, reading(...B, [...four, 25], foe), 4); expect(isDone(d)).toBe(true);
  });
  it('finds the mode when one team missed its last ban', () => { expect(feed(new Tracker(1), null, reading([1, 2, 3, null], [5, 6, 7, 8], [10], [20])).mode).toBe('legend'); });
  it('takes back a hero whose slot turns out not to be locked', () => {
    const t = new Tracker(1); let d = feed(t, null, reading(...B, [10, 11, 12], [20, 21]), 4); d = feed(t, d, marked([...B, [10, 11, null], [20, 21]], { waiting: [3, 4, 5] }), 5); expect(picks(d, 'blue')).toEqual([10, 11]);
  });
  it('opens the slot again when the asked hero is gone and the new one cannot be named', () => {
    const t = new Tracker(1), open = { empty: [5] }; let d = feed(t, null, marked([...B, [10, 11, 12, 13, 14], [20, 21, 22, 23]], open), 5); expect(picks(d, 'blue')).toEqual([10, 11, 12, 13, 14]);
    const after = marked([...B, [null, 11, 12, 13, 14], [20, 21, 22, 23]], { ...open, gone: [1] }); d = feed(t, d, after, 2); expect(picks(d, 'blue')).toHaveLength(5); d = feed(t, d, after, 4); expect(picks(d, 'blue')).toEqual([11, 12, 13, 14]);
  });
  it('keeps every hero when skins appear after the last pick', () => {
    const t = new Tracker(1); let d = feed(t, null, reading(...B, [10, 11, 12, 13, 14], [20, 21, 22, 23, 24]), 5); d = feed(t, d, marked([...B, [null, null, null, null, null], [20, 21, 22, 23, 24]], { gone: ALL }), 9); expect(picks(d, 'blue')).toEqual([10, 11, 12, 13, 14]);
  });
  it('corrects the line-up from the loading screen', () => {
    const t = new Tracker(1); let d = feed(t, null, marked([...B, [10, 11, null, 13, 14], [20, 21, 22, 23]], { empty: [5] }), 5); expect(t.wantsNames(d)).toBe(true); expect(t.wantsNames(d, Date.now() + 5 * 60_000)).toBe(false);
    const names: Names = { top: [11, 15, 16, 13, 14], bottom: [23, 20, 21, null, null] }; expect(t.confirm(d, names)).toBe(d); d = t.confirm(d, names);
    expect(chosen(d, 'blue', 'pick').map((x) => x.hero)).toEqual([16, 11, 15, 13, 14]); expect(picks(d, 'red')).toEqual([20, 21, 22, 23]); expect(t.final).toBe(true); expect(t.wantsNames(d)).toBe(true);
    const full: Names = { top: [24, 20, 21, 22, 23], bottom: [11, 15, 16, 13, 14] }; t.confirm(d, full); d = t.confirm(d, full); expect(picks(d, 'red')).toEqual([20, 21, 22, 23, 24]); expect(isDone(d)).toBe(true); expect(t.wantsNames(d)).toBe(false);
  });
  it('trusts a printed name over a misread ban', () => {
    const t = new Tracker(1); let d = feed(t, null, reading(...B, [10, 11, 12], [20, 21]), 5); const n: Names = { top: [10, 11, 3, 13, 14], bottom: [20, 21, 22, 23, 24] }; t.confirm(d, n); d = t.confirm(d, n);
    expect(picks(d, 'blue').sort()).toEqual([10, 11, 13, 14, 3]); expect(chosen(d, 'blue', 'ban').map((x) => x.hero)).toEqual([1, 2, 0, 4]);
  });
  it('does not touch the draft when the loading screen belongs to another match', () => { const t = new Tracker(1), d = feed(t, null, reading(...B, [10, 11], [20, 21]), 5), n: Names = { top: [30, 31, 32, 33, 34], bottom: [35, 36, 37, 38, 39] }; t.confirm(d, n); expect(t.confirm(d, n)).toBe(d); });
});

describe('our own team', { timeout: 40_000 }, () => {
  const refsAll = async () => refsFrom(await px(sharp('src/live/reader.webp')), data.heroes.map((h) => h.id)), nm = (id: number) => data.heroes.find((h) => h.id === id)!.name, id = (n: string) => data.heroes.find((h) => h.name === n)!.id;
  const none = (): Reading => ({ mine: { bans: [], picks: [] }, enemy: { bans: [], picks: [] } });
  const POOLS = [['Cecilion', 'Lunox', 'Xavier'], ['Kalea', 'Hylos', 'Kaja'], ['Aldous', 'Benedetta', 'Dyrroth'], ['Leomord', 'Lukas', 'Suyou'], ['Lesley']];
  it('reads lanes, often played heroes and our own row at several sizes', async () => {
    const all = await refsAll();
    for (const [h, quality] of [[719, 75], [640, 70], [1080, 80]] as const) {
      const m = readMates(await px(sharp(await sharp('test/fixtures/legend-pools.webp').resize({ height: h }).jpeg({ quality }).toBuffer())), all.heads, false);
      expect(m?.lanes).toEqual(['mid', 'roam', 'exp', 'jungle', 'gold']); expect(m?.heroes.map((x) => x.map(nm))).toEqual(POOLS); expect(m?.me).toBe(1);
    }
  });
  it('sees no team on other screens', async () => {
    const all = await refsAll();
    for (const f of ['loading', 'legend-full', 'legend-skins']) expect(readMates(await px(sharp(`test/fixtures/${f}.webp`)), all.heads, false)).toBe(null);
  });
  const mates = (over: Partial<Mates> = {}): Mates => ({ lanes: ['mid', 'roam', 'exp', 'jungle', 'gold'], heroes: POOLS.map((p) => p.map(id)), open: [true, true, true, true, true], me: 1, ...over });
  it('opens the draft from the team, keeps pools after a pick and sets the lane of each pick', () => {
    const t = new Tracker(); let d: Draft | null = null; const see = (r: Reading) => { for (let i = 0; i < 4; i++) d = t.update(d, r); return d!; };
    const first = see({ ...none(), mates: mates() }); expect(first.team?.[0]).toEqual({ lane: 'mid', heroes: POOLS[0]!.map(id) }); expect(first.me).toBe(1);
    const next = see({ mine: { bans: [], picks: [id('Alice')] }, enemy: { bans: [], picks: [] }, mates: mates({ lanes: [null, 'roam', 'exp', 'jungle', 'gold'], heroes: [[], ...POOLS.slice(1).map((p) => p.map(id))], open: [false, true, true, true, true] }) });
    expect(next.id).toBe(first.id); expect(next.team?.[0]?.heroes).toHaveLength(3); expect(next.lanes[id('Alice')]).toBe('mid');
    // A new team without heroes after a finished draft is a new match.
    const full: Draft = { ...next, slots: stepsFor(next) }; d = full; expect(see({ ...none(), mates: mates() }).id).not.toBe(full.id);
  });
  const stepsFor = (d: Draft) => stepsOf(d).map((s, i) => (s.kind === 'ban' ? 0 : data.heroes[i]!.id));
  it('keeps a lane that was chosen by hand', () => {
    const t = new Tracker(); let d: Draft | null = null; const a = id('Alice'), r: Reading = { mine: { bans: [], picks: [a] }, enemy: { bans: [], picks: [] }, mates: mates() };
    for (let i = 0; i < 4; i++) d = t.update(d, r); expect(d!.lanes[a]).toBe('mid'); d = { ...d!, lanes: { [a]: 'exp' } }; for (let i = 0; i < 4; i++) d = t.update(d, r); expect(d!.lanes[a]).toBe('exp');
  });
});

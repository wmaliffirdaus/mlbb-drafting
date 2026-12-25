import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { validate } from '../scripts/validate.mjs';
// @ts-expect-error plain JS module
import { extractMechanics } from '../scripts/mechanics.mjs';
import type { Bundle } from '../src/types';
import { Context } from '../src/engine/context';
import { MODES, alsoBanning, assignLanes, banGroup, blocked, choose, chosen, current, isDone, modeOf, stepsOf, newDraft, picks, replace, seenBy, undo, withPick, type Draft } from '../src/engine/draft';
import { edge, matchups, partners } from '../src/engine/matchup';
import { metaTable, priorityBans, priorityPicks, underrated } from '../src/engine/meta';
import { autoMove, avoid, suggestBans, suggestPicks } from '../src/engine/recommend';
import { I, adapted, buildsFor, counterItems, setupsFor } from '../src/engine/builds';
import { METRICS, analyseTeam } from '../src/engine/analysis';
import { trackRecord } from '../src/engine/record';
import { EVEN, percent, stageReport, stageSummary } from '../src/engine/stages';
import { bestPicks, whole, winChance, winWith } from '../src/engine/winrate';
import { matchPlan, opener } from '../src/engine/plan';
import { habit, reviewMatch, valid, type Review } from '../src/engine/review';
import { bestSquads } from '../src/engine/squad';

const data = JSON.parse(readFileSync('public/data/mlbb.json', 'utf8')) as Bundle;
const c = new Context(data);
const id = (n: string) => data.heroes.find((h) => h.name === n)!.id;
const play = (d: Draft, names: string[]) => names.reduce((x, n) => choose(x, n === '-' ? 0 : id(n)), d);
const auto = (mode: Draft['mode'], seed = 1) => { let d = newDraft(mode, 'blue', true); let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; while (!isDone(d)) { const st = current(d)!; d = choose(d, autoMove(c, d, st.side, st.kind, 'mythic', rnd)); } return d; };

describe('data', () => {
  it('passes validation', () => expect(validate(data)).toEqual([]));
  it('is rejected when a win rate is impossible', () => { const b = structuredClone(data); b.stats.all[1] = [1.4, 0, 0]; expect(validate(b).join()).toContain('out of range'); });
  it('is rejected when matchup direction is unclear', () => { const b = structuredClone(data); b.meta.checks.signAgreement = 0.2; expect(validate(b).join()).toContain('direction'); });
  it('uses a stats window that starts after the patch', () => expect(data.meta.windowDays === 1 || Date.parse(data.meta.updatedAt) - data.meta.windowDays * 864e5 >= data.meta.patch.date).toBe(true));
  it('has a local file for every image', () => { for (const x of [...data.heroes, ...Object.values(data.items), ...Object.values(data.talents), ...Object.values(data.spells), ...Object.values(data.emblems)]) expect(existsSync(`public/img/${x.img}`), x.name).toBe(true); });
});

describe('skill text reader', () => {
  const read = (desc: string) => Object.keys(extractMechanics('Test', [{ name: 'S', desc }]).tags);
  it('ignores control that happens to the hero', () => expect(read('This skill can only be interrupted by Suppression. If he is stunned, it ends.')).toEqual([]));
  it('reads past decimal points', () => expect(read('Recovers 200 (+1.1 Total Magic Power) HP for the target allied hero.')).toContain('teamheal'));
  it('finds anti-dash effects', () => expect(read('Enemies in the field are slowed and cannot use movement skills.')).toContain('antidash'));
});

describe('draft', () => {
  it.each([['epic', 3, 16], ['legend', 4, 18], ['mythic', 5, 20], ['tournament', 5, 20]] as const)('%s has the right number of bans and turns', (m, bans, total) => {
    const s = modeOf(m).steps; expect(s.length).toBe(total);
    for (const side of ['blue', 'red']) { expect(s.filter((x) => x.kind === 'ban' && x.side === side).length).toBe(bans); expect(s.filter((x) => x.kind === 'pick' && x.side === side).length).toBe(5); }
  });
  it('picks in 1-2-2-2-2-1 order when ranked', () => expect(modeOf('mythic').steps.filter((s) => s.kind === 'pick').map((s) => s.side[0]).join('')).toBe('brrbbrrbbr'));
  it.each([['mythic', 'bbrrbbrrbr', [2, 1, 2, 1, 2, 1, 2, 1, 1, 1]], ['legend', 'bbrrbbrr', [2, 1, 2, 1, 2, 1, 2, 1]], ['epic', 'bbrrbr', [2, 1, 2, 1, 1, 1]]] as const)('bans two at a time in %s', (m, order, sizes) => {
    let d = newDraft(m, 'blue', false); expect(modeOf(m).steps.filter((s) => s.kind === 'ban').map((s) => s.side[0]).join('')).toBe(order);
    expect(sizes.map(() => { const n = banGroup(d); d = choose(d, 0); return n; })).toEqual(sizes); expect(banGroup(d)).toBe(1);
  });
  it('lets both ranked teams ban the same hero, but nobody pick it', () => {
    let d = play(newDraft('epic', 'blue', false), ['Marcel', 'Dori', 'Marcel']); expect(() => play(d, ['Marcel'])).toThrow(); d = play(d, ['-']);
    expect(() => play(d, ['Marcel']), 'already revealed in round 1').toThrow(); d = play(d, ['-', '-']);
    expect(blocked(d, current(d)!).has(id('Marcel'))).toBe(true); expect(() => play(d, ['Marcel'])).toThrow();
    expect(() => play(newDraft('tournament', 'blue', false), ['Marcel', 'Marcel'])).toThrow();
  });
  it('runs ranked bans in blind rounds, own team entered first', () => {
    const red = newDraft('mythic', 'red', false); expect(stepsOf(red).map((s) => s.side[0]).join('')).toBe('rrbbrrbbrb' + 'brrbbrrbbr'); expect(alsoBanning(red)).toEqual([2, 3]);
    const d = play(newDraft('mythic', 'blue', false), ['Marcel', 'Diggie']); expect(alsoBanning(d)).toEqual([]); expect(seenBy(d).slots).toEqual([0, 0]);
    expect(suggestBans(c, seenBy(d), 'red', 'mythic', 5).map((s) => s.id)).toContain(id('Marcel'));
    const next = play(d, ['Marcel', 'Kalea']); expect(seenBy(next).slots).toEqual(next.slots);
  });
  it('keeps the old ban order for drafts saved before the change', () => {
    const { order, ...old } = play(newDraft('mythic', 'blue', false), ['Marcel', 'Dori']); expect(order).toBe(3);
    expect(chosen(old, 'red', 'ban')[0]!.hero).toBe(id('Dori')); expect(stepsOf(old).slice(0, 4).map((s) => s.side[0]).join('')).toBe('brbr');
  });
  it('splits the tournament draft into two phases', () => expect(modeOf('tournament').steps.map((s) => s.side[0] + s.kind[0]).join(' ')).toBe('bb rb bb rb bb rb bp rp rp bp bp rp rb bb rb bb rp bp bp rp'));
  it('blocks duplicates, allows a skipped ban, blocks a skipped pick', () => {
    let d = play(newDraft('epic', 'blue', false), ['Marcel']);
    expect(() => choose(d, id('Marcel'))).toThrow(); d = play(d, ['-', '-', '-', '-', '-']); expect(() => choose(d, 0)).toThrow();
  });
  it('undoes and edits', () => {
    const d = play(newDraft('epic', 'blue', false), ['Marcel', 'Dori']);
    expect(undo(d).slots).toEqual([id('Marcel')]); expect(replace(d, 0, id('Fanny')).slots).toEqual([id('Fanny'), id('Dori')]);
    expect(() => replace(d, 0, id('Dori'))).toThrow(); expect(() => replace(d, 5, id('Ling'))).toThrow();
  });
  it('finds lanes for a normal team and flags a double jungler', () => {
    expect(assignLanes(c, ['Khufra', 'Fanny', 'Pharsa', 'Miya', 'Ruby'].map(id)).offRole).toEqual([]);
    expect(assignLanes(c, ['Fanny', 'Ling'].map(id)).offRole.length).toBe(1);
    expect(assignLanes(c, [id('Fanny')], { [id('Fanny')]: 'mid' }).lanes.get(id('Fanny'))).toBe('mid');
  });
});

describe('matchups', () => {
  it('gives every hero good and bad opponents with a reason', () => { for (const h of data.heroes) { const m = matchups(c, h.id); expect(m.good.length, h.name).toBeGreaterThanOrEqual(3); expect(m.bad.length, h.name).toBeGreaterThanOrEqual(3); for (const e of [...m.good, ...m.bad]) expect(e.reasons.length).toBeGreaterThan(0); } });
  it('is symmetric', () => { for (const a of data.heroes.slice(0, 30)) for (const b of data.heroes.slice(40, 70)) expect(edge(c, a.id, b.id).points).toBeCloseTo(-edge(c, b.id, a.id).points, 1); });
  it('agrees with well-known counters', () => { expect(edge(c, id('Khufra'), id('Wanwan')).points).toBeGreaterThan(1); expect(edge(c, id('Saber'), id('Ling')).points).toBeGreaterThan(1); expect(edge(c, id('Diggie'), id('Khufra')).points).toBeGreaterThan(1); });
  it('finds partners for every hero', () => { for (const h of data.heroes) expect(partners(c, h.id).length, h.name).toBeGreaterThan(0); });
});

describe('meta', () => {
  it('ranks every hero and has all lists', () => { expect(metaTable(c, 'mythic').size).toBe(data.heroes.length); expect(priorityBans(c, 'mythic').length).toBe(10); expect(priorityPicks(c, 'mythic').length).toBeGreaterThan(4); expect(underrated(c, 'mythic').length).toBeGreaterThan(2); });
});

describe('recommendations', () => {
  const d = play(newDraft('epic', 'blue', false), ['-', '-', '-', '-', '-', '-', 'Khufra', 'Ling', 'Estes', 'Pharsa', 'Ruby', 'Fanny'].slice(0, 9));
  it('never suggests a taken hero and always explains', () => { for (const s of [...suggestPicks(c, d, 'blue', 'mythic'), ...suggestBans(c, d, 'blue', 'mythic')]) { expect(d.slots).not.toContain(s.id); expect(s.reasons.length).toBeGreaterThan(0); } });
  it('fills open lanes', () => { const t = play(newDraft('epic', 'blue', false), ['-', '-', '-', '-', '-', '-', 'Khufra', 'Ling', 'Estes', 'Pharsa', 'Ruby', 'Miya', 'Masha', 'Fanny']); for (const s of suggestPicks(c, t, 'blue', 'mythic', 5)) expect(c.hero(s.id).lanes).toContain('gold'); });
  it('warns against heroes the enemy handles', () => { for (const s of avoid(c, d, 'blue', 'mythic')) expect(s.score).toBeLessThan(0); });
  it('completes every mode by itself with five lanes covered', () => { for (const m of MODES) for (const seed of [3, 77]) { const x = auto(m.id, seed); expect(new Set(x.slots).size).toBe(x.slots.length); for (const s of ['blue', 'red'] as const) { expect(picks(x, s).length).toBe(5); expect(assignLanes(c, picks(x, s)).offRole).toEqual([]); } } });
});

describe('win estimate', () => {
  const skip = ['-', '-', '-', '-', '-', '-']; const mid = play(newDraft('epic', 'blue', false), [...skip, 'Khufra', 'Ling', 'Estes']);
  it('stays in range and adds up to 100 after every ban and pick', () => { for (const m of MODES) { const full = auto(m.id, 11); for (let i = 0; i <= full.slots.length; i++) { const w = winChance(c, { ...full, slots: full.slots.slice(0, i) }, 'mythic'); expect(w.blue).toBeGreaterThanOrEqual(0.25); expect(w.blue).toBeLessThanOrEqual(0.75); expect(whole(w).blue + whole(w).red).toBe(100); } } });
  it('starts close to even', () => expect(Math.abs(winChance(c, newDraft('mythic', 'blue', false), 'mythic').blue - 0.5)).toBeLessThan(0.04));
  it('flips when the teams swap sides', () => { const a = auto('mythic', 11), b = { ...a, slots: a.slots.slice(0, 10) }; let x = b; const q = { blue: picks(a, 'red'), red: picks(a, 'blue') }; while (!isDone(x)) x = choose(x, q[current(x)!.side].shift()!); expect(winChance(c, x, 'mythic').blue).toBeCloseTo(winChance(c, a, 'mythic').red, 2); });
  it('moves after a ban and rewards a counter', () => {
    const start = newDraft('epic', 'blue', false); expect(winChance(c, play(start, ['Marcel']), 'mythic').blue).not.toBe(winChance(c, start, 'mythic').blue);
    expect(winWith(c, mid, 'blue', id('Saber'), 'mythic')).toBeGreaterThan(winWith(c, mid, 'blue', id('Fanny'), 'mythic'));
  });
  it('matches the bar once the pick is made', () => expect(winWith(c, mid, 'blue', id('Saber'), 'mythic')).toBeCloseTo(winChance(c, play(mid, ['Saber']), 'mythic').blue, 6));
  it('lists safe picks that are open, fit a lane and are never high risk', () => { for (const dr of [mid, newDraft('mythic', 'red', false)]) for (const s of bestPicks(c, dr, dr.mySide, 'mythic')) { expect(dr.slots).not.toContain(s.id); expect(s.risk).not.toBe('high'); expect(s.reasons.length).toBeGreaterThan(0); expect(assignLanes(c, [...picks(dr, dr.mySide), s.id]).offRole).toEqual([]); } });
  describe('best picks', () => {
    const last = (() => { let d = newDraft('legend', 'red', false); const m = ['Miya', 'Lylia', 'Saber', 'Edith'], f = ['Nana', 'Hayabusa', 'Uranus', 'Hanabi', 'Kaja']; while (d.slots.length < 17) { const s = current(d)!; d = choose(d, s.kind === 'ban' ? 0 : id((s.side === 'red' ? m : f).shift()!)); } return d; })();
    it('puts the highest win chance first, and heroes that lose to this enemy after the others', () => {
      const all = bestPicks(c, last, 'red', 'mythic', 134), firstBad = all.findIndex((x) => x.countered || x.risk === 'high' || !x.fits), good = all.slice(0, firstBad); expect(good.length).toBeGreaterThan(5);
      good.forEach((x, i) => { if (i) expect(x.win).toBeLessThanOrEqual(good[i - 1]!.win); expect(x.against.reduce((a, y) => a + y.points, 0)).toBeGreaterThan(-0.71); });
      // Strong this patch, but behind against all five of these enemies.
      const diggie = all.findIndex((x) => x.id === id('Diggie')); expect(all[diggie]!.countered).toBe(true); expect(diggie).toBeGreaterThanOrEqual(firstBad);
    });
    it('shows the same win chance as the bar, and parts that explain it', () => { for (const x of bestPicks(c, last, 'red', 'mythic')) {
      const after = winChance(c, withPick(last, 'red', x.id), 'mythic'); expect(x.win).toBeCloseTo(after.red, 6); expect(x.against.map((a) => a.id).sort()).toEqual(picks(last, 'blue').sort());
      const before = winChance(c, last, 'mythic'); expect(x.parts.counter).toBeCloseTo(before.factors.matchups - after.factors.matchups, 1); expect(x.parts.synergy).toBeCloseTo(before.factors.synergy - after.factors.synergy, 1); expect(x.parts.heroes).toBeCloseTo(before.factors.heroes - after.factors.heroes, 6); } });
    it('changes when the enemy changes', () => { const top = (foe: string) => bestPicks(c, replace(last, 8, id(foe)), 'red', 'mythic', 134).find((x) => x.id === id('Marcel'))!.parts.counter; expect(top('Nana')).not.toBeCloseTo(top('Fanny'), 2); });
  });
});

describe('track record', () => {
  it('compares results with estimates and ignores drafts without both', () => {
    const t = trackRecord([{ result: 'won', estimate: 0.6 }, { result: 'lost', estimate: 0.56 }, { result: 'won', estimate: 0.4 }, { result: 'lost', estimate: 0.5 }, { estimate: 0.7 }, { result: 'won' }]);
    expect(t).toMatchObject({ played: 4, won: 2, ahead: { played: 2, won: 1 }, behind: { played: 1, won: 1 } }); expect(t.expected).toBeCloseTo(0.515, 6);
    expect(trackRecord([]).played).toBe(0);
  });
});

describe('builds', () => {
  it('completes six slots for every hero and lane', () => { for (const h of data.heroes) for (const l of h.lanes) for (const b of buildsFor(c, h.id, l)) { const all = [b.boots, ...b.core, ...b.fill]; expect(all.length, h.name).toBe(6); expect(new Set(all).size, h.name).toBe(6); for (const i of all) expect(data.items[i], `${h.name} ${i}`).toBeTruthy(); expect(setupsFor(c, h.id, l).length).toBeGreaterThan(0); } });
  it('offers an alternative for almost every hero', () => expect(data.heroes.filter((h) => buildsFor(c, h.id).length > 1).length).toBeGreaterThan(data.heroes.length * 0.95));
  it('still matches what the items do in this patch', () => {
    const fx = (i: number) => data.items[i]!.effect;
    for (const i of [I.halberd, I.glowing, I.dominance]) expect(fx(i)).toMatch(/HP Regen.*60%/);
    expect(fx(I.athena)).toMatch(/Magic Damage taken by 25%/); expect(fx(I.cuirass)).toMatch(/Physical Damage by 6%.*3 times/s);
    expect(fx(I.wind)).toMatch(/Immune to all Physical/); expect(fx(I.crown)).toMatch(/immune to all damage/); expect(fx(I.immortality)).toMatch(/Resurrect/);
    expect(fx(I.tough)).toMatch(/reduced by 25%/); expect(fx(I.chastise)).toMatch(/Attack Speed.*75%/); for (const i of [I.malefic, I.maleficGun]) expect(fx(i)).toMatch(/Penetration/); expect(data.items[I.glaive]!.attrs).toMatch(/Magic Penetration/);
  });
  it('buys healing reduction against healers', () => { const b = buildsFor(c, id('Miya'))[0]!; const foe = ['Estes', 'Uranus', 'Ruby', 'Alice', 'Karrie'].map(id); expect(counterItems(c, b, foe).map((x) => x.item)).toContain(I.halberd); const a = adapted(c, b, foe); expect([a.boots, ...a.core, ...a.fill].length).toBe(6); });
});

describe('analysis', () => {
  it('stays in range and explains the rating', () => { for (const m of MODES) for (const s of [5, 9, 21]) { const d = auto(m.id, s); for (const side of ['blue', 'red'] as const) { const r = analyseTeam(c, d, side, 'mythic'); for (const k of METRICS) expect(r.metrics[k]).toBeGreaterThanOrEqual(0); expect(r.rating).toBe(Math.max(5, Math.min(95, 50 + r.parts.reduce((t, p) => t + p.points, 0)))); expect(r.plan.length).toBeGreaterThanOrEqual(3); expect(chosen(d, side, 'pick').length).toBe(5); } } });
  it('works on an empty draft', () => expect(analyseTeam(c, newDraft('epic', 'blue', false), 'blue', 'all').rating).toBeGreaterThan(0));
});

describe('early, mid and late', () => {
  const line = (blue: string[], red: string[]): Draft => { let d = newDraft('epic', 'blue', false); while (!isDone(d)) { const s = current(d)!; d = choose(d, s.kind === 'ban' ? 0 : id((s.side === 'blue' ? blue : red).shift()!)); } return d; };
  const logit = (p: number) => Math.log(p / (1 - p));
  it('has a full curve for every hero', () => { for (const h of data.heroes) expect(h.builds[h.lanes[0]!]?.timeline.map((x) => x[0]), h.name).toEqual([10, 12, 14, 16, 18, 20]); });
  it('adds up to 100, stays in range and averages out to the win estimate', () => {
    for (const m of MODES) for (const s of [5, 9, 21, 33]) { const full = auto(m.id, s); for (const n of [0, 8, full.slots.length - 3, full.slots.length]) {
      const d = { ...full, slots: full.slots.slice(0, n) }, r = stageReport(c, d, 'mythic'); expect(r.stages).toHaveLength(3); for (const x of r.stages) { expect(percent(x).blue + percent(x).red).toBe(100); expect(x.blue).toBeGreaterThanOrEqual(0.25); expect(x.blue).toBeLessThanOrEqual(0.75); }
      if (r.stages.every((x) => x.blue > 0.26 && x.blue < 0.74)) expect(r.stages.reduce((a, x) => a + logit(x.blue), 0) / 3).toBeCloseTo(logit(winChance(c, d, 'mythic').blue), 1);
    } }
  });
  it('gives late heroes the late game and early heroes the early game', () => {
    const d = line(['Aldous', 'Fanny', 'Novaria', 'Layla', 'Belerick'], ['Sora', 'Hanabi', 'Lukas', 'Dori', 'Tigreal']), r = stageReport(c, d, 'mythic'), blue = r.stages.map((x) => x.blue); expect(blue[2]!).toBeGreaterThan(blue[0]! + 0.05);
    expect(r.stages[2]!.best.blue).toContain(id('Aldous')); expect(r.stages[0]!.best.red).toContain(id('Hanabi')); expect(r.stages[0]!.best.blue).not.toContain(id('Aldous'));
  });
  it('mirrors when the teams swap', () => { const a = ['Aldous', 'Fanny', 'Novaria', 'Layla', 'Belerick'], b = ['Sora', 'Hanabi', 'Lukas', 'Dori', 'Tigreal'], x = stageReport(c, line([...a], [...b]), 'mythic'), y = stageReport(c, line([...b], [...a]), 'mythic'); x.stages.forEach((s, i) => expect(s.blue).toBeCloseTo(y.stages[i]!.red, 6)); });
  it('never contradicts itself in the summary or the game plan', () => {
    let turns = 0; for (let s = 1; s <= 60; s++) { const d = auto('mythic', s * 7), r = stageReport(c, d, 'mythic'), p = r.stages.map((x) => percent(x).blue - 50), text = stageSummary(r, 'blue'), plan = analyseTeam(c, d, 'blue', 'mythic').plan;
      if (r.turn) { turns++; expect(Math.sign(p[0]!)).toBe(-Math.sign(p[2]!)); expect(r.turn.minute).toBeGreaterThan(10); expect(text).toContain(r.turn.to === 'blue' ? 'Your team takes over' : 'The enemy takes over'); expect(stageSummary(r, 'red')).toContain(r.turn.to === 'red' ? 'Your team takes over' : 'The enemy takes over'); }
      expect(plan.find((x) => x.phase === 'Early')!.text.startsWith('You are the stronger')).toBe(p[0]! > EVEN); expect(plan.find((x) => x.phase === 'Late')!.text.startsWith('Try to finish')).toBe(p[2]! < -EVEN); }
    expect(turns).toBeGreaterThan(0);
  });
});

describe('team line-ups', () => {
  const id = (n: string) => data.heroes.find((h) => h.name === n)!.id;
  const team = ([['mid', 'Cecilion,Lunox,Xavier'], ['roam', 'Kalea,Hylos,Kaja'], ['exp', 'Aldous,Benedetta,Dyrroth'], ['jungle', 'Leomord,Lukas,Suyou'], ['gold', 'Lesley']] as const).map(([lane, h]) => ({ lane, heroes: h.split(',').map(id) }));
  const start = { ...newDraft('legend', 'blue', false), team, me: 1 };
  const at = (kind: 'pick' | 'ban', side: 'blue' | 'red', hero: number, d: Draft): Draft => { const i = stepsOf(d).findIndex((s, k) => s.kind === kind && s.side === side && !d.slots[k]); const slots = Array.from({ length: Math.max(d.slots.length, i + 1) }, (_, k) => d.slots[k] ?? 0); slots[i] = hero; return { ...d, slots }; };
  it('uses each player\'s own heroes in their own lane, best first', () => {
    const s = bestSquads(c, start, 'mythic'); expect(s).toHaveLength(3); expect(s.map((x) => x.win)).toEqual(s.map((x) => x.win).sort((a, b) => b - a));
    for (const x of s) { expect(new Set(x.members.map((m) => m.hero)).size).toBe(5); for (const m of x.members) { expect(team[m.row]!.heroes).toContain(m.hero); expect(m.lane).toBe(team[m.row]!.lane); } }
  });
  it('drops banned heroes, keeps picks and suggests one when a player has none left', () => {
    let d = at('ban', 'red', id('Lesley'), start); d = at('pick', 'blue', id('Alice'), d); d = at('pick', 'red', id('Kalea'), d);
    for (const x of bestSquads(c, d, 'mythic')) { const by = (r: number) => x.members.find((m) => m.row === r)!; expect(by(0)).toMatchObject({ hero: id('Alice'), locked: true }); expect(by(4).own).toBe(false); expect(c.hero(by(4).hero).lanes).toContain('gold'); expect(x.members.map((m) => m.hero)).not.toContain(id('Kalea')); }
  });
  it('says nothing without a team', () => expect(bestSquads(c, newDraft('legend', 'blue', false), 'mythic')).toEqual([]));
});

describe('match plan and review', () => {
  const id = (n: string) => data.heroes.find((h) => h.name === n)!.id;
  const make = (mine: string[], foe: string[], me?: number): Draft => { const d = newDraft('legend', 'blue', false); return { ...d, ...(me === undefined ? {} : { me }), slots: stepsOf(d).map((s) => (s.kind === 'ban' ? 0 : id((s.side === 'blue' ? mine : foe)[s.n - 1]!))) }; };
  const d = make(['Xavier', 'Kalea', 'Aldous', 'Suyou', 'Lesley'], ['Fanny', 'Tigreal', 'Natalia', 'Yve', 'Esmeralda'], 1), kalea = id('Kalea');
  const r = (o: Partial<Review> = {}): Review => ({ hero: kalea, kills: 2, deaths: 3, assists: 8, team: 16, minutes: 15, trouble: [], ...o });
  it('names who to protect, who can ambush and the player\'s own job', () => {
    const p = matchPlan(c, d, 'mythic'); expect(p.protect?.id).toBe(id('Lesley')); expect(p.protect?.text).toContain('Kalea'); expect(p.ambush.map((x) => x.id)).toContain(id('Natalia')); expect(p.you).toMatchObject({ hero: kalea, lane: 'roam' }); expect(p.you!.tips.length).toBeGreaterThan(0);
    expect(matchPlan(c, { ...d, me: undefined }, 'mythic').you).toBe(null);
  });
  it('gives a complete plan for any draft, citing only skills the hero has', () => {
    const all = data.heroes.map((h) => h.id);
    for (let s = 1; s <= 60; s++) {
      const ids = [...all].sort((a, b) => ((a * 7919 * s) % 1009) - ((b * 7919 * s) % 1009)).slice(0, 10), x = { ...newDraft('legend', 'blue', false), me: s % 5, slots: [] as number[] }; let k = 0; x.slots = stepsOf(x).map((t) => (t.kind === 'ban' ? 0 : ids[k++]!));
      const p = matchPlan(c, x, 'mythic'); expect(p.stages).toHaveLength(3); expect(p.fight.length).toBeGreaterThan(0); expect(p.avoid.length).toBeGreaterThan(0); expect(p.you!.tips.length).toBeGreaterThan(0);
      expect(JSON.stringify(p)).not.toMatch(/undefined|NaN|  /);
      for (const a of p.ambush) { const h = c.hero(a.id); expect(picks(x, 'red')).toContain(a.id); expect(h.skills.some((q) => a.text.includes(q.name))).toBe(true); }
      const o = opener(c.hero(ids[0]!)); if (o) expect(c.hero(ids[0]!).skills.find((q) => q.name === o.skill)!.cd).toContain(String(o.cd));
      const all5 = reviewMatch(c, x, 'mythic', { ...r({ hero: p.you!.hero, deaths: 9 }), trouble: ['caught', 'fights', 'lane', 'lead', 'objectives'] }, 'lost'); expect(all5.improve).toHaveLength(3); expect(JSON.stringify(all5)).not.toMatch(/undefined|NaN|  /);
    }
  });
  it('finds what to improve and what went well', () => {
    expect(reviewMatch(c, d, 'mythic', r({ deaths: 9, trouble: ['caught'] }), 'lost').improve[0]).toMatchObject({ title: 'Do not walk alone' });
    expect(reviewMatch(c, d, 'mythic', r({ kills: 0, assists: 3 }), 'lost').improve.map((t) => t.title)).toContain('Join more fights');
    const fine = reviewMatch(c, d, 'mythic', r({ deaths: 1, assists: 11 }), 'won'); expect(fine.improve).toEqual([]); expect(fine.good).toHaveLength(2);
  });
  it('rejects impossible numbers and spots a habit after three reviews', () => {
    expect(valid(r())).toBe(true); expect(valid(r({ assists: 20 }))).toBe(false); expect(valid(r({ minutes: 0 }))).toBe(false); expect(valid(r({ deaths: NaN }))).toBe(false);
    expect(habit([r(), r()])).toBe(null); expect(habit([r({ trouble: ['caught'] }), r({ trouble: ['caught'] }), r()])).toContain('Caught alone');
  });
});

import type { Rank, Reason, Side } from '../types';
import { Context, LANE_NAME, hardCc, has, isDurable, list } from './context';
import { assignLanes, other, picks, picksLeft, taken, type Draft } from './draft';
import { edge, pairing } from './matchup';
import { banValue, metaTable } from './meta';

export interface Suggestion { id: number; score: number; reasons: Reason[] }
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const top = (r: Reason[], n = 3) => [...r].sort((a, b) => b.weight - a.weight).slice(0, n);

/** What a team is still missing. */
export function gaps(c: Context, team: number[]) {
  const hs = team.map((id) => c.hero(id));
  const phys = hs.filter((h) => h.mech.dmg === 'physical').length, mag = hs.filter((h) => h.mech.dmg === 'magic').length;
  return {
    frontline: !hs.some(isDurable),
    control: hs.reduce((n, h) => n + hardCc(h), 0) < team.length,
    magic: team.length >= 2 && mag === 0 && phys >= 2,
    physical: team.length >= 2 && phys === 0 && mag >= 2,
  };
}

export function suggestPicks(c: Context, d: Draft, side: Side, rank: Rank, n = 12): Suggestion[] {
  const mine = picks(d, side), enemy = picks(d, other(side)), gone = taken(d), meta = metaTable(c, rank);
  const before = assignLanes(c, mine, d.lanes), need = gaps(c, mine);
  const enemyToCome = picksLeft(d, other(side));
  return c.data.heroes.filter((h) => !gone.has(h.id)).map((h) => {
    const reasons: Reason[] = []; const m = meta.get(h.id); let score = 0;
    if (m) {
      score += m.score * 1.8;
      if (m.tier === 'S' || m.tier === 'A') reasons.push({ text: `${m.tier}-tier this patch: ${pct(m.win)} win rate, banned in ${pct(m.ban)} of matches.`, basis: 'measured', weight: 0.9 + m.score * 0.4 });
      else if (m.win >= 0.52) reasons.push({ text: `Wins ${pct(m.win)} of matches this patch.`, basis: 'measured', weight: 0.8 });
    }
    for (const e of enemy) {
      const x = edge(c, h.id, e); score += x.points * 0.9;
      if (x.points > 0.8 && x.reasons[0]) reasons.push({ ...x.reasons[0], weight: x.points + 0.6 });
    }
    for (const t of mine) {
      const p = pairing(c, h.id, t); score += p.points * 0.5;
      if (p.points > 0.8 && p.reasons[0]) reasons.push({ ...p.reasons[0], weight: p.points * 0.8 + 0.3 });
    }
    const after = assignLanes(c, [...mine, h.id], d.lanes);
    if (after.offRole.length > before.offRole.length) score -= 9;
    else {
      const lane = after.lanes.get(h.id)!;
      if (mine.length >= 2) reasons.push({ text: `Fills your open ${LANE_NAME[lane]} lane.`, basis: 'official', weight: 0.5 + mine.length * 0.2 });
      if (mine.length === 0 && h.lanes.length > 1) { score += 0.6; reasons.push({ text: `Can play ${list(h.lanes.map((l) => LANE_NAME[l]))}, so an early pick hides your plan.`, basis: 'official', weight: 1 }); }
    }
    if (mine.length >= 2) {
      const add = (points: number, text: string) => { score += points; reasons.push({ text, basis: 'mechanics', weight: points }); };
      if (need.frontline && isDurable(h)) add(1.8, 'Gives your team a front line, which it does not have yet.');
      if (need.control && hardCc(h) >= 2) add(1.3, 'Adds the crowd control your team is short of.');
      if (need.magic && h.mech.dmg === 'magic') add(1.5, 'Adds magic damage, so enemies cannot stack only physical defense.');
      if (need.physical && h.mech.dmg === 'physical') add(1.5, 'Adds physical damage, so enemies cannot stack only magic defense.');
    }
    // With enemy picks still to come, a hero with popular hard counters is a risk.
    if (enemyToCome >= 3) {
      const threats = h.bad.ids.filter((b) => !gone.has(b) && (meta.get(b)?.pick ?? 0) > 0.008).length;
      score -= threats * 0.35;
    }
    return { id: h.id, score, reasons: top(reasons) };
  }).sort((a, b) => b.score - a.score).slice(0, n);
}

export function suggestBans(c: Context, d: Draft, side: Side, rank: Rank, n = 12): Suggestion[] {
  const mine = picks(d, side), enemy = picks(d, other(side)), gone = taken(d), meta = metaTable(c, rank);
  const theirs = assignLanes(c, enemy);
  return c.data.heroes.filter((h) => !gone.has(h.id)).map((h) => {
    const reasons: Reason[] = []; const m = meta.get(h.id); let score = 0;
    if (m) {
      score += banValue(m);
      if (m.ban >= 0.15) reasons.push({ text: `Banned in ${pct(m.ban)} of matches this patch.`, basis: 'measured', weight: 1 + m.ban * 2 });
      reasons.push({ text: m.win >= 0.5 ? `Wins ${pct(m.win)} when left open.` : `Wins only ${pct(m.win)}, so players ban it for more than its win rate.`, basis: 'measured', weight: 0.7 + Math.abs(m.win - 0.5) * 12 });
    }
    for (const t of mine) {
      const x = edge(c, h.id, t); score += x.points * 1.1;
      if (x.points > 0.8 && x.reasons[0]) reasons.push({ ...x.reasons[0], weight: x.points + 1 });
    }
    for (const e of enemy) {
      const p = pairing(c, h.id, e); score += p.points * 0.4;
      if (p.points > 1 && p.reasons[0]) reasons.push({ ...p.reasons[0], weight: p.points * 0.7 });
    }
    if (enemy.length >= 2 && assignLanes(c, [...enemy, h.id]).offRole.length > theirs.offRole.length) score -= 6;
    return { id: h.id, score, reasons: top(reasons) };
  }).sort((a, b) => b.score - a.score).slice(0, n);
}

/** Popular or strong heroes that this enemy line-up handles well. */
export function avoid(c: Context, d: Draft, side: Side, rank: Rank, n = 6): Suggestion[] {
  const enemy = picks(d, other(side)), gone = taken(d), meta = metaTable(c, rank);
  if (!enemy.length) return [];
  return c.data.heroes.filter((h) => !gone.has(h.id) && (meta.get(h.id)?.pick ?? 0) > 0.003).map((h) => {
    const bad = enemy.map((e) => edge(c, h.id, e)); 
    return { id: h.id, score: bad.reduce((t, x) => t + x.points, 0), reasons: top(bad.filter((x) => x.points < -0.6).flatMap((x) => (x.reasons[0] ? [{ ...x.reasons[0], weight: -x.points }] : [])), 2) };
  }).filter((s) => s.score < -1 && s.reasons.length).sort((a, b) => a.score - b.score).slice(0, n);
}

/** The computer's move in practice mode: a strong choice, not always the same one. */
export function autoMove(c: Context, d: Draft, side: Side, kind: 'ban' | 'pick', rank: Rank, random = Math.random): number {
  const s = (kind === 'ban' ? suggestBans : suggestPicks)(c, d, side, rank, 4);
  const w = s.map((_, i) => 1 / (i + 1)); let r = random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < s.length; i++) { r -= w[i]!; if (r <= 0) return s[i]!.id; }
  return s[0]!.id;
}
export { has };

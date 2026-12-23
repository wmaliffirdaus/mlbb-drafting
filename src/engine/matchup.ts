import type { Hero, Reason } from '../types';
import { Context, count, hardCc, has, isBurst, isDurable, isMobile, isSquishy, isSustain, skillFor } from './context';

interface Rule { points: number; test: (a: Hero, b: Hero) => boolean; text: (a: Hero, b: Hero) => string }

/** Why hero a is a problem for hero b, based on what their skills do in the current patch. */
const RULES: Rule[] = [
  { points: 1.6, test: (a, b) => has(a, 'antidash') && isMobile(b), text: (a, b) => `${a.name}'s ${skillFor(a, 'antidash')} punishes ${b.name}'s dashes.` },
  { points: 1.2, test: (a, b) => has(a, 'suppress') && (isMobile(b) || has(b, 'immune')), text: (a, b) => `${a.name}'s ${skillFor(a, 'suppress')} suppresses, which holds even slippery heroes like ${b.name}.` },
  { points: 1.1, test: (a, b) => has(a, 'teamcleanse') && count(b, 'aoecc') >= 2, text: (a, b) => `${a.name}'s ${skillFor(a, 'teamcleanse')} protects the team from ${b.name}'s area control.` },
  { points: 1.0, test: (a, b) => (has(a, 'percent') || has(a, 'truedmg')) && isDurable(b), text: (a, b) => has(a, 'percent') ? `${skillFor(a, 'percent')} scales with enemy HP, so ${b.name}'s bulk helps less.` : `${skillFor(a, 'truedmg')} deals True Damage, which ignores ${b.name}'s defense.` },
  { points: 1.2, test: (a, b) => has(a, 'antiheal') && (isSustain(b) || has(b, 'shield')), text: (a, b) => `${a.name}'s ${skillFor(a, 'antiheal')} cuts ${b.name}'s healing and shields.` },
  { points: 0.9, test: (a, b) => isBurst(a) && isMobile(a) && isSquishy(b) && !has(b, 'dash') && !has(b, 'immune'), text: (a, b) => `${a.name} can reach and burst ${b.name}, who has no dash or immunity.` },
  { points: 0.6, test: (a, b) => hardCc(a) >= 2 && isMobile(b) && !has(b, 'immune'), text: (a, b) => `${a.name} chains control (${skillFor(a, 'stun') || skillFor(a, 'airborne') || skillFor(a, 'immobilize') || skillFor(a, 'displace') || skillFor(a, 'disable')}) and ${b.name} has no immunity to it.` },
  { points: 0.6, test: (a, b) => has(a, 'immune') && isMobile(a) && isSquishy(b) && hardCc(b) >= 1, text: (a, b) => `${a.name}'s ${skillFor(a, 'immune')} shrugs off the control ${b.name} relies on to stay safe.` },
  { points: 0.5, test: (a, b) => count(a, 'aoecc') >= 2 && isSquishy(b) && !has(b, 'dash') && !has(b, 'immune'), text: (a, b) => `${b.name} cannot dash or cleanse, so ${a.name}'s ${skillFor(a, 'aoecc')} is easy to land.` },
  { points: 0.5, test: (a, b) => has(a, 'immune') && hardCc(b) >= 2 && b.bars[2] >= 60, text: (a, b) => `${a.name}'s ${skillFor(a, 'immune')} ignores the control ${b.name} is picked for.` },
  { points: 0.5, test: (a, b) => a.roles.includes('Marksman') && has(a, 'dash') && isDurable(b) && !has(b, 'dash'), text: (a, b) => `${a.name} can keep ${b.name} at range, and ${b.name} has no dash to close the gap.` },
];

export interface Edge { a: number; b: number; points: number; measured: number | null; reasons: Reason[] }

const mech = (a: Hero, b: Hero) => RULES.filter((r) => r.test(a, b));
const cache = new WeakMap<Context, Map<string, Edge>>();

/** How well a does into b. Positive means a is favoured. Units are percentage points. */
export function edge(c: Context, aId: number, bId: number): Edge {
  let m = cache.get(c); if (!m) cache.set(c, (m = new Map()));
  const key = `${aId}:${bId}`; const hit = m.get(key); if (hit) return hit;
  const a = c.hero(aId), b = c.hero(bId);
  const measured = c.versus(aId, bId);
  const pro = mech(a, b), con = mech(b, a);
  const listedFor = a.good.ids.includes(bId) || b.bad.ids.includes(aId);
  const listedAgainst = a.bad.ids.includes(bId) || b.good.ids.includes(aId);
  const mechPoints = Math.max(-2, Math.min(2, sum(pro) - sum(con))) * 0.7;
  const listed = listedFor === listedAgainst ? 0 : listedFor ? 1.4 : -1.4;
  const points = (measured ?? 0) + mechPoints + listed;
  const reasons: Reason[] = [];
  const winning = points >= 0;
  for (const r of winning ? pro : con) reasons.push({ text: winning ? r.text(a, b) : r.text(b, a), basis: 'mechanics', weight: r.points });
  if (winning ? listed > 0 : listed < 0) reasons.push({ text: winning ? `Moonton lists ${a.name} as strong against ${b.name}.` : `Moonton lists ${b.name} as strong against ${a.name}.`, basis: 'official', weight: 1.4 });
  if (measured !== null && Math.abs(measured) >= 0.8 && measured > 0 === winning) {
    const w = winning ? a : b, l = winning ? b : a;
    reasons.push({ text: `${w.name} beats ${l.name} more than expected (+${Math.abs(measured).toFixed(1)} points).`, basis: 'measured', weight: Math.abs(measured) });
  }
  // The gameplay reason leads. The numbers back it up.
  const lead = (r: Reason) => (r.basis === 'mechanics' ? 10 : 0) + r.weight;
  reasons.sort((x, y) => lead(y) - lead(x));
  const out = { a: aId, b: bId, points, measured, reasons };
  m.set(key, out); return out;
}
const sum = (r: Rule[]) => r.reduce((t, x) => t + x.points, 0);

/** Best and worst opponents. Heroes with no evidence either way are left out. */
export function matchups(c: Context, id: number, n = 8) {
  const all = c.data.heroes.filter((h) => h.id !== id).map((h) => edge(c, id, h.id)).filter((e) => e.reasons.length);
  all.sort((x, y) => y.points - x.points);
  return { good: all.filter((e) => e.points > 0).slice(0, n), bad: all.filter((e) => e.points < 0).reverse().slice(0, n) };
}

export interface Pair { a: number; b: number; points: number; measured: number | null; reasons: Reason[] }

const pairCache = new WeakMap<Context, Map<string, Pair>>();
/** How well a and b do in one team. */
export function pairing(c: Context, aId: number, bId: number): Pair {
  let m = pairCache.get(c); if (!m) pairCache.set(c, (m = new Map()));
  const key = `${aId}:${bId}`; let p = m.get(key); if (!p) m.set(key, (p = judgePair(c, aId, bId))); return p;
}
function judgePair(c: Context, aId: number, bId: number): Pair {
  const a = c.hero(aId), b = c.hero(bId);
  const measured = c.together(aId, bId);
  const reasons: Reason[] = []; let extra = 0;
  if (a.pair.ids.includes(bId) || b.pair.ids.includes(aId)) { extra += 1.2; reasons.push({ text: `Moonton lists ${a.name} and ${b.name} as partners.`, basis: 'official', weight: 1.2 }); }
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (count(x, 'aoecc') >= 2 && isBurst(y) && y.bars[1] >= 60) { extra += 0.5; reasons.push({ text: `${x.name} groups enemies with ${skillFor(x, 'aoecc')} for ${y.name}'s burst.`, basis: 'mechanics', weight: 0.6 }); break; }
    if ((has(x, 'teamheal') || has(x, 'teamshield')) && y.bars[1] >= 70 && isSquishy(y)) { extra += 0.5; reasons.push({ text: `${x.name}'s ${skillFor(x, 'teamheal') || skillFor(x, 'teamshield')} keeps ${y.name} alive to deal damage.`, basis: 'mechanics', weight: 0.6 }); break; }
  }
  if (measured !== null && measured >= 0.8) reasons.push({ text: `${a.name} and ${b.name} win more together (+${measured.toFixed(1)} points).`, basis: 'measured', weight: measured });
  if (measured !== null && measured <= -1.5) reasons.push({ text: `${a.name} and ${b.name} win less together (${measured.toFixed(1)} points).`, basis: 'measured', weight: -measured });
  // Two heroes for the same lane lose heavily together. Cap it so one clash does not hide everything else.
  return { a: aId, b: bId, points: Math.max(-5, measured ?? 0) + extra, measured, reasons: reasons.sort((x, y) => y.weight - x.weight) };
}

export function partners(c: Context, id: number, n = 6) {
  return c.data.heroes.filter((h) => h.id !== id).map((h) => pairing(c, id, h.id)).filter((p) => p.points > 0 && p.reasons.length).sort((x, y) => y.points - x.points).slice(0, n);
}

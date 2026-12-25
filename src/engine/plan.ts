import type { Hero, Lane, Rank } from '../types';
import { HARD_CC, Context, count, hardCc, has, isBurst, isDurable, isSquishy, isSustain, list, skillFor } from './context';
import { assignLanes, chosen, other, picks, type Draft } from './draft';
import { edge } from './matchup';
import { analyseTeam } from './analysis';
import { percent, stageReport, stageSummary, type StageId } from './stages';

/** What to do in the match, worked out from both line-ups before it starts. Nothing here comes from the match itself. */
export interface Line { id: number; text: string }
export interface MatchPlan {
  summary: string;
  stages: { id: StageId; name: string; win: number; text: string }[];
  /** The hero that wins fights when they stay alive. */
  protect: Line | null;
  /** Enemies who can reach somebody standing alone. */
  ambush: Line[];
  focus: Line | null;
  fight: string[]; avoid: string[];
  you: { hero: number; lane: Lane; tips: string[] } | null;
}

/** Metric points between the teams that count as a real difference. */
const GAP = 10;
/** Shorter cooldowns come back within the same fight. */
const LONG = 25;

/** The big area control skill a team fight starts with, and its cooldown in seconds at first level. */
export function opener(h: Hero): { skill: string; cd: number } | null {
  const s = h.skills.find((x) => h.mech.tags.aoecc?.includes(x.name) && Number(/^CD: (\d+)/.exec(x.cd)?.[1] ?? 0) >= LONG);
  return s ? { skill: s.name, cd: Number(/^CD: (\d+)/.exec(s.cd)![1]) } : null;
}
const stopper = (h: Hero) => HARD_CC.map((t) => skillFor(h, t)).find(Boolean) ?? '';

/** The player's own hero, when we know which of the five they are. */
export const myHero = (d: Draft): number | null => (d.me === undefined ? null : chosen(d, d.mySide, 'pick')[d.me]?.hero || null);

export function ambushers(c: Context, d: Draft): Line[] {
  const foe = picks(d, other(d.mySide)), lanes = assignLanes(c, foe, d.lanes).lanes;
  const danger = (h: Hero) => (has(h, 'stealth') ? 3 : 0) + (has(h, 'dash') ? 1.5 : 0) + (hardCc(h) ? 1.5 : 0) + (isBurst(h) ? 1 : 0) + (['jungle', 'roam'].includes(lanes.get(h.id)!) ? 1 : 0) - (isDurable(h) ? 0.5 : 0);
  return foe.map((i) => c.hero(i)).filter((h) => (has(h, 'stealth') || has(h, 'dash')) && danger(h) >= 3.5).sort((a, b) => danger(b) - danger(a)).slice(0, 3).map((h) => {
    const hide = skillFor(h, 'stealth'), jump = skillFor(h, 'dash'), hold = stopper(h), parts = [hide && `hides with ${hide}`, jump && jump !== hide && `jumps in with ${jump}`, hold && hold !== jump && hold !== hide && `controls you with ${hold}`].filter((x): x is string => !!x);
    return { id: h.id, text: `${h.name} ${list(parts)}.` };
  });
}

export function matchPlan(c: Context, d: Draft, rank: Rank): MatchPlan {
  const me = d.mySide, foe = other(me), mine = analyseTeam(c, d, me, rank), theirs = analyseTeam(c, d, foe, rank), report = stageReport(c, d, rank);
  const hs = mine.heroes.map((i) => c.hero(i)), es = theirs.heroes.map((i) => c.hero(i)), N = (x: Hero[]) => list(x.slice(0, 2).map((h) => h.name));
  const at = (l: Lane) => hs.find((h) => mine.lanes.get(h.id) === l);
  const text = (phase: string) => mine.plan.find((p) => p.phase === phase)?.text ?? '';

  // ---- who to protect, and who does it ----
  const gold = at('gold'), carry = gold && !isDurable(gold) ? gold : [...hs].filter((h) => !isDurable(h)).sort((a, b) => b.bars[1] - a.bars[1])[0];
  const guard = (h: Hero) => (has(h, 'teamshield') || has(h, 'teamheal') ? 2 : 0) + Math.min(hardCc(h), 2) + (isDurable(h) ? 1 : 0) + (mine.lanes.get(h.id) === 'roam' ? 2.5 : 0), guards = carry ? hs.filter((h) => h !== carry && guard(h) >= 2).sort((a, b) => guard(b) - guard(a)) : [];
  const help = guards[0] && (skillFor(guards[0], 'teamshield') || skillFor(guards[0], 'teamheal') || stopper(guards[0]));
  const protect = carry ? { id: carry.id, text: `${carry.name} is ${isSquishy(carry) ? 'fragile and ' : ''}your main damage. ${guards[0] ? `${guards[0].name} stays close with ${help}.` : 'Nobody on your team can guard them well, so stand far back.'}` } : null;

  // ---- when to fight ----
  const fight: string[] = [], avoid: string[] = [], ours = hs.map((h) => ({ h, o: opener(h) })).find((x) => x.o), big = es.map((h) => ({ h, o: opener(h) })).filter((x) => x.o).sort((a, b) => b.o!.cd - a.o!.cd)[0];
  const group = mine.metrics.teamfight - theirs.metrics.teamfight, fast = mine.metrics.mobility - theirs.metrics.mobility;
  if (ours) fight.push(`When ${ours.h.name} has ${ours.o!.skill} ready (${ours.o!.cd}\u00a0s cooldown at first).`);
  if (big) fight.push(`Right after ${big.h.name} uses ${big.o!.skill}. It is gone for up to ${big.o!.cd}\u00a0s.`);
  if (group >= GAP) fight.push('When all five of you are there. Your team fights better as a group.');
  if (fast >= GAP) fight.push('When one enemy is alone. Your team is faster.');
  if (!fight.length) fight.push('When you have more players there than they do.');
  if (group <= -GAP) avoid.push('Even five-on-five fights. The enemy is better as a group.');
  if (fast <= -GAP) avoid.push('Long chases. The enemy moves faster.');
  const heal = es.filter(isSustain), healers = hs.filter(isSustain); if (heal.length >= 2 && heal.length > healers.length) avoid.push(`Long fights before you own healing reduction. ${N(heal)} recover a lot.`);
  if (big && big.o!.cd >= 40) avoid.push(`Standing close together while ${big.h.name} has ${big.o!.skill}.`);
  if (!avoid.length) avoid.push('Any fight with fewer players than the enemy.');

  const focus = es.filter(isSquishy).sort((a, b) => b.bars[1] - a.bars[1])[0];
  return {
    summary: stageSummary(report, me),
    stages: report.stages.map((s) => ({ id: s.id, name: s.name, win: percent(s)[me], text: text(s.name) })),
    protect, ambush: ambushers(c, d), focus: focus ? { id: focus.id, text: `${focus.name} deals a lot of damage and is fragile. Bring them down first.` } : null,
    fight: fight.slice(0, 3), avoid: avoid.slice(0, 3), you: personal(),
  };

  function personal(): MatchPlan['you'] {
    const id = myHero(d); if (!id || !mine.lanes.has(id)) return null;
    const h = c.hero(id), lane = mine.lanes.get(id)!, tips: string[] = [], roam = at('roam'), jungle = at('jungle'), front = hs.filter((x) => isDurable(x) && x !== h);
    const rival = es.find((e) => theirs.lanes.get(e.id) === lane), e = rival && edge(c, id, rival.id);
    // Match numbers alone only repeat the verdict. A skill reason tells the player what to look out for.
    const why = e?.reasons.find((r) => r.basis === 'mechanics')?.text, says = why ? ` ${why}` : '';
    if (e && lane !== 'jungle' && lane !== 'roam') tips.push(e.points <= -0.8 ? `Lane carefully against ${rival!.name}.${says}` : e.points >= 0.8 ? `You have the better matchup against ${rival!.name}.${says}` : `Even lane against ${rival!.name}. Do not fight before your jungler is near.`);
    if (lane === 'jungle') tips.push(`Be at the Turtle before it appears${roam ? `, together with ${roam.name}` : ''}.`);
    if (lane === 'roam') tips.push(`Walk ahead of ${jungle ? jungle.name : 'your jungler'} and check the bushes${carry && carry !== h ? `, then stay near ${carry.name} from the mid game` : ''}.`);
    if (lane === 'mid') tips.push(`Clear your wave first, then move to a side lane${roam ? ` with ${roam.name}` : ''}.`);
    if (lane === 'exp') tips.push('Clear your wave before each Turtle, so that you can join without losing gold.');
    if (lane === 'gold') tips.push(`Farm first. In fights, stay behind ${front.length ? N(front) : 'your team'} and hit the closest enemy.`);
    const danger = ambushers(c, d)[0], stop = stopper(h); if (danger && stop && carry && carry !== h && (lane === 'roam' || isDurable(h))) tips.push(`Keep ${stop} to stop ${c.hero(danger.id).name} from reaching ${carry.name}.`);
    const o = opener(h); if (o && !tips.some((t) => t.includes(o.skill))) tips.push(`Keep ${o.skill} for team fights. It takes up to ${o.cd}\u00a0s to come back.`);
    const best = report.stages.find((s) => s.best[me].includes(id)); if (best) tips.push(`${h.name} is at their best in the ${best.name.toLowerCase()} game, so be active then.`);
    if (ambushers(c, d).length && isSquishy(h)) tips.push('You are easy to catch. Never walk alone when enemies are missing from the map.');
    return { hero: id, lane, tips: tips.slice(0, 4) };
  }
}

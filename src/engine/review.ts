import type { Rank } from '../types';
import { Context, isDurable, list } from './context';
import { assignLanes, other, picks, type Draft } from './draft';
import { edge } from './matchup';
import { ambushers, matchPlan, opener } from './plan';
import type { Result } from './record';
import { stageReport } from './stages';

/** What the player enters after the match, and what they can learn from it. */
export type Trouble = 'caught' | 'objectives' | 'fights' | 'lane' | 'lead';
export const TROUBLE: Record<Trouble, string> = { caught: 'Caught alone', objectives: 'Lost Turtle or Lord', fights: 'Lost team fights', lane: 'Lost my lane', lead: 'Lost a lead' };
export interface Review { hero: number; kills: number; deaths: number; assists: number; /** Kills of the whole team. */ team: number; minutes: number; trouble: Trouble[] }
export interface Tip { title: string; text: string }
export interface Lesson { good: string[]; improve: Tip[] }

/** Limits are this app's own rules of thumb, not Moonton statistics. */
const LIMIT = { deaths: 3.5, deathsFront: 4.5, few: 1.5, share: 0.45, shareSide: 0.35, great: 0.65 };

export const valid = (r: Review) => [r.kills, r.deaths, r.assists, r.team, r.minutes].every((n) => Number.isFinite(n) && n >= 0) && r.minutes >= 3 && r.minutes <= 60 && r.kills <= r.team && r.assists + r.kills <= r.team;

export function reviewMatch(c: Context, d: Draft, rank: Rank, r: Review, result: Result): Lesson {
  const me = d.mySide, h = c.hero(r.hero), lanes = assignLanes(c, picks(d, me), d.lanes).lanes, lane = lanes.get(r.hero)!, theirs = picks(d, other(me)), foeLanes = assignLanes(c, theirs, d.lanes).lanes;
  const good: string[] = [], tips: (Tip & { weight: number })[] = [], add = (weight: number, title: string, text: string) => tips.push({ weight, title, text }), told = (t: Trouble) => r.trouble.includes(t);
  const pace = (r.deaths / r.minutes) * 10, limit = isDurable(h) ? LIMIT.deathsFront : LIMIT.deaths, tooMany = r.deaths >= 4 && pace > limit;
  const share = r.team >= 5 ? (r.kills + r.assists) / r.team : null, side = lane === 'gold' || lane === 'exp', low = share !== null && share < (side ? LIMIT.shareSide : LIMIT.share);
  const plan = matchPlan(c, d, rank), who = ambushers(c, d).map((a) => c.hero(a.id).name), stages = stageReport(c, d, rank);

  if (told('caught') || tooMany) add((tooMany ? 3 + pace - limit : 2) + (told('caught') ? 2 : 0), told('caught') ? 'Do not walk alone' : 'Die less often', `${tooMany ? `You died ${r.deaths} times in ${r.minutes} minutes. ` : ''}${who.length ? `${list(who)} could reach you quickly, so stay near a team mate when you cannot see them on the map.` : 'Step back when you cannot see most enemies on the map.'}`);
  if (told('objectives')) add(3, 'Prepare for Turtle and Lord', `${lane === 'jungle' ? 'Clear the camps nearby early' : 'Clear your wave early'} and be there before it appears. If you are late or outnumbered, take a turret on the other side instead.`);
  if (told('fights')) { const o = opener(h), no = plan.avoid[0]!.split('. ')[0]!.replace(/\.$/, ''); add(3.5, 'Choose better fights', `Avoid ${no.charAt(0).toLowerCase()}${no.slice(1)}. ${o ? `Keep ${o.skill} until your team is close enough to follow.` : `A better moment: ${plan.fight[0]!.charAt(0).toLowerCase()}${plan.fight[0]!.slice(1)}`}`); }
  if (told('lane')) { const rival = theirs.find((x) => foeLanes.get(x) === lane), e = rival && edge(c, r.hero, rival); add(2.5, 'Play the lane safer', `${e && e.points <= -0.8 ? `${c.hero(rival).name} is a hard matchup for ${h.name}. ${e.reasons.find((x) => x.basis === 'mechanics')?.text ?? ''} ` : ''}Stay close to your turret, take the safe gold and wait for your jungler before you fight.`.replace(/ {2,}/g, ' ')); }
  if (told('lead')) add(3.2, 'Turn a lead into turrets', 'After a won fight, take the nearest turret, Turtle or Lord right away. Then go back and buy items before the next fight.');
  if (low) add(2 + (side ? 0 : 0.8), 'Join more fights', `You took part in ${Math.round(share! * 100)}% of your team's kills. ${lane === 'jungle' || lane === 'roam' ? 'Move towards the lane that is about to fight.' : 'After clearing a wave, look at the map and walk to the closest fight.'}`);
  if (result === 'lost' && stages.turn) {
    const { minute, to } = stages.turn;
    if (to !== me && r.minutes > minute) add(2.6, 'Finish sooner', `Your line-up was ahead until about ${minute} minutes, and this match took ${r.minutes}. Use the early lead for turrets and Lord.`);
    if (to === me && r.minutes < minute) add(2.6, 'Reach your strong stage', `Your line-up takes over from about ${minute} minutes, but the match ended after ${r.minutes}. Defend turrets and skip risky fights early.`);
  }
  if (r.deaths <= 1 || pace <= LIMIT.few) good.push(r.deaths === 0 ? 'You did not die once.' : `You stayed alive well, with ${r.deaths} ${r.deaths === 1 ? 'death' : 'deaths'} in ${r.minutes} minutes.`);
  if (share !== null && share >= LIMIT.great) good.push(`You took part in ${Math.round(share * 100)}% of your team's kills.`);
  if (result === 'won' && (lane === 'gold' || lane === 'mid' || lane === 'jungle') && r.team >= 8 && r.kills / r.team >= 0.35) good.push('You were one of the main reasons your team won its fights.');
  return { good, improve: tips.sort((a, b) => b.weight - a.weight).slice(0, 3).map(({ title, text }) => ({ title, text })) };
}

/** What keeps coming back in the newest reviews. */
export function habit(reviews: Review[], n = 5): string | null {
  const last = reviews.slice(0, n); if (last.length < 3) return null;
  const top = (Object.keys(TROUBLE) as Trouble[]).map((t) => [t, last.filter((r) => r.trouble.includes(t)).length] as const).sort((a, b) => b[1] - a[1])[0]!;
  const deaths = last.reduce((a, r) => a + r.deaths, 0) / last.length;
  return `${top[1] >= 2 ? `“${TROUBLE[top[0]]}” came up in ${top[1]} of your last ${last.length} reviews, so work on that first. ` : ''}You die ${deaths.toFixed(1)} times per match on average.`;
}

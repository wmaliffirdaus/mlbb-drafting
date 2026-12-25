import { useMemo, useState } from 'preact/hooks';
import { buildsFor, counterItems, setupsFor } from '../engine/builds';
import { LANE_NAME, list } from '../engine/context';
import { assignLanes, other, picks, withPick, type Draft } from '../engine/draft';
import { pairing } from '../engine/matchup';
import { metaTable } from '../engine/meta';
import { percent, stageReport } from '../engine/stages';
import { CLEAR, whole, winChance, type BestPick, type Risk } from '../engine/winrate';
import { useStore } from '../store';
import { playerName } from './squad';
import { BasisTag, Portrait, Reasons, TierTag, img, laneText, pct, useEngine } from './parts';

const RISK: Record<Risk, string> = { low: 'Low risk', some: 'Some risk', high: 'High risk' };
const signed = (n: number) => (Math.abs(n) < 0.05 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`);
const tone = (n: number) => (n > 0.05 ? 'pos' : n < -0.05 ? 'neg' : '');
const verdict = (v: number): [string, string] => (v >= 1.5 ? ['Strong', 'pos'] : v >= CLEAR ? ['Good', 'pos'] : v > -CLEAR ? ['Even', ''] : v > -1.5 ? ['Weak', 'neg'] : ['Bad', 'neg']);

/** The skill reason first, then what real matches say. */
function story(a: BestPick['against'][number]) {
  if (Math.abs(a.points) < CLEAR) return 'No clear advantage for either hero.';
  const agrees = a.measured !== null && a.measured * a.points > 0 && Math.abs(a.measured) >= 0.05;
  return [a.reason?.text, agrees && `${a.points > 0 ? 'Wins' : 'Loses'} more than expected in real matches (${signed(a.measured!)}).`].filter(Boolean).join(' ');
}

/** Everything behind one recommendation. */
function Details({ d, s, who }: { d: Draft; s: BestPick; /** Our players who often play this hero. */ who: string[] }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const h = c.hero(s.id), me = d.mySide, enemy = picks(d, other(me)), mine = picks(d, me);
  const { stages, lane, mates, items, setup } = useMemo(() => {
    const after = withPick(d, me, s.id), lane = assignLanes(c, picks(after, me), after.lanes).lanes.get(s.id)!, build = buildsFor(c, s.id, h.lanes.includes(lane) ? lane : undefined)[0];
    const pairs = mine.map((m) => pairing(c, s.id, m)).filter((p) => p.reasons.length).sort((a, b) => b.points - a.points);
    return { stages: stageReport(c, after, prefs.rank).stages, lane, mates: [...pairs.filter((p) => p.points > 0.8).slice(0, 2), ...pairs.filter((p) => p.points < -1.5).slice(-1)], items: build && enemy.length ? counterItems(c, build, enemy).slice(0, 3) : [], setup: setupsFor(c, s.id, lane)[0] };
  }, [c, d, s.id, prefs.rank]);
  const m = metaTable(c, prefs.rank).get(s.id), spell = setup && c.data.spells[setup.spell];
  const parts: [string, number][] = [['Counter', s.parts.counter], ['Synergy', s.parts.synergy], ['Meta', s.parts.heroes], ['Shape', s.parts.shape]];
  return (
    <div class="details">
      <dl class="four">{parts.map(([name, v]) => <div key={name}><dt>{name}</dt><dd class={`num ${tone(v)}`}>{signed(v)}</dd></div>)}</dl>
      <p class="muted">What this hero adds. One point is about 1% win chance. <BasisTag basis="estimate" /></p>
      {who.length > 0 && <p>{list(who)} often {who.length > 1 || who[0] === 'You' ? 'play' : 'plays'} this hero.</p>}
      {!s.fits && <p class="neg">Not usually played in a lane you still need.</p>}
      {s.countered && <p class="neg">Loses to this enemy team overall, so other heroes come first.</p>}
      {s.against.length > 0 && <><h3>Against their team</h3><ul class="versus">{s.against.map((a) => { const [word, cls] = verdict(a.points); return (
        <li key={a.id}><Portrait hero={c.hero(a.id)} size={32} /><b class={cls}>{word}</b><span><strong>{c.hero(a.id).name}</strong> {story(a)}</span></li>); })}</ul></>}
      {mates.length > 0 && <><h3>With your team</h3><Reasons items={mates.map((p) => p.reasons.find((r) => (r.basis === 'measured' && p.measured !== null && p.measured > 0 === p.points > 0)) ?? p.reasons[0]!)} /></>}
      <h3>Your win chance by match stage</h3>
      <dl class="four three">{stages.map((x) => <div key={x.id}><dt>{x.name}</dt><dd class="num">{percent(x)[me]}%</dd></div>)}</dl>
      {items.length > 0 && <><h3>Buy against them</h3><ul class="buy">{items.map((i) => { const it = c.data.items[i.item]!; return <li key={i.item}><img src={img(it.img)} alt="" width="32" height="32" loading="lazy" /><span><strong>{it.name}.</strong> {i.when}: {list(i.triggers)}.</span></li>; })}</ul></>}
      <p class="muted">{LANE_NAME[lane]} lane{spell ? `, with ${spell.name}` : ''}.{m && <> Wins {pct(m.win)} of matches this patch. <BasisTag basis="measured" /></>} <a href={`#/hero/${s.id}`}>Full build and matchups</a></p>
    </div>
  );
}

/** Who this hero beats and loses to, in one line. */
function Matchline({ s }: { s: BestPick }) {
  const c = useEngine(), names = (l: BestPick['against']) => l.slice(0, 3).map((a) => c.hero(a.id).name).join(', ');
  const good = s.against.filter((a) => a.points >= CLEAR), bad = s.against.filter((a) => a.points <= -CLEAR).reverse();
  if (!good.length && !bad.length) return null;
  return <span class="matchline">{good.length > 0 && <span>Good vs <b class="pos">{names(good)}</b></span>}{bad.length > 0 && <span>Weak vs <b class="neg">{names(bad)}</b></span>}</span>;
}

/** Best picks for the player, highest win estimate first. Tap one for the full story. */
export function BestList({ d, rows, selected, onPick }: { d: Draft; rows: BestPick[]; selected: number[]; /** Missing while it is not your turn. */ onPick?: (id: number) => void }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const table = metaTable(c, prefs.rank); const [open, setOpen] = useState(0);
  const now = whole(winChance(c, d, prefs.rank))[d.mySide];
  return <ol class="suggestions best" aria-label="Best picks">{rows.map((s, i) => {
    const h = c.hero(s.id), on = onPick ? selected.includes(s.id) : open === s.id, after = Math.round(s.win * 100), line = s.against.some((a) => Math.abs(a.points) >= CLEAR), top = i === 0 && s.fits && !s.countered && s.risk !== 'high', who = (d.team ?? []).flatMap((t, r) => (t.heroes.includes(s.id) ? [playerName(d, r)] : []));
    return <li key={s.id}>
      <button type="button" data-hero={s.id} aria-pressed={onPick ? on : undefined} aria-expanded={on} onClick={() => (onPick ? onPick(s.id) : setOpen(on ? 0 : s.id))}><Portrait hero={h} size={56} class={who.includes('You') ? 'me' : ''} /><span class="sbody">
        <span class="shead"><strong>{h.name}</strong><TierTag tier={table.get(h.id)?.tier} />{/* one label at most: two do not fit in a small window */}{top ? <span class="top">Best</span> : who.length > 0 && <span class="who">{who.includes('You') ? 'Yours' : 'Team'}</span>}<span class="muted">{laneText(h)}</span><b class={`after num ${after > now ? 'pos' : ''}`}><span class="sr">Win estimate after this pick: </span>{after}%</b></span>
        {line ? <Matchline s={s} /> : <Reasons items={s.reasons.slice(0, 1)} />}
        <span class={`risk ${s.risk}`}><b>{RISK[s.risk]}</b>{on && s.caution && <span> {s.caution.text}</span>}</span>
      </span></button>
      {on && <Details d={d} s={s} who={who} />}
    </li>;
  })}</ol>;
}

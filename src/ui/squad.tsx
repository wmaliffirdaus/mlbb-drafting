import { useMemo } from 'preact/hooks';
import { LANE_NAME } from '../engine/context';
import { taken, type Draft } from '../engine/draft';
import { bestSquads, lanesOf, type Squad } from '../engine/squad';
import { useStore } from '../store';
import { BasisTag, Portrait, useEngine } from './parts';

export const hasTeam = (d: Draft) => (d.team ?? []).filter((t) => t.heroes.length).length >= 2;
export const playerName = (d: Draft, row: number) => (d.me === row ? 'You' : `Player ${row + 1}`);
function useSquads(d: Draft): Squad[] { const c = useEngine(); const [prefs] = useStore('prefs'); return useMemo(() => bestSquads(c, d, prefs.rank), [c, d, prefs.rank]); }

/** The best line-up in one row. Opens the full list. */
export function SquadStrip({ d, onOpen }: { d: Draft; onOpen: () => void }) {
  const c = useEngine(), best = useSquads(d)[0]; if (!best) return null;
  return (
    <button type="button" class="squadstrip" onClick={onOpen} aria-label={`Best line-up from your team's heroes: ${best.members.map((m) => c.hero(m.hero).name).join(', ')}. Show all`}>
      <span>Best team</span>
      <span class="row">{best.members.map((m) => <Portrait key={m.row} hero={c.hero(m.hero)} size={28} class={m.row === d.me ? 'me' : ''} />)}</span>
      <b class="num">{Math.round(best.win * 100)}%</b>
    </button>
  );
}

/** Line-ups made from the heroes our players often play, and those heroes themselves. */
export function TeamView({ d }: { d: Draft }) {
  const c = useEngine(), squads = useSquads(d), gone = taken(d), lanes = lanesOf(d);
  return (
    <section class="squads" aria-label="Your team">
      <h2>Best line-ups for your team</h2>
      <p class="muted note">Made from the heroes each player shows on the draft screen, their lanes, and what is still open. The percentage is the win estimate for the full line-up. <BasisTag basis="estimate" /></p>
      <ol>{squads.map((s, i) => (
        <li key={s.members.map((m) => m.hero).join()} class="squad">
          <div class="listhead"><h3>Line-up {i + 1}</h3><b class="num">{Math.round(s.win * 100)}%</b></div>
          <ul class="five">{s.members.map((m) => <li key={m.row}><Portrait hero={c.hero(m.hero)} size={44} class={m.row === d.me ? 'me' : ''} /><strong>{c.hero(m.hero).name}</strong><small>{LANE_NAME[m.lane]}</small><small class={m.row === d.me ? 'gold' : ''}>{m.locked ? 'Picked' : m.own ? playerName(d, m.row) : 'Suggested'}</small></li>)}</ul>
          <ul class="plain">{s.strong.map((t) => <li key={t} class="good">{t}</li>)}{s.weak.map((t) => <li key={t} class="bad">{t}</li>)}</ul>
        </li>))}</ol>
      <h2>Heroes your team often plays</h2>
      <ul class="pools">{d.team!.map((t, i) => (
        <li key={i}><span><strong class={d.me === i ? 'gold' : ''}>{playerName(d, i)}</strong> <span class="muted">{LANE_NAME[lanes[i]!]}</span></span>
          <span class="row">{t.heroes.length ? t.heroes.map((h) => <span key={h} class={gone.has(h) ? 'gone' : ''}><Portrait hero={c.hero(h)} size={32} /><span class="sr">{c.hero(h).name}{gone.has(h) ? ', taken' : ''}</span></span>) : <span class="muted">None shown</span>}</span></li>))}</ul>
      <p class="muted note">Faded heroes are picked or banned. “Suggested” means none of that player's heroes is open.</p>
    </section>
  );
}

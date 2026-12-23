import { useMemo, useState } from 'preact/hooks';
import { stepsOf, undo, type Draft } from '../engine/draft';
import { whole, winChance, type Factor } from '../engine/winrate';
import { useStore } from '../store';
import { Stages } from './stages';
import { BasisTag, RANK_NAME, Sheet, useEngine } from './parts';

const FACTOR: Record<Factor, [string, string]> = {
  heroes: ['Hero strength', 'Win rates this patch.'],
  matchups: ['Matchups', 'Every hero against every enemy.'],
  synergy: ['Synergy', 'How the heroes in each team do together.'],
  shape: ['Team shape', 'Lanes, front line, control and damage mix.'],
  open: ['Picks to come', 'The best heroes still open to each team.'],
};
const signed = (n: number) => (Math.abs(n) < 0.05 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`);

export function WinBar({ d }: { d: Draft }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const [open, setOpen] = useState(false);
  const { win, w, last } = useMemo(() => {
    const win = winChance(c, d, prefs.rank); if (!d.slots.length) return { win, w: whole(win), last: '' };
    // Bans made together count as one move.
    const steps = stepsOf(d), step = steps[d.slots.length - 1]!; let before = undo(d);
    while (step.kind === 'ban' && before.slots.length) { const p = steps[before.slots.length - 1]!; if (p.kind !== 'ban' || p.side !== step.side) break; before = undo(before); }
    const heroes = d.slots.slice(before.slots.length).filter(Boolean).map((h) => c.hero(h).name).join(', ');
    const delta = (win[d.mySide] - winChance(c, before, prefs.rank)[d.mySide]) * 100;
    const size = Math.abs(delta) < 0.5 ? 'under 1 point' : `${delta > 0 ? '+' : '−'}${Math.round(Math.abs(delta))} for you`;
    return { win, w: whole(win), last: heroes ? `${step.kind === 'ban' ? 'Ban' : 'Pick'} ${heroes}: ${size}` : 'Ban skipped' };
  }, [c, d, prefs.rank]);
  const sign = d.mySide === 'blue' ? 1 : -1;
  return (
    <>
      <button type="button" class="winbar" onClick={() => setOpen(true)} aria-label={`Estimated win chance: Blue ${w.blue}%, Red ${w.red}%. ${last}. Show why`}>
        <b class="blue num">{w.blue}%</b><span class="track"><i style={{ transform: `scaleX(${w.blue / 100})` }} /></span><b class="red num">{w.red}%</b>
        <small><span>Win estimate</span><span>{last || 'Updates after every ban and pick'}</span></small>
      </button>
      {open && <Sheet title="Win estimate" onClose={() => setOpen(false)}>
        <p>Blue {w.blue}%, Red {w.red}%. From the draft alone, using {RANK_NAME[prefs.rank]} stats. <BasisTag basis="estimate" /></p>
        <Stages d={d} />
        <table class="parts"><thead class="sr"><tr><th>Part</th><th>Points for you</th></tr></thead><tbody>{(Object.keys(FACTOR) as Factor[]).filter((k) => k !== 'open' || Math.abs(win.factors.open) >= 0.05).map((k) => <tr key={k}><th scope="row">{FACTOR[k][0]}<small>{FACTOR[k][1]}</small></th><td class={`num ${win.factors[k] * sign > 0.05 ? 'pos' : win.factors[k] * sign < -0.05 ? 'neg' : ''}`}>{signed(win.factors[k] * sign)}</td></tr>)}</tbody></table>
        <p class="muted">Plus helps you, minus helps the enemy. One point is about 1% near an even draft. Bans move the number a little, because they change which heroes each team can still get.</p>
        <p class="muted">This has not been checked against real match results, so it is kept between 25% and 75%. Player skill and teamwork matter more.</p>
      </Sheet>}
    </>
  );
}

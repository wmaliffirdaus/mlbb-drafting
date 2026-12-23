import { useMemo } from 'preact/hooks';
import { picks, type Draft } from '../engine/draft';
import { percent, stageReport, stageSummary } from '../engine/stages';
import { useStore } from '../store';
import { BasisTag, useEngine } from './parts';

/** Who is ahead early, mid and late, as one bar for each stage. */
export function Stages({ d }: { d: Draft }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const r = useMemo(() => stageReport(c, d, prefs.rank), [c, d, prefs.rank]);
  if (!picks(d, 'blue').length && !picks(d, 'red').length) return null;
  return (
    <div class="stages">
      <p class="lead">{stageSummary(r, d.mySide)}</p>
      <ol>{r.stages.map((s) => { const p = percent(s), names = (['blue', 'red'] as const).flatMap((side) => s.best[side].map((id) => ({ id, side }))); return (
        <li key={s.id} aria-label={`${s.name} game, ${s.from} to ${s.to} minutes: Blue ${p.blue}%, Red ${p.red}%`}>
          <strong>{s.name}<small>{s.from} to {s.to} min</small></strong>
          <b class="blue num">{p.blue}%</b><span class="track"><i style={{ transform: `scaleX(${p.blue / 100})` }} /></span><b class="red num">{p.red}%</b>
          {names.length > 0 && <small class="best">Best here: {names.map((n, i) => <span key={n.id}>{i > 0 && ', '}<span class={n.side}>{c.hero(n.id).name}</span></span>)}</small>}
        </li>); })}</ol>
      <p class="muted">Chance to win if the match ends around that time, from each hero's win rate by match length.{r.open > 0 && ` ${r.open} ${r.open > 1 ? 'picks are' : 'pick is'} not known yet, so this can still move.`} <BasisTag basis="estimate" /></p>
    </div>
  );
}

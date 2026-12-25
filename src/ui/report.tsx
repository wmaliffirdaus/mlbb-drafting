import { useMemo, useState } from 'preact/hooks';
import type { Rank, Side } from '../types';
import type { Context } from '../engine/context';
import { METRICS, METRIC_NAME, analyseTeam, type TeamReport } from '../engine/analysis';
import { other, picks, type Draft } from '../engine/draft';
import { useStore, type SavedDraft } from '../store';
import { whole, winChance } from '../engine/winrate';
import { TeamBuilds } from './builds';
import { AfterMatch, PlanView } from './match';
import { Stages } from './stages';
import { BasisTag, Icon, Portrait, Reasons, Segments, useEngine } from './parts';

/** Early and late have their own block, compared with the enemy instead of an average team. */
const SHOWN = METRICS.filter((m) => m !== 'early' && m !== 'late');
const useReports = (d: Draft) => { const c = useEngine(); const [prefs] = useStore('prefs'); return useMemo(() => ({ blue: analyseTeam(c, d, 'blue', prefs.rank), red: analyseTeam(c, d, 'red', prefs.rank) }), [c, d, prefs.rank]); };

function Metrics({ blue, red }: { blue: TeamReport; red: TeamReport }) {
  return (
    <div class="metrics">
      {SHOWN.map((m) => <div class="metric" key={m}><b class="num">{blue.metrics[m]}</b><span>{METRIC_NAME[m]}</span><b class="num">{red.metrics[m]}</b><i class="bar blue"><i style={{ width: `${blue.metrics[m]}%` }} /></i><i class="bar red"><i style={{ width: `${red.metrics[m]}%` }} /></i></div>)}
      {[blue, red].map((r) => <p class="split" key={r.side}><span class={`dot ${r.side}`} />{r.side === 'blue' ? 'Blue' : 'Red'} damage: {Math.round(r.physical * 100)}% physical, {Math.round((1 - r.physical) * 100)}% magic</p>)}
      <p class="muted">50 is an average team. Numbers come from Moonton's hero ratings and skill text. <BasisTag basis="estimate" /></p>
    </div>
  );
}

export function Compare({ d }: { d: Draft }) {
  const r = useReports(d);
  if (!picks(d, 'blue').length && !picks(d, 'red').length) return <p class="empty">The comparison starts once a hero is picked.</p>;
  return <section><div class="listhead"><h2>Early, mid and late</h2></div><Stages d={d} /><div class="listhead"><h2>Teams so far</h2></div><Metrics {...r} /></section>;
}

export const savedFrom = (c: Context, d: Draft, rank: Rank): SavedDraft => ({ draft: d, estimate: winChance(c, d, rank)[d.mySide], savedAt: Date.now(), patch: c.data.meta.patch.version, name: picks(d, d.mySide).map((i) => c.hero(i).name).join(', ') });

type Tab = 'plan' | 'review' | 'report';
let first: Tab = 'plan';
/** The next report opens on the review. Used by the Saved page. */
export const openReview = () => { first = 'review'; };

/** Everything after the last pick: what to do in the match, what to learn from it, and the draft itself. */
export function Report({ d }: { d: Draft }) {
  const c = useEngine(); const [drafts, setDrafts] = useStore('drafts'); const [prefs] = useStore('prefs');
  const [tab, setTab] = useState<Tab>(() => { const t = first; first = 'plan'; return t; }); const saved = drafts.some((x) => x.draft.id === d.id);
  const save = () => setDrafts(saved ? drafts.filter((x) => x.draft.id !== d.id) : [savedFrom(c, d, prefs.rank), ...drafts]);
  return (
    <section class="report">
      <Segments label="After the draft" value={d.practice && tab === 'review' ? 'plan' : tab} onChange={setTab} options={[['plan', 'Match plan'], ...(d.practice ? [] : [['review', 'After match'] as [Tab, string]]), ['report', 'Draft report']]} />
      {tab === 'review' && !d.practice ? <AfterMatch key={d.id} d={d} /> : tab === 'report' ? <DraftReport d={d} /> : <PlanView d={d} />}
      {tab !== 'review' && <div class="actions"><button type="button" class="btn" aria-pressed={saved} onClick={save}><Icon name="saved" fill={saved} />{saved ? 'Draft saved' : 'Save draft'}</button></div>}
    </section>
  );
}

function DraftReport({ d }: { d: Draft }) {
  const c = useEngine(); const r = useReports(d); const [side, setSide] = useState<Side>(d.mySide);
  const t = r[side]; const label = (s: Side) => (s === 'blue' ? 'Blue' : 'Red');
  const [prefs] = useStore('prefs'); const win = whole(winChance(c, d, prefs.rank)), gap = win.blue - win.red;
  return (
    <>
      <div class="score"><div class="blue"><b>{r.blue.grade}</b><span class="num">{r.blue.rating}</span></div><p><strong>{Math.abs(gap) <= 4 ? 'A close draft' : `${label(gap > 0 ? 'blue' : 'red')} has the ${Math.abs(gap) > 24 ? 'clearly ' : ''}better draft`}</strong><span class="muted">Estimated {Math.max(win.blue, win.red)}% to {Math.min(win.blue, win.red)}% from the draft alone. Execution decides matches.</span></p><div class="red"><b>{r.red.grade}</b><span class="num">{r.red.rating}</span></div></div>
      <h2>Team comparison</h2><Metrics {...r} />
      <Segments label="Team" value={side} onChange={setSide} options={(['blue', 'red'] as Side[]).map((s) => [s, `${label(s)}${s === d.mySide ? ' (you)' : ''}`])} />
      <div class="twocol">
        <div><h2>Strengths</h2><ul class="plain">{t.strengths.length ? t.strengths.map((s) => <li key={s}>{s}</li>) : <li>No area stands clearly above average.</li>}</ul></div>
        <div><h2>Weaknesses</h2><ul class="plain">{t.weaknesses.length ? t.weaknesses.map((s) => <li key={s}>{s}</li>) : <li>No clear gap in this line-up.</li>}</ul></div>
      </div>
      <h2>Key matchups</h2>
      <ul class="edges">{[...t.bestEdges.slice(0, 3), ...t.threats.slice(0, 3)].map((e) => <li key={`${e.a}${e.b}`} class={e.points > 0 ? 'good' : 'bad'}><Portrait hero={c.hero(e.a)} size={36} /><span class="num">{e.points > 0 ? '+' : ''}{e.points.toFixed(1)}</span><Portrait hero={c.hero(e.b)} size={36} /><p>{e.reasons[0]!.text}</p></li>)}</ul>
      {(t.bestPair || t.worstPair) && <><h2>Synergy</h2><Reasons items={[t.bestPair?.reasons[0], t.worstPair?.reasons[0]].filter((x) => !!x)} /></>}
      <h2>Builds against {label(other(side))}</h2><TeamBuilds team={t.heroes} enemies={picks(d, other(side))} lanes={t.lanes} />
      <h2>How the rating works</h2>
      <table class="parts"><tbody><tr><th scope="row">Average draft<small>Every team starts here.</small></th><td class="num">50</td></tr>{t.parts.map((p) => <tr key={p.label}><th scope="row">{p.label}<small>{p.note}</small></th><td class="num">{p.points > 0 ? '+' : ''}{p.points}</td></tr>)}<tr class="total"><th scope="row">{label(side)} rating</th><td class="num">{t.rating}</td></tr></tbody></table>
      <p class="muted">The weights are this app's own. The rating scores the draft itself. The win estimate above compares both teams. <BasisTag basis="estimate" /></p>
    </>
  );
}

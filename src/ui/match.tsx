import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { LANE_NAME } from '../engine/context';
import { chosen, type Draft } from '../engine/draft';
import { matchPlan, myHero, type Line } from '../engine/plan';
import type { Result } from '../engine/record';
import { TROUBLE, habit, reviewMatch, valid, type Review, type Trouble } from '../engine/review';
import { useStore } from '../store';
import { BasisTag, Portrait, useEngine } from './parts';
import { savedFrom } from './report';
import { Stages } from './stages';

/** Which of the five heroes is ours. Tracking usually knows; players can also trade heroes, so it stays changeable. */
function WhoAmI({ d }: { d: Draft }) {
  const c = useEngine(); const [draft, setDraft] = useStore('draft'); const [drafts, setDrafts] = useStore('drafts');
  const pick = (me: number) => { if (draft?.id === d.id) setDraft({ ...draft, me }); if (drafts.some((x) => x.draft.id === d.id)) setDrafts(drafts.map((x) => (x.draft.id === d.id ? { ...x, draft: { ...x.draft, me } } : x))); };
  return <div class="whoami"><span>{myHero(d) ? 'Your hero' : 'Tap your hero'}</span><span class="row" role="group" aria-label="Your hero">{chosen(d, d.mySide, 'pick').map(({ hero }, i) => (hero ? <button key={i} type="button" aria-pressed={d.me === i} aria-label={c.hero(hero).name} onClick={() => pick(i)}><Portrait hero={c.hero(hero)} size={36} class={d.me === i ? 'me' : ''} /></button> : null))}</span></div>;
}
const Rows = ({ title, items, cls = '' }: { title: string; items: Line[]; cls?: string }) => { const c = useEngine(); return items.length ? <><h2>{title}</h2><ul class={`planrows ${cls}`}>{items.map((x) => <li key={x.id}><Portrait hero={c.hero(x.id)} size={40} /><p>{x.text}</p></li>)}</ul></> : null; };
const Points = ({ items, cls }: { items: ComponentChildren[]; cls: string }) => <ul class={`plain ${cls}`}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;

export function PlanView({ d }: { d: Draft }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const p = useMemo(() => matchPlan(c, d, prefs.rank), [c, d, prefs.rank]);
  return (
    <div class="matchplan">
      <WhoAmI d={d} />
      {p.you && <><h2>Your job: {c.hero(p.you.hero).name}, {LANE_NAME[p.you.lane]}</h2><Points cls="gold" items={p.you.tips} /></>}
      <h2>Match plan</h2>
      <dl class="plan">{p.stages.map((s) => <div key={s.id}><dt>{s.name}<b class="num">{s.win}%</b></dt><dd>{s.text}</dd></div>)}</dl>
      <div class="twocol"><div><h2>Fight</h2><Points cls="yes" items={p.fight} /></div><div><h2>Avoid</h2><Points cls="no" items={p.avoid} /></div></div>
      <Rows title="Can ambush you" items={p.ambush} />
      <Rows title="Protect" items={p.protect ? [p.protect] : []} />
      <Rows title="Bring down first" items={p.focus ? [p.focus] : []} />
      <h2>When each team is strong</h2><Stages d={d} />
      <p class="muted">Made from both line-ups before the match, using skill text and match statistics. It does not look at your match. Cooldowns are for skill level 1. <BasisTag basis="estimate" /></p>
    </div>
  );
}

const FIELDS = [['kills', 'Kills'], ['deaths', 'Deaths'], ['assists', 'Assists'], ['team', 'Team kills'], ['minutes', 'Minutes']] as const;
type Entry = Record<(typeof FIELDS)[number][0], string>;

/** A short form with the numbers from the result screen, and what to learn from them. */
export function AfterMatch({ d }: { d: Draft }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const [drafts, setDrafts] = useStore('drafts');
  const saved = drafts.find((x) => x.draft.id === d.id), old = saved?.review, hero = myHero(d);
  const [result, setResult] = useState<Result | undefined>(saved?.result); const [trouble, setTrouble] = useState<Trouble[]>(old?.trouble ?? []); const [editing, setEditing] = useState(!old || !saved?.result);
  const [v, setV] = useState<Entry>(() => Object.fromEntries(FIELDS.map(([k]) => [k, old ? String(old[k]) : ''])) as Entry);
  const filled = FIELDS.every(([k]) => v[k] !== ''), review: Review | null = hero ? { hero, trouble, ...(Object.fromEntries(FIELDS.map(([k]) => [k, Number(v[k])])) as Record<keyof Entry, number>) } : null, ok = !!review && filled && valid(review);
  const missing = !hero ? 'Tap your hero first.' : !result ? 'Choose Won or Lost.' : !filled ? 'Fill in all five numbers from the result screen.' : !ok ? (review!.kills + review!.assists > review!.team ? 'Your kills and assists cannot be more than the team kills.' : 'Check the numbers. A match takes 3 to 60 minutes.') : '';
  const save = () => { const base = saved ?? savedFrom(c, d, prefs.rank), next = { ...base, draft: d, result, review: review! }; setDrafts(saved ? drafts.map((x) => (x === saved ? next : x)) : [next, ...drafts]); setEditing(false); scrollTo(0, 0); };
  // The hero may have been corrected since the review was saved.
  const lesson = useMemo(() => (!editing && old && saved?.result ? reviewMatch(c, d, prefs.rank, { ...old, hero: hero ?? old.hero }, saved.result) : null), [editing, old, saved?.result, c, d, prefs.rank]);
  const pattern = habit(drafts.filter((x) => x.review && !x.draft.practice).map((x) => x.review!));
  if (lesson) return (
    <div class="matchplan">
      <div class="listhead"><h2>{saved!.result === 'won' ? 'You won' : 'You lost'} with {c.hero(hero ?? old!.hero).name}</h2><b class="num">{old!.kills} / {old!.deaths} / {old!.assists}</b></div>
      <h2>Work on this</h2>
      {lesson.improve.length ? <ol class="lessons">{lesson.improve.map((t) => <li key={t.title}><strong>{t.title}</strong><p>{t.text}</p></li>)}</ol> : <p>Nothing stands out in these numbers. Keep playing like this.</p>}
      {lesson.good.length > 0 && <><h2>Went well</h2><Points cls="yes" items={lesson.good} /></>}
      {pattern && <><h2>Your pattern</h2><p>{pattern}</p></>}
      <p class="muted">Based on your numbers, what you ticked and both line-ups. The limits are this app's own rules of thumb. <BasisTag basis="estimate" /></p>
      <div class="actions"><button type="button" class="btn" onClick={() => setEditing(true)}>Change answers</button></div>
    </div>
  );
  return (
    <form class="matchplan reviewform" onSubmit={(e) => { e.preventDefault(); if (!missing) save(); }}>
      <WhoAmI d={d} />
      <div class="actions">{(['won', 'lost'] as const).map((r) => <button key={r} type="button" class={`btn ${r}`} aria-pressed={result === r} onClick={() => setResult(r)}>{r === 'won' ? 'Won' : 'Lost'}</button>)}</div>
      <div class="fields">{FIELDS.map(([k, name]) => <label key={k}><span>{name}</span><input type="text" inputMode="numeric" autoComplete="off" maxLength={3} value={v[k]} onInput={(e) => { const x = e.currentTarget.value.replace(/\D/g, ''); e.currentTarget.value = x; setV({ ...v, [k]: x }); }} /></label>)}</div>
      <fieldset><legend>What went wrong? Tick any that fit</legend><div class="chips">{(Object.keys(TROUBLE) as Trouble[]).map((t) => <button key={t} type="button" class="chip" aria-pressed={trouble.includes(t)} onClick={() => setTrouble(trouble.includes(t) ? trouble.filter((x) => x !== t) : [...trouble, t])}>{TROUBLE[t]}</button>)}</div></fieldset>
      <button type="submit" class="btn primary wide" disabled={!!missing}>Show my review</button>
      {missing && <p class="muted" role="status">{missing}</p>}
    </form>
  );
}

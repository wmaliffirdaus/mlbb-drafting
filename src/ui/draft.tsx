import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lane, Side } from '../types';
import { LANES, LANE_NAME } from '../engine/context';
import { MODES, alsoBanning, assignLanes, banGroup, blocked, choose, chosen, current, isDone, modeOf, newDraft, other, picks, picksLeft, replace, seenBy, stepsOf, taken, turnAt, undo, type Draft, type ModeId } from '../engine/draft';
import { autoMove, avoid, suggestBans, suggestPicks, type Suggestion } from '../engine/recommend';
import { useStore } from '../store';
import { FilterBar, Pop, useFilters, type Filters } from './filters';
import { HeroGrid, Icon, Portrait, Reasons, Segments, Sheet, TierTag, Version, laneText, useEngine } from './parts';
import { metaTable } from '../engine/meta';
import { safestPicks, whole, winChance, winWith, type SafePick } from '../engine/winrate';
import { Compare, Report } from './report';
import { WinBar } from './winbar';
import { LivePanel } from '../live/panel';
import { screen, useLive } from '../live/run';

const SIDE: Record<Side, string> = { blue: 'Blue', red: 'Red' };

function Setup({ onStart }: { onStart: (d: Draft) => void }) {
  const c = useEngine(); const [mode, setMode] = useState<ModeId>('mythic'); const [side, setSide] = useState<Side>('blue'); const [who, setWho] = useState<'me' | 'auto'>('me');
  const steps = stepsOf({ mode, mySide: side, order: 3 });
  const app = screen(), { on } = useLive(); const [manual, setManual] = useState(false);
  if (app && !manual) return (
    <main class="page setup-page">
      <h1>{on ? 'Ready for your draft' : 'New draft'}</h1>
      <LivePanel />
      <p class="lead">{on ? 'Open your draft in Mobile Legends. It appears here after the first two bans.' : 'Tap Start and share your screen. The app then follows your draft for you.'}</p>
      <dl class="autolist"><div><dt>Draft mode</dt><dd>Set from the number of bans</dd></div><div><dt>Your side</dt><dd>Set at the first pick</dd></div><div><dt>Enemy choices</dt><dd>Read from the screen</dd></div></dl>
      <button type="button" class="btn wide" onClick={() => setManual(true)}>Set up by hand or practise</button>
      <Version />
    </main>
  );
  return (
    <main class="page setup-page">
      <h1>New draft</h1>
      {app && <button type="button" class="btn small" onClick={() => setManual(false)}>Back to automatic</button>}
      <p class="lead">Follow a real draft as it happens, or practise against the coach. Patch {c.data.meta.patch.version}, {c.data.heroes.length} heroes.</p>
      <fieldset><legend>Draft mode</legend><div class="choices">{MODES.map((m) => <label key={m.id} class="choice"><input type="radio" name="mode" checked={mode === m.id} onChange={() => setMode(m.id)} /><span><strong>{m.name}</strong><small>{m.note}</small></span></label>)}</div></fieldset>
      <fieldset><legend>Your side</legend><Segments label="Your side" value={side} onChange={setSide} options={[['blue', 'Blue, picks first'], ['red', 'Red, picks second']]} /></fieldset>
      <fieldset><legend>Enemy choices</legend><Segments label="Enemy choices" value={who} onChange={setWho} options={[['me', 'I enter them'], ['auto', 'Coach plays them']]} /></fieldset>
      <div class="order" role="img" aria-label={`${steps.length} turns: ${steps.map((s) => `${s.side} ${s.kind}`).join(', ')}`}>{steps.map((s, i) => <i key={i} class={`${s.side} ${s.kind}`} />)}</div>
      <p class="muted">Small marks are bans, tall marks are picks, left to right.</p>
      <button type="button" class="btn primary wide" onClick={() => onStart(newDraft(mode, side, who === 'auto'))}>Start draft</button>
    </main>
  );
}

function Team({ d, side, onSlot, active, also }: { d: Draft; side: Side; onSlot: (i: number) => void; active: number[]; also: number[] }) {
  const c = useEngine(); const lanes = assignLanes(c, picks(d, side), d.lanes).lanes;
  const slot = (kind: 'pick' | 'ban') => chosen(d, side, kind).map(({ index, hero, step }) => {
    const h = hero ? c.hero(hero) : null; const skipped = hero === 0 && kind === 'ban';
    return (
      <li key={index}><button type="button" class={`slot ${kind} ${active.includes(index) ? 'active' : also.includes(index) ? 'also' : ''} ${h ? 'filled' : ''}`} disabled={hero === null} onClick={() => onSlot(index)} aria-label={`${SIDE[side]} ${kind} ${step.n}: ${h ? `${h.name}. Edit` : skipped ? 'skipped. Edit' : active.includes(index) ? 'choosing now' : 'empty'}`}>
        {h ? <><Portrait hero={h} />{kind === 'ban' && <span class="strike" />}</> : <span class="ph">{skipped ? '–' : kind === 'pick' ? step.n : ''}</span>}
        {kind === 'pick' && h && <span class="lane">{LANE_NAME[lanes.get(h.id)!]}</span>}
      </button></li>
    );
  });
  return (
    <section class={`team ${side}`} aria-label={`${SIDE[side]} team`}>
      <h2>{SIDE[side]}{d.mySide === side && <span class="you">You</span>}</h2>
      <ul class="picks">{slot('pick')}</ul><ul class="bans" aria-label="Bans">{slot('ban')}</ul>
    </section>
  );
}

function SuggestionList({ rows, selected, onPick, label }: { rows: Suggestion[]; selected: number[]; onPick: (id: number) => void; label: string }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const table = metaTable(c, prefs.rank);
  return <ol class="suggestions" aria-label={label}>{rows.map((s) => { const h = c.hero(s.id); return (
    <li key={s.id}><button type="button" data-hero={s.id} aria-pressed={selected.includes(s.id)} onClick={() => onPick(s.id)}><Portrait hero={h} size={56} /><span class="sbody"><span class="shead"><strong>{h.name}</strong><TierTag tier={table.get(h.id)?.tier} /><span class="muted">{laneText(h)}</span></span><Reasons items={s.reasons.slice(0, selected.includes(s.id) ? 3 : 2)} /></span></button></li>); })}</ol>;
}

const RISK = { low: 'Low risk', some: 'Some risk', high: 'High risk' };
/** Safest picks, with the win estimate each one would lead to. Rows link to the hero while it is not your turn. */
function SafeList({ d, rows, selected, onPick }: { d: Draft; rows: SafePick[]; selected: number[]; onPick?: (id: number) => void }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const table = metaTable(c, prefs.rank);
  const now = whole(winChance(c, d, prefs.rank))[d.mySide];
  return <ol class="suggestions" aria-label="Safest picks">{rows.map((s) => {
    const h = c.hero(s.id), on = selected.includes(s.id), after = Math.round(winWith(c, d, d.mySide, s.id, prefs.rank) * 100);
    const body = <><Portrait hero={h} size={56} /><span class="sbody">
      <span class="shead"><strong>{h.name}</strong><TierTag tier={table.get(h.id)?.tier} /><span class="muted">{laneText(h)}</span><b class={`after num ${after > now ? 'pos' : ''}`}><span class="sr">Win estimate after this pick: </span>{after}%</b></span>
      <Reasons items={s.reasons.slice(0, on ? 3 : 2)} />
      <span class={`risk ${s.risk}`}><b>{RISK[s.risk]}</b>{s.caution && (on || s.risk !== 'low') && <span> {s.caution.text}</span>}</span>
    </span></>;
    return <li key={s.id}>{onPick ? <button type="button" data-hero={s.id} aria-pressed={on} onClick={() => onPick(s.id)}>{body}</button> : <a href={`#/hero/${s.id}`}>{body}</a>}</li>;
  })}</ol>;
}

function Coach({ d, side, kind, selected, onPick, f }: { d: Draft; side: Side; kind: 'ban' | 'pick'; selected: number[]; onPick: (id: number) => void; f: Filters }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const { lane, fav } = f;
  const me = side === d.mySide, myPick = me && kind === 'pick';
  const inLane = (s: { id: number }) => !lane || c.hero(s.id).lanes.includes(lane);
  const mineToo = (s: { id: number }) => inLane(s) && (!fav || prefs.favourites.includes(s.id));
  const all = useMemo(() => (myPick ? [] : (kind === 'ban' ? suggestBans : suggestPicks)(c, d, side, prefs.rank, 134)), [c, d, side, kind, prefs.rank]);
  const bad = useMemo(() => (kind === 'pick' ? avoid(c, d, side, prefs.rank, 30) : []), [c, d, side, kind, prefs.rank]).filter(inLane).slice(0, 4);
  const safe = useMemo(() => safestPicks(c, d, d.mySide, prefs.rank, 134), [c, d, prefs.rank]);
  const safeRows = safe.filter(mineToo).slice(0, myPick ? 7 : 3), rows = all.filter(inLane).slice(0, 7);
  const [note, title] = picks(d, other(d.mySide)).length ? ['Strong into the enemy picks so far, and hard for them to counter later.', 'Safest picks against this team'] : ['The enemy has not picked yet. These are strong and have few open counters.', 'Safest picks for you'];
  const none = <p class="empty">{fav && !prefs.favourites.length ? 'You have no saved heroes yet. Open a hero and tap the star.' : 'None of these heroes are still open. Try another lane.'}</p>;
  return (
    <section class="coach">
      <div class="listhead lead1"><h2>{myPick ? title : kind === 'ban' ? (me ? 'Best bans for you' : `Bans ${SIDE[side]} may want`) : `Picks ${SIDE[side]} may want`}</h2></div>
      {myPick ? <><p class="muted note">{note} The percentage is your win estimate after the pick.</p>{safeRows.length ? <SafeList d={d} rows={safeRows} selected={selected} onPick={onPick} /> : none}</>
        : rows.length ? <SuggestionList label="Suggestions" rows={rows} selected={selected} onPick={onPick} /> : none}
      {!myPick && picksLeft(d, d.mySide) > 0 && <><div class="listhead"><h2>{title}</h2></div><p class="muted note">For your next pick. {note}</p>{safeRows.length ? <SafeList d={d} rows={safeRows} selected={[]} /> : none}</>}
      {bad.length > 0 && <><div class="listhead"><h2>{me ? 'Avoid against this team' : 'Weak against your team'}</h2></div><SuggestionList label="Heroes to avoid" rows={bad} selected={selected} onPick={onPick} /></>}
    </section>
  );
}

export function DraftPage() {
  const c = useEngine(); const [d, setD] = useStore('draft'); const [prefs] = useStore('prefs');
  const [view, setView] = useState<'coach' | 'heroes' | 'teams'>('coach'); const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<number | null>(null); const [sheet, setSheet] = useState<number | null>(null); const [confirmReset, setConfirmReset] = useState(false);
  const f = useFilters();
  const live = useLive(), watching = live.on && !!d && !d.practice;
  const step = d ? current(d) : null; const auto = !!d?.practice && !!step && step.side !== d.mySide && editing === null;

  useEffect(() => { // practice mode: the coach plays the other side after a short beat
    if (!d || !auto || !step) return;
    const t = setTimeout(() => { setSelected([]); let x = d; for (let i = banGroup(d); i > 0; i--) x = choose(x, autoMove(c, seenBy(x), step.side, step.kind, prefs.rank)); setD(x); }, 650);
    return () => clearTimeout(t);
  }, [d, auto]);

  // Opening a suggestion makes it taller, so keep all of it in view.
  useEffect(() => { const last = selected[selected.length - 1]; if (last) document.querySelector(`.suggestions [data-hero="${last}"][aria-pressed="true"]`)?.scrollIntoView({ block: 'nearest' }); }, [selected]);

  // Live tracking can fill a slot while you are choosing. Drop choices that are no longer possible.
  useEffect(() => { const now = d && editing === null ? current(d) : null; if (d && now) { const no = blocked(d, now), n = banGroup(d); setSelected((s) => (s.some((x) => no.has(x)) || s.length > n ? s.filter((x) => !no.has(x)).slice(-n) : s)); } }, [d?.slots]);

  if (!d) return <Setup onStart={(x) => { setView('coach'); setSelected([]); setD(x); scrollTo(0, 0); }} />;
  const editStep = editing !== null ? stepsOf(d)[editing]! : null; const turn = editStep ?? step;
  const together = editing !== null ? 1 : banGroup(d), gone = turn ? blocked(d, turn, editing ?? -1) : taken(d);
  const active = editing !== null ? [editing] : Array.from({ length: together }, (_, i) => turnAt(d) + i);
  const also = editing === null ? alsoBanning(d) : [], blind = editing === null && !!turn?.round, rounds = modeOf(d.mode).rounds?.length;
  // A third tap replaces the first of two choices.
  const toggle = (id: number) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(-together));
  const reset = () => { setD(null); setSelected([]); setEditing(null); setConfirmReset(false); scrollTo(0, 0); };
  const back = () => { let x = undo(d); while (x.practice && x.slots.length && current(x)!.side !== x.mySide) x = undo(x); setSelected([]); setD(x); };
  const commit = (ids: number[]) => {
    setD(editing !== null ? replace(d, editing, ids[0]!) : ids.reduce(choose, d));
    setSelected([]); setEditing(null); setView(editing !== null && !step ? 'coach' : view === 'teams' ? 'coach' : view); if (turn?.kind === 'pick') f.set({ lane: '' }); f.set({ q: '' });
    if (scrollY > 0) scrollTo(0, 0);
  };
  const done = isDone(d) && editing === null; const verb = turn?.kind === 'ban' ? 'Ban' : 'Pick';
  // While editing, advise as if that slot were still open.
  const seen = editing !== null ? { ...d, slots: d.slots.map((s, i) => (i === editing ? 0 : s)) } : seenBy(d);
  const sheetHero = sheet !== null && d.slots[sheet] ? c.hero(d.slots[sheet]!) : null; const sheetStep = sheet !== null ? stepsOf(d)[sheet]! : null;

  return (
    <main class={`draft ${done ? 'is-done' : ''}`}>
      <div class="board">
        <Team d={d} side="blue" onSlot={setSheet} active={active} also={also} />
        <Team d={d} side="red" onSlot={setSheet} active={active} also={also} />
        <div class="status">
        <WinBar d={d} />
        <div class={`turn ${turn && !done ? turn.side : ''}`} aria-live="polite">
          <p>{done ? <strong>Draft complete</strong> : editing !== null ? <><strong>Changing {SIDE[turn!.side]} {turn!.kind} {turn!.n}</strong></> : <><strong>{SIDE[step!.side]} {step!.kind === 'ban' ? `bans${together > 1 ? ` ${together}` : ''}` : 'picks'}</strong> <span>{blind ? <>Round {turn!.round} of {rounds}, {auto ? 'coach is choosing' : step!.side === d.mySide ? 'both teams ban now' : watching ? 'reading their bans' : 'now enter their bans'}</> : <>{auto ? 'Coach is choosing' : step!.side === d.mySide ? 'Your turn' : watching ? 'Enemy is choosing' : 'Enter their choice'}, {turnAt(d) + 1} of {stepsOf(d).length}</>}</span></>}</p>
          {editing !== null ? <button type="button" class="btn small" onClick={() => { setEditing(null); setSelected([]); }}>Cancel</button> : <>{!done && turn?.kind === 'ban' && !auto && <button type="button" class="btn small" aria-label="Skip ban" onClick={() => commit([0])}>Skip</button>}<button type="button" class="iconbtn" aria-label="Undo" disabled={!d.slots.length} onClick={back}><Icon name="undo" /></button>{done ? <button type="button" class="btn small" onClick={reset}>New draft</button> : <button type="button" class="iconbtn" aria-label="Reset" onClick={() => (d.slots.length ? setConfirmReset(true) : reset())}><Icon name="reset" /></button>}</>}
        </div>
        </div>
      </div>
      <div class="panel">
        <LivePanel />
        {done ? <Report d={d} /> : <>
          <div class="viewrow"><Segments label="View" value={view} onChange={setView} options={[['coach', 'Coach'], ['heroes', 'All heroes'], ['teams', 'Compare']]} />
            <Pop class="right more" label="Other pages" button={<Icon name="more" />}>{() => <nav class="morelinks" aria-label="Other pages"><a href="#/heroes">Hero database</a><a href="#/meta">Meta</a><a href="#/saved">Saved</a></nav>}</Pop></div>
          {view === 'coach' && <FilterBar f={f} />}
          {view === 'coach' && turn && <Coach d={seen} side={turn.side} kind={turn.kind} f={f} selected={selected} onPick={toggle} />}
          {view === 'heroes' && <HeroGrid f={f} gone={gone} used={blind ? gone : taken(d)} selected={selected} onPick={toggle} />}
          {view === 'teams' && <Compare d={d} />}
        </>}
      </div>
      {!done && turn && !auto && selected.length > 0 && (
        <div class="actionbar">
          {selected.map((id) => <Portrait key={id} hero={c.hero(id)} size={44} />)}
          <p><strong>{selected.map((id) => c.hero(id).name).join(' + ')}</strong>{together > 1 && selected.length < together ? <span class="muted">Tap one more to ban both</span> : selected.length === 1 && <a href={`#/hero/${selected[0]}`}>Matchups and builds</a>}</p>
          <button type="button" class="btn primary" onClick={() => commit(selected)}>{selected.length > 1 ? `Ban ${selected.length}` : `${verb} ${c.hero(selected[0]!).name}`}</button>
        </div>
      )}
      {sheet !== null && sheetStep && (
        <Sheet title={sheetHero ? sheetHero.name : sheetStep.kind === 'ban' ? 'Skipped ban' : 'Open pick'} onClose={() => setSheet(null)}>
          {sheetHero && <div class="sheethero"><Portrait hero={sheetHero} size={72} /><p>{SIDE[sheetStep.side]} {sheetStep.kind} {sheetStep.n}<br /><span class="muted">{sheetHero.roles.join(' / ')}, usually {laneText(sheetHero)}</span></p></div>}
          {sheetHero && sheetStep.kind === 'pick' && <fieldset><legend>Lane in this draft</legend><Segments label="Lane" value={assignLanes(c, picks(d, sheetStep.side), d.lanes).lanes.get(sheetHero.id)!} options={LANES.map((l) => [l, LANE_NAME[l]] as [Lane, string])} onChange={(l) => { const team = picks(d, sheetStep.side); const lanes = { ...d.lanes }; for (const t of team) if (lanes[t] === l) delete lanes[t]; setD({ ...d, lanes: { ...lanes, [sheetHero.id]: l } }); }} /></fieldset>}
          <div class="actions"><button type="button" class="btn primary" onClick={() => { setEditing(sheet); setSelected([]); setView('coach'); setSheet(null); }}>{sheetHero ? 'Change hero' : 'Choose hero'}</button>{sheetHero && <a class="btn" href={`#/hero/${sheetHero.id}`}>Open hero page</a>}</div>
        </Sheet>
      )}
      {confirmReset && <Sheet title="Reset this draft?" onClose={() => setConfirmReset(false)}><p>All {d.slots.length} choices will be cleared.</p><div class="actions"><button type="button" class="btn primary" onClick={reset}>Reset draft</button><button type="button" class="btn" onClick={() => setConfirmReset(false)}>Keep drafting</button></div></Sheet>}
    </main>
  );
}

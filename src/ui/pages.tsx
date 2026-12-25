import { openReview } from './report';
import { useState } from 'preact/hooks';
import type { Hero } from '../types';
import { LANE_NAME, HARD_CC, count, has, isBurst, isDurable, isMobile, isSquishy, isSustain, skillFor } from '../engine/context';
import { matchups, partners, type Edge, type Pair } from '../engine/matchup';
import { metaTable, priorityBans, priorityPicks, underrated, type MetaRow, type Tier } from '../engine/meta';
import { other, picks } from '../engine/draft';
import { ENOUGH, trackRecord, type Result } from '../engine/record';
import { winChance } from '../engine/winrate';
import { useStore, type SavedDraft } from '../store';
import { RankSelect, useFilters } from './filters';
import { BuildCards, BuildRow, Emblem } from './builds';
import { BasisTag, ChangeTag, HeroGrid, Icon, Portrait, RANK_NAME, Reasons, Segments, TierTag, Version, day, laneText, pct, useEngine } from './parts';

export const HeroesPage = () => <main class="page"><div class="pagehead"><h1>Heroes</h1><RankSelect /></div><HeroGrid f={useFilters()} detail onPick={(id) => (location.hash = `#/hero/${id}`)} /></main>;

function traits(h: Hero): { strong: string[]; weak: string[] } {
  const strong: string[] = [], weak: string[] = []; const s = (t: string) => skillFor(h, t);
  if (isDurable(h)) strong.push('Durable enough to stand in front.');
  if (h.bars[1] >= 70) strong.push(`High damage output${isBurst(h) ? ', most of it in short bursts' : ''}.`);
  if (count(h, 'aoecc') >= 2) strong.push(`Controls several enemies at once with ${h.mech.tags.aoecc!.slice(0, 2).join(' and ')}.`);
  else if (HARD_CC.some((t) => has(h, t))) strong.push(`Has hard crowd control in ${HARD_CC.map(s).find(Boolean)}.`);
  if (isMobile(h)) strong.push(`Very mobile, with ${h.mech.tags.dash!.slice(0, 2).join(' and ')}.`);
  if (has(h, 'immune')) strong.push(`Can shrug off control with ${s('immune')}.`);
  if (has(h, 'teamheal')) strong.push(`Heals teammates with ${s('teamheal')}.`); else if (isSustain(h)) strong.push('Recovers HP during fights.');
  if (has(h, 'antidash')) strong.push(`${s('antidash')} punishes enemy dashes.`);
  if (has(h, 'percent') || has(h, 'truedmg')) strong.push(`${s('percent') || s('truedmg')} stays useful against tanks.`);
  if (isSquishy(h)) weak.push('Fragile. Goes down fast when caught.');
  if (!has(h, 'dash')) weak.push('No dash, so bad positioning is punished.');
  if (!has(h, 'immune') && !has(h, 'dash')) weak.push('No way to escape or resist control.');
  if (!HARD_CC.some((t) => has(h, t))) weak.push('No hard crowd control to help the team.');
  if (h.bars[1] <= 40) weak.push('Low damage. Needs teammates to finish kills.');
  if (isSustain(h)) weak.push('Loses value once enemies buy healing reduction.');
  if (h.bars[3] >= 80) weak.push('Hard to play well.');
  const t = h.builds[h.lanes[0]!]?.timeline ?? [];
  if (t.length > 2) { const d = t[t.length - 1]![1] - t[0]![1]; if (d > 0.04) { strong.push('Wins more the longer the match runs.'); weak.push('Weaker in short matches.'); } else if (d < -0.04) { strong.push('Best in short matches.'); weak.push('Falls off in long matches.'); } }
  if (!weak.length) weak.push('No single clear gap. Check the matchups below.');
  return { strong: strong.slice(0, 5), weak: weak.slice(0, 5) };
}

function Rows({ rows, empty }: { rows: (Edge | Pair)[]; empty: string }) {
  const c = useEngine(); if (!rows.length) return <p class="muted">{empty}</p>;
  return <ul class="matchrows">{rows.map((e) => { const h = c.hero(e.b); return <li key={e.b}><a href={`#/hero/${e.b}`}><Portrait hero={h} size={48} /><span><strong>{h.name}</strong><Reasons items={e.reasons.slice(0, 2)} /></span><b class={`num ${e.points > 0 ? 'pos' : 'neg'}`}>{e.points > 0 ? '+' : ''}{e.points.toFixed(1)}</b></a></li>; })}</ul>;
}

export function HeroPage({ id }: { id: number }) {
  const c = useEngine(); const [prefs, setPrefs] = useStore('prefs'); const [draft] = useStore('draft'); const [tab, setTab] = useState<'matchups' | 'builds' | 'skills'>('matchups');
  const h = c.byId.get(id); if (!h) return <main class="page"><h1>Hero not found</h1><a class="btn" href="#/heroes">All heroes</a></main>;
  const m = metaTable(c, prefs.rank).get(id), fav = prefs.favourites.includes(id), x = matchups(c, id, 6), t = traits(h);
  const side = draft && (picks(draft, other(draft.mySide)).includes(id) ? other(draft.mySide) : draft.mySide); const enemies = draft && side ? picks(draft, other(side)) : [];
  const BARS = ['Durability', 'Offense', 'Control', 'Difficulty'];
  return (
    <main class="page hero">
      <div class="pagehead"><button type="button" class="iconbtn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : (location.hash = '#/heroes'))}><Icon name="back" /></button><RankSelect /><button type="button" class="iconbtn" aria-pressed={fav} aria-label={fav ? 'Remove from my heroes' : 'Add to my heroes'} onClick={() => setPrefs({ ...prefs, favourites: fav ? prefs.favourites.filter((f) => f !== id) : [...prefs.favourites, id] })}><Icon name="star" fill={fav} /></button></div>
      <header class="herohead"><Portrait hero={h} size={104} /><div><h1>{h.name}</h1><p>{h.roles.join(' / ')}<br />{laneText(h)} lane{h.lanes.length > 1 ? 's' : ''}<br /><span class="muted">{h.spec.join(', ')}</span></p></div></header>
      <dl class="stats"><div><dt>Tier</dt><dd><TierTag tier={m?.tier} /></dd></div><div><dt>Win rate</dt><dd class="num">{m ? pct(m.win) : 'No data'}</dd></div><div><dt>Share of picks</dt><dd class="num">{m ? pct(m.pick, 2) : 'No data'}</dd></div><div><dt>Ban rate</dt><dd class="num">{m ? pct(m.ban) : 'No data'}</dd></div></dl>
      <p class="muted">{RANK_NAME[prefs.rank]}, last {c.data.meta.windowDays} day{c.data.meta.windowDays > 1 ? 's' : ''} to {day(c.data.meta.updatedAt)}. <BasisTag basis="measured" /> The tier is this app's estimate.</p>
      {h.patch && <p class="patchnote"><ChangeTag change={h.patch.change} /> in {c.data.meta.patch.version}. {h.patch.note}</p>}
      <div class="ratings">{BARS.map((b, i) => <div key={b}><span>{b}</span><i class="bar"><i style={{ width: `${h.bars[i]}%` }} /></i></div>)}</div>
      <div class="twocol"><div><h2>Strengths</h2><ul class="plain">{t.strong.map((s) => <li key={s}>{s}</li>)}</ul></div><div><h2>Weaknesses</h2><ul class="plain">{t.weak.map((s) => <li key={s}>{s}</li>)}</ul></div></div>
      <Segments label="Section" value={tab} onChange={setTab} options={[['matchups', 'Matchups'], ['builds', 'Builds'], ['skills', 'Skills']]} />
      {tab === 'matchups' && <>
        <h2>Good against</h2>{h.good.desc && <p class="quote">{h.good.desc} <BasisTag basis="official" /></p>}<Rows rows={x.good} empty="No clear favourable matchups." />
        <h2>Bad against</h2>{h.bad.desc && <p class="quote">{h.bad.desc} <BasisTag basis="official" /></p>}<Rows rows={x.bad} empty="No clear bad matchups." />
        <h2>Works well with</h2>{h.pair.desc && <p class="quote">{h.pair.desc} <BasisTag basis="official" /></p>}<Rows rows={partners(c, id, 6)} empty="No clear partners." />
        <p class="muted">The number is this app's matchup score. It combines match data, Moonton's list and skill interactions. <BasisTag basis="estimate" /></p></>}
      {tab === 'builds' && <BuildCards key={id} hero={h} enemies={enemies.includes(id) ? [] : enemies} />}
      {tab === 'skills' && <ul class="skills">{h.skills.map((s, i) => <li key={i}><h3>{s.name}</h3>{s.cd && <p class="muted">{s.cd}</p>}<p>{s.desc}</p></li>)}</ul>}
    </main>
  );
}

function Table({ rows }: { rows: MetaRow[] }) {
  const c = useEngine();
  return <table class="metatable"><thead><tr><th scope="col">Hero</th><th scope="col">Win</th><th scope="col">Picks</th><th scope="col">Ban</th></tr></thead><tbody>{rows.map((r) => { const h = c.hero(r.id); return <tr key={r.id}><th scope="row"><a href={`#/hero/${r.id}`}><Portrait hero={h} size={40} /><span>{h.name}<small>{laneText(h)}</small></span><TierTag tier={r.tier} /></a></th><td class="num">{pct(r.win)}</td><td class="num">{pct(r.pick, 2)}</td><td class="num">{pct(r.ban)}</td></tr>; })}</tbody></table>;
}

export function MetaPage() {
  const c = useEngine(); const [prefs] = useStore('prefs'); const [tab, setTab] = useState<'bans' | 'picks' | 'under' | 'tiers' | 'patch'>('bans'); const meta = c.data.meta; const table = metaTable(c, prefs.rank);
  const NOTE = { bans: 'Heroes that cost the most when left open, from win rate and ban rate.', picks: 'Strong heroes that usually survive the ban phase.', under: 'Winning well while few players pick or ban them. Small samples and specialists can inflate these.', tiers: 'Tiers are this app\'s estimate, using only the win, pick and ban rates shown.', patch: `Changes in patch ${meta.patch.version}, from Moonton's patch notes.` };
  const age = (Date.now() - Date.parse(meta.updatedAt)) / 864e5;
  return (
    <main class="page">
      <div class="pagehead"><h1>Meta</h1><RankSelect /></div>
      <p class="lead">Patch {meta.patch.version}, released {day(meta.patch.date)}. Stats cover the last {meta.windowDays} day{meta.windowDays > 1 ? 's' : ''} to {day(meta.updatedAt)}{age > 7 ? '. They may be out of date' : ''}.</p>
      <Segments label="List" value={tab} onChange={setTab} options={[['bans', 'Bans'], ['picks', 'Picks'], ['under', 'Underrated'], ['tiers', 'Tiers'], ['patch', 'Patch']]} />
      <p class="muted">{NOTE[tab]}</p>
      {tab === 'bans' && <Table rows={priorityBans(c, prefs.rank, 12)} />}{tab === 'picks' && <Table rows={priorityPicks(c, prefs.rank, 12)} />}{tab === 'under' && <Table rows={underrated(c, prefs.rank, 12)} />}
      {tab === 'tiers' && (['S', 'A', 'B', 'C', 'D'] as Tier[]).map((t) => <section class="tierrow" key={t}><h2><TierTag tier={t} /></h2><ul>{[...table.values()].filter((r) => r.tier === t).map((r) => { const h = c.hero(r.id); return <li key={r.id}><a href={`#/hero/${r.id}`} title={h.name}><Portrait hero={h} size={52} /><span>{h.name}</span></a></li>; })}</ul></section>)}
      {tab === 'patch' && <ul class="matchrows">{c.data.heroes.filter((h) => h.patch).map((h) => <li key={h.id}><a href={`#/hero/${h.id}`}><Portrait hero={h} size={48} /><span><span class="shead"><strong>{h.name}</strong><ChangeTag change={h.patch!.change} /></span><p>{h.patch!.note}</p></span></a></li>)}</ul>}
    </main>
  );
}

function TrackRecord({ drafts }: { drafts: SavedDraft[] }) {
  const t = trackRecord(drafts.filter((s) => !s.draft.practice)); if (!t.played) return null;
  return (
    <section class="block record" aria-label="Track record">
      <dl class="stats"><div><dt>Played</dt><dd class="num">{t.played}</dd></div><div><dt>You won</dt><dd class="num">{pct(t.won / t.played, 0)}</dd></div><div><dt>Estimated</dt><dd class="num">{pct(t.expected, 0)}</dd></div></dl>
      {(t.ahead.played > 0 || t.behind.played > 0) && <p>{t.ahead.played > 0 && `Draft in your favour: won ${t.ahead.won} of ${t.ahead.played}. `}{t.behind.played > 0 && `Draft against you: won ${t.behind.won} of ${t.behind.played}.`}</p>}
      <p class="muted">{t.played < ENOUGH ? `Too few matches to judge the estimate yet. Around ${ENOUGH} gives a first idea.` : Math.abs(t.won / t.played - t.expected) < 1 / Math.sqrt(t.played) ? 'Your results are in line with the estimates so far.' : `You win ${t.won / t.played > t.expected ? 'more' : 'less'} than the drafts alone suggest.`}</p>
    </section>
  );
}

export function SavedPage() {
  const c = useEngine(); const [drafts, setDrafts] = useStore('drafts'); const [builds, setBuilds] = useStore('builds'); const [, setDraft] = useStore('draft'); const [prefs] = useStore('prefs'); const meta = c.data.meta;
  // Tapping the same button again clears the result. Drafts saved before estimates were stored get one now.
  const mark = (s: SavedDraft, r: Result) => setDrafts(drafts.map((x) => (x === s ? { ...x, result: x.result === r ? undefined : r, estimate: x.estimate ?? winChance(c, x.draft, prefs.rank)[x.draft.mySide] } : x)));
  const old = (p: string) => (p !== meta.patch.version ? <span class="change nerf">Patch {p}</span> : null);
  return (
    <main class="page">
      <h1>Saved</h1>
      <h2>Drafts</h2>
      <TrackRecord drafts={drafts} />
      {drafts.length ? <ul class="savedlist">{drafts.map((s) => <li key={s.draft.id}><div class="faces">{(['blue', 'red'] as const).map((sd) => <span key={sd} class={sd}>{picks(s.draft, sd).map((i) => <Portrait key={i} hero={c.hero(i)} size={30} />)}</span>)}</div><p class="muted">{day(s.savedAt)}, you were {s.draft.mySide === 'blue' ? 'Blue' : 'Red'}{s.estimate !== undefined && `, estimate ${Math.round(s.estimate * 100)}%`} {old(s.patch)}</p><div class="actions">{s.draft.practice ? <span class="muted tag">Practice</span> : (['won', 'lost'] as const).map((r) => <button key={r} type="button" class={`btn small ${r}`} aria-pressed={s.result === r} onClick={() => mark(s, r)}>{r === 'won' ? 'Won' : 'Lost'}</button>)}<span class="gap" />{!s.draft.practice && <button type="button" class="btn small" onClick={() => { openReview(); setDraft(s.draft); location.hash = '#/'; }}>{s.review ? 'See review' : 'Review'}</button>}<button type="button" class="btn small" onClick={() => { setDraft(s.draft); location.hash = '#/'; }}>Open</button><button type="button" class="btn small" onClick={() => setDrafts(drafts.filter((x) => x !== s))}>Delete</button></div></li>)}</ul> : <p class="empty">Finish a draft and tap Save draft to keep it here. After the match, mark it Won or Lost.</p>}
      <h2>Builds</h2>
      {builds.length ? builds.map((s) => { const h = c.hero(s.hero); return <article class="block" key={s.id}><header class="blockhead"><a class="who" href={`#/hero/${h.id}`}><Portrait hero={h} size={40} /><span><strong>{h.name}</strong><small>{s.build.title}, {LANE_NAME[s.build.lane]} {old(s.patch)}</small></span></a><button type="button" class="btn small" onClick={() => setBuilds(builds.filter((x) => x !== s))}>Delete</button></header>{[s.build.boots, ...s.build.core, ...s.build.fill].every((i) => c.data.items[i]) && c.data.emblems[s.build.source.emblem] && s.build.source.talents.every((t) => c.data.talents[t]) ? <><BuildRow build={s.build} enemies={s.against.filter((i) => c.byId.has(i))} /><Emblem emblem={s.build.source.emblem} talents={s.build.source.talents} spell={s.build.source.spell} /></> : <p class="muted">This build uses something that was removed from the game.</p>}</article>; }) : <p class="empty">Open a hero, go to Builds and tap Save.</p>}
      <h2>My heroes</h2>
      {prefs.favourites.length ? <ul class="faverow">{prefs.favourites.filter((i) => c.byId.has(i)).map((i) => <li key={i}><a href={`#/hero/${i}`}><Portrait hero={c.hero(i)} size={52} /><span>{c.hero(i).name}</span></a></li>)}</ul> : <p class="empty">Tap the star on a hero page. The coach can then suggest only heroes you play.</p>}
      <h2>About the data</h2>
      <div class="about">
        <p>Data from <a href={meta.source.url} target="_blank" rel="noreferrer">{meta.source.name}</a>. Game data © Moonton. This is an unofficial fan project and is not affiliated with Moonton.</p>
        <ul class="plain"><li><BasisTag basis="measured" /> Real match statistics. Win, pick and ban rates cover only days since the current patch. Moonton does not publish the dates behind matchup and build figures.</li><li><BasisTag basis="official" /> Written or listed by Moonton.</li><li><BasisTag basis="mechanics" /> Worked out from the current skill descriptions.</li><li><BasisTag basis="estimate" /> This app's own judgement, such as tiers, scores and finishing items.</li></ul>
        <p class="muted">Updated {new Date(meta.updatedAt).toLocaleString()}. Rare hero pairings are scaled down because small samples swing by chance.</p>
        <Version />
      </div>
    </main>
  );
}

import { useState } from 'preact/hooks';
import type { Hero, Lane } from '../types';
import { adapted, buildsFor, buffNote, counterItems, setupsFor, type FullBuild } from '../engine/builds';
import { LANE_NAME, list } from '../engine/context';
import { useStore } from '../store';
import { BasisTag, Icon, Portrait, Segments, img, pct, useEngine } from './parts';

export function ItemIcon({ id, note, mark }: { id: number; note?: string; mark?: boolean }) {
  const i = useEngine().data.items[id]!;
  return <li class={mark ? 'item changed' : 'item'} title={`${i.name}\n${i.attrs}\n${i.effect}`}><img src={img(i.img)} alt="" width="44" height="44" loading="lazy" /><span>{i.name}</span>{note && <small>{note}</small>}</li>;
}

export function BuildRow({ build, enemies = [] }: { build: FullBuild; enemies?: number[] }) {
  const c = useEngine(); const a = adapted(c, build, enemies);
  return (
    <ul class="items">
      <ItemIcon id={a.boots} mark={a.changed.has(a.boots)} note="Boots" />
      {a.core.map((i, n) => <ItemIcon key={i} id={i} note={`Core ${n + 1}`} />)}
      {a.fill.map((i) => <ItemIcon key={i} id={i} mark={a.changed.has(i)} note={a.changed.has(i) ? 'Counter' : 'Finish'} />)}
    </ul>
  );
}

export function Emblem({ emblem, talents, spell }: { emblem: number; talents: number[]; spell: number }) {
  const { data } = useEngine(); const e = data.emblems[emblem]!, s = data.spells[spell]!;
  return (
    <ul class="emblem">
      <li><img src={img(e.img)} alt="" width="36" height="36" loading="lazy" /><span>{e.name === 'All' ? 'Common' : e.name}<small>Emblem</small></span></li>
      {talents.map((t, i) => { const x = data.talents[t]!; return <li key={t} title={x.desc}><img src={img(x.img)} alt="" width="36" height="36" loading="lazy" /><span>{x.name}<small>Talent {i + 1}</small></span></li>; })}
      <li title={s.desc}><img src={img(s.img)} alt="" width="36" height="36" loading="lazy" /><span>{s.name}<small>Spell</small></span></li>
    </ul>
  );
}

function SaveBuild({ hero, build, against }: { hero: number; build: FullBuild; against: number[] }) {
  const c = useEngine(); const [saved, setSaved] = useStore('builds');
  const id = `${hero}:${build.key}:${against.join('.')}`; const on = saved.some((s) => s.id === id);
  return <button type="button" class="btn small" aria-pressed={on} onClick={() => setSaved(on ? saved.filter((s) => s.id !== id) : [{ id, hero, build, against, savedAt: Date.now(), patch: c.data.meta.patch.version }, ...saved])}><Icon name="saved" fill={on} />{on ? 'Saved' : 'Save'}</button>;
}

export function BuildCards({ hero, enemies }: { hero: Hero; enemies: number[] }) {
  const c = useEngine(); const [lane, setLane] = useState<Lane>(hero.lanes[0]!); const [use, setUse] = useState<'general' | 'enemy'>(enemies.length ? 'enemy' : 'general');
  const foe = use === 'enemy' ? enemies : []; const builds = buildsFor(c, hero.id, lane); const main = builds[0]!;
  const situations = counterItems(c, main, foe);
  return (
    <>
      {(hero.lanes.length > 1 || enemies.length > 0) && <div class="stackrow">
        {hero.lanes.length > 1 && <Segments label="Lane" value={lane} onChange={setLane} options={hero.lanes.map((l) => [l, LANE_NAME[l]])} />}
        {enemies.length > 0 && <Segments label="Build for" value={use} onChange={setUse} options={[['enemy', 'Against this draft'], ['general', 'General']]} />}
      </div>}
      {builds.map((b) => (
        <article class="block" key={b.key}>
          <header class="blockhead"><div><h3>{b.title}</h3><p class="muted">{LANE_NAME[b.lane]}. Core items won {pct(b.source.win)} of matches and were used in {pct(b.source.pick)} of this hero's games. <BasisTag basis="measured" /></p></div><SaveBuild hero={hero.id} build={b} against={foe} /></header>
          <BuildRow build={b} enemies={foe} />
          <p class="muted">Boots and finishing items are suggested. <BasisTag basis="estimate" /> {buffNote(b.lane)}</p>
        </article>
      ))}
      <article class="block">
        <h3>{foe.length ? 'Changes for this enemy team' : 'Situational items'}</h3>
        {situations.length ? <ul class="situations">{situations.map((s) => { const i = c.data.items[s.item]!; return <li key={s.item}><img src={img(i.img)} alt="" width="40" height="40" loading="lazy" /><div><strong>{i.name}</strong><p>{s.when}{foe.length ? `: ${list(s.triggers)}` : ''}. {s.why}</p></div></li>; })}</ul> : <p class="muted">Nothing about this enemy team calls for a change. Use the main build.</p>}
        <p class="muted">Based on what each item does in this patch. <BasisTag basis="estimate" /></p>
      </article>
      <article class="block">
        <h3>Emblems and spells</h3>
        {setupsFor(c, hero.id, lane).map((s) => <div class="setup" key={`${s.emblem}${s.talents}${s.spell}`}><p><strong>{s.label}</strong> <span class="muted num">{pct(s.win)} win rate, used {pct(s.pick)}</span></p><Emblem {...s} /></div>)}
        <p class="muted">Setups players really used. <BasisTag basis="measured" /></p>
      </article>
    </>
  );
}

/** One line per hero for the final report. */
export function TeamBuilds({ team, enemies, lanes }: { team: number[]; enemies: number[]; lanes: Map<number, Lane> }) {
  const c = useEngine();
  return <div class="teambuilds">{team.map((id) => { const h = c.hero(id); const b = buildsFor(c, id, lanes.get(id))[0]!; const a = adapted(c, b, enemies); return (
    <details key={id} class="block"><summary><Portrait hero={h} size={44} /><span><strong>{h.name}</strong><small>{LANE_NAME[lanes.get(id)!]}{a.changed.size ? `, ${a.changed.size} counter item${a.changed.size > 1 ? 's' : ''}` : ''}</small></span></summary>
      <BuildRow build={b} enemies={enemies} /><Emblem emblem={b.source.emblem} talents={b.source.talents} spell={b.source.spell} />
      {a.counters.length > 0 && <ul class="reasons">{a.counters.map((x) => <li key={x.item}><strong>{c.data.items[x.item]!.name}.</strong> {x.why}</li>)}</ul>}
      <a class="textlink" href={`#/hero/${id}`}>Open {h.name}</a></details>); })}</div>;
}

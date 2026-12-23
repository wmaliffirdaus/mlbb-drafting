import type { ComponentChildren } from 'preact';
import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Basis, Change, Hero, Rank, Reason } from '../types';
import { Context, LANE_NAME } from '../engine/context';
import { metaTable, type Tier } from '../engine/meta';
import { useStore } from '../store';
import { VERSION, checkNow } from '../update';
import { FilterBar, type Filters } from './filters';

export const Engine = createContext<Context>(null as unknown as Context);
export const useEngine = () => useContext(Engine);
export const RANK_NAME: Record<Rank, string> = { all: 'All ranks', epic: 'Epic', legend: 'Legend', mythic: 'Mythic', honor: 'Mythical Honor', glory: 'Mythical Glory' };
export const pct = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;
export const img = (f: string) => `img/${f}`;
export const day = (t: number | string) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const PATHS = {
  draft: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z',
  heroes: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.6 3.8-5.5 7.500-5.500s6.700 1.900 7.500 5.500',
  meta: 'M5 20V11M12 20V4M19 20v-6',
  saved: 'M6 4h12v16l-6-4.500L6 20z',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  star: 'M12 4l2.500 5.200 5.700.800-4.100 4 1 5.700L12 17l-5.100 2.700 1-5.700-4.100-4 5.700-.800z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.500 4.500',
  reset: 'M5 12a7 7 0 1 0 2.200-5.100M5 4v4h4',
  filter: 'M4 7h16M7 12h10M10 17h4',
  more: 'M5 12h.010M12 12h.010M19 12h.010',
  down: 'M7 10l5 5 5-5',
  ban: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM6.500 6.500l11 11',
};
export const Icon = ({ name, fill }: { name: keyof typeof PATHS; fill?: boolean }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={PATHS[name]} /></svg>
);

export const Portrait = ({ hero, size, class: cls = '' }: { hero: Hero; size?: number; class?: string }) => (
  <img class={`portrait ${cls}`} src={img(hero.img)} alt="" width={size ?? 72} height={size ?? 72} loading="lazy" decoding="async" />
);

const BASIS: Record<Basis, [string, string]> = {
  measured: ['Match data', 'Calculated from real match statistics'],
  official: ['Moonton', 'Listed by Moonton for this hero'],
  mechanics: ['Skills', 'Worked out from this patch\'s skill descriptions'],
  estimate: ['Estimate', 'This app\'s own judgement'],
};
export const BasisTag = ({ basis }: { basis: Basis }) => <span class={`basis ${basis}`} title={BASIS[basis][1]}>{BASIS[basis][0]}</span>;
export const Reasons = ({ items }: { items: Reason[] }) => <ul class="reasons">{items.map((r) => <li key={r.text}>{r.text} <BasisTag basis={r.basis} /></li>)}</ul>;
export const TierTag = ({ tier }: { tier?: Tier }) => (tier ? <span class={`tier t${tier}`} title={`Tier ${tier} (estimate)`}>{tier}</span> : null);
const CHANGE: Record<Change, string> = { buff: 'Buffed', nerf: 'Nerfed', adjust: 'Adjusted', new: 'New' };
export const ChangeTag = ({ change }: { change?: Change }) => (change ? <span class={`change ${change}`}>{CHANGE[change]}</span> : null);
export const laneText = (h: Hero) => h.lanes.map((l) => LANE_NAME[l]).join(' / ');

export function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div class="segments" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div class="sheet-body"><header><h2>{title}</h2><button type="button" class="iconbtn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>{children}</div>
    </dialog>
  );
}

/** Hero grid. Used for picking in a draft and for the database. */
export function HeroGrid({ f, onPick, gone, used = gone, selected = [], detail }: { f: Filters; onPick: (id: number) => void; /** cannot be chosen */ gone?: Set<number>; /** already picked or banned by anyone */ used?: Set<number>; selected?: number[]; detail?: boolean }) {
  const c = useEngine(); const [prefs] = useStore('prefs'); const table = metaTable(c, prefs.rank);
  const { q, role, lane, fav, sort } = f;
  const rows = useMemo(() => {
    const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, ''), t = plain(q);
    return c.data.heroes.filter((h) => (!t || plain(h.name).includes(t) || plain(h.spec.join('')).includes(t)) && (!role || h.roles.includes(role)) && (!lane || h.lanes.includes(lane)) && (!fav || prefs.favourites.includes(h.id)))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'win' ? (table.get(b.id)?.win ?? 0) - (table.get(a.id)?.win ?? 0) : (table.get(b.id)?.score ?? -9) - (table.get(a.id)?.score ?? -9))
      // In a draft, heroes that are gone move to the end so they do not push open ones down.
      .sort((a, b) => +!!used?.has(a.id) - +!!used?.has(b.id));
  }, [c, q, role, lane, fav, sort, prefs, table, used?.size]);
  const first = rows.find((h) => !gone?.has(h.id));
  return (
    <section class="herogrid">
      <FilterBar f={f} full onEnter={() => { if (q && first) onPick(first.id); }} />
      {rows.length ? (
        <div class={detail ? 'dbgrid' : 'pickgrid'}>
          {rows.map((h) => { const m = table.get(h.id); const out = gone?.has(h.id), again = !out && used?.has(h.id); return (
            <button key={h.id} type="button" class={`herocell ${again ? 'again' : ''}`} disabled={out} aria-pressed={detail ? undefined : selected.includes(h.id)} onClick={() => onPick(h.id)} aria-label={`${h.name}, ${h.roles.join(' and ')}${out ? ', already used' : again ? ', banned by the other team' : ''}`}>
              <span class="pic"><Portrait hero={h} /><TierTag tier={m?.tier} /></span>
              <span class="name">{h.name}</span>
              {detail && <span class="sub">{h.roles.join(' / ')}</span>}
              {detail && m && <span class="sub num">{pct(m.win)} win</span>}
            </button>); })}
        </div>
      ) : <p class="empty">{fav && !prefs.favourites.length ? 'You have no saved heroes yet. Open a hero and tap the star.' : 'No heroes match. Try clearing a filter.'}</p>}
    </section>
  );
}

/** Updates are silent in the Android app, so this shows which version is running and lets the player look for a newer one. */
export function Version() {
  const [note, setNote] = useState('');
  return <p class="version"><span class="muted" role="status">{note || `Version ${VERSION}`}</span><button type="button" class="btn small" disabled={note === 'Checking'} onClick={() => { setNote('Checking'); void checkNow().then(setNote); }}>Check for update</button></p>;
}

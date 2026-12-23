import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lane, Rank } from '../types';
import { LANES, LANE_NAME } from '../engine/context';
import { useStore } from '../store';
import { Icon, RANK_NAME } from './parts';

/** A button with a small panel that opens beside it, so the screen behind stays visible and usable. */
export function Pop({ label, button, children, class: cls = '', on }: { label: string; button: ComponentChildren; children: (close: () => void) => ComponentChildren; class?: string; on?: boolean }) {
  const [open, setOpen] = useState(false); const [room, setRoom] = useState(300);
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); btn.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // The page or window can move while this is open, so keep measuring the space below the button.
    const fit = () => setRoom(Math.max(120, innerHeight - btn.current!.getBoundingClientRect().bottom - 12));
    fit(); addEventListener('scroll', fit, { passive: true }); addEventListener('resize', fit);
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { removeEventListener('scroll', fit); removeEventListener('resize', fit); document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const toggle = () => setOpen(!open);
  return (
    <div class={`pop ${cls}`} ref={box}>
      <button ref={btn} type="button" class={`popbtn ${on ? 'on' : ''}`} aria-label={label} aria-expanded={open} onClick={toggle}>{button}</button>
      {open && <div class="poppanel" role="group" aria-label={label} style={{ maxHeight: `${room}px` }}>{children(close)}</div>}
    </div>
  );
}

export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div class="chips" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>;
}

export function RankSelect() {
  const [prefs, setPrefs] = useStore('prefs');
  return (
    <Pop label={`Rank for statistics: ${RANK_NAME[prefs.rank]}`} button={<>{RANK_NAME[prefs.rank]}<Icon name="down" /></>}>
      {(close) => <Chips label="Rank" value={prefs.rank} options={Object.entries(RANK_NAME) as [Rank, string][]} onChange={(rank) => { setPrefs({ ...prefs, rank }); close(); }} />}
    </Pop>
  );
}

export type Sort = 'tier' | 'win' | 'name';
export function useFilters() {
  const [f, setF] = useState({ q: '', role: '', lane: '' as Lane | '', fav: false, sort: 'tier' as Sort });
  return { ...f, set: (x: Partial<typeof f>) => setF((old) => ({ ...old, ...x })) };
}
export type Filters = ReturnType<typeof useFilters>;

const ROLES = ['Tank', 'Fighter', 'Assassin', 'Mage', 'Marksman', 'Support'];
/** One row: search, a button per lane, then everything used less often behind a single filter button. */
export function FilterBar({ f, full, onEnter }: { f: Filters; full?: boolean; onEnter?: () => void }) {
  const [searching, setSearching] = useState(!!f.q); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (searching && !f.q) input.current?.focus({ preventScroll: true }); }, [searching]);
  const star = <button type="button" class="iconbtn" aria-pressed={f.fav} aria-label="Only my heroes" onClick={() => f.set({ fav: !f.fav })}><Icon name="star" fill={f.fav} /></button>;
  if (full && searching) return (
    <div class="filterbar">
      <label class="search"><Icon name="search" /><span class="sr">Search heroes</span><input ref={input} type="search" value={f.q} placeholder="Search heroes" autocomplete="off" enterkeyhint="done" onInput={(e) => f.set({ q: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); onEnter?.(); } }} /></label>
      <button type="button" class="iconbtn" aria-label="Close search" onClick={() => { f.set({ q: '' }); setSearching(false); }}><Icon name="close" /></button>
    </div>
  );
  return (
    <div class="filterbar">
      {full && <button type="button" class="iconbtn" aria-label="Search heroes" onClick={() => setSearching(true)}><Icon name="search" /></button>}
      <div class="lanes" role="group" aria-label="Lane">{(['', ...LANES] as const).map((l) => <button key={l} type="button" aria-pressed={f.lane === l} onClick={() => f.set({ lane: f.lane === l ? '' : l })}>{l ? LANE_NAME[l] : 'All'}</button>)}</div>
      {full ? (
        <Pop class="right" label="Role and order" on={!!f.role || f.fav || f.sort !== 'tier'} button={<Icon name="filter" />}>
          {() => <>
            <Chips label="Role" value={f.role} options={ROLES.map((r) => [r, r])} onChange={(role) => f.set({ role: role === f.role ? '' : role })} />
            <Chips label="Order" value={f.sort} options={[['tier', 'By tier'], ['win', 'Win rate'], ['name', 'A to Z']]} onChange={(sort) => f.set({ sort })} />
            <Chips label="Show" value={f.fav ? 'fav' : 'all'} options={[['all', 'All heroes'], ['fav', 'My heroes']]} onChange={(v) => f.set({ fav: v === 'fav' })} />
          </>}
        </Pop>
      ) : star}
    </div>
  );
}

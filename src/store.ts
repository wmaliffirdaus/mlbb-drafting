import { useEffect, useState } from 'preact/hooks';
import type { Rank } from './types';
import type { Draft } from './engine/draft';
import type { FullBuild } from './engine/builds';
import type { Played } from './engine/record';
import type { Review } from './engine/review';

export interface Prefs { rank: Rank; favourites: number[] }
export interface SavedDraft extends Played { review?: Review; draft: Draft; savedAt: number; name: string; patch: string }
export interface SavedBuild { id: string; hero: number; build: FullBuild; savedAt: number; patch: string; against: number[] }
interface Shape { prefs: Prefs; draft: Draft | null; drafts: SavedDraft[]; builds: SavedBuild[] }

const INITIAL: Shape = { prefs: { rank: 'mythic', favourites: [] }, draft: null, drafts: [], builds: [] };
const key = (k: string) => `draft-coach:${k}`;
const listeners = new Set<() => void>();
const state = Object.fromEntries((Object.keys(INITIAL) as (keyof Shape)[]).map((k) => {
  try { const v = localStorage.getItem(key(k)); return [k, v ? (k === 'prefs' ? { ...INITIAL.prefs, ...JSON.parse(v) } : JSON.parse(v)) : INITIAL[k]]; } catch { return [k, INITIAL[k]]; }
})) as unknown as Shape;

export const get = <K extends keyof Shape>(k: K): Shape[K] => state[k];
export function set<K extends keyof Shape>(k: K, value: Shape[K]) {
  state[k] = value;
  try { localStorage.setItem(key(k), JSON.stringify(value)); } catch { /* storage full or blocked: keep going in memory */ }
  listeners.forEach((l) => l());
}
export function useStore<K extends keyof Shape>(k: K): [Shape[K], (v: Shape[K]) => void] {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); listeners.add(l); return () => void listeners.delete(l); }, []);
  return [state[k], (v) => set(k, v)];
}

/** Removes anything saved that refers to a hero this data does not know. */
export function dropUnknown(known: (id: number) => boolean) {
  const ok = (d: Draft) => Array.isArray(d.slots) && d.slots.every((s) => s === 0 || known(s));
  if (state.draft && !ok(state.draft)) set('draft', null);
  if (state.drafts.some((d) => !ok(d.draft))) set('drafts', state.drafts.filter((d) => ok(d.draft)));
  if (state.builds.some((b) => !known(b.hero))) set('builds', state.builds.filter((b) => known(b.hero)));
}

export function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [r, setR] = useState(read);
  useEffect(() => { const f = () => { setR(read()); }; addEventListener('hashchange', f); /* the address may have changed before we listened */ f(); return () => removeEventListener('hashchange', f); }, []);
  return r;
}

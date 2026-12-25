import { useEffect, useState } from 'preact/hooks';
import type { Context } from '../engine/context';
import { stepsOf } from '../engine/draft';
import { get, set } from '../store';
import { savedFrom } from '../ui/report';
import { count, type Names, type Reading } from './layout';
import { Tracker, swapSide } from './track';
import { Reader, type Answer } from './reader';
// The build puts a hash in this name, so a new app can never load an older picture file while the site is updating.
import sheet from './reader.webp?url';
import type { Ask, Reply } from './worker';

/** Provided by the Android app only. In a browser this is missing and nothing here runs. */
interface Screen { start(): void; stop(): void; running(): boolean; frame(): string; saveSamples(count: number): void; samplesLeft(): number }
declare global { interface Window { DraftScreen?: Screen } }
export const screen = () => window.DraftScreen;

export interface Live { on: boolean; saving: number; black: boolean; wide: boolean; /** Heroes readable right now. */ seen: number; /** We know which side the player is on. */ side: boolean; /** Enemy pick slots behind another window. */ hidden: number; /** The loading screen has confirmed the line-up. */ final: boolean; /** Why the last picture could not be read. */ error: string; /** Time to read one picture. */ ms: number; /** Size and reader of the last picture, shown while waiting so that problems can be reported. */ note: string }
let live: Live = { on: false, saving: 0, black: false, wide: false, seen: 0, side: false, hidden: 0, final: false, error: '', ms: 0, note: '' };
const listeners = new Set<() => void>();
export const getLive = () => live;
export function useLive(): Live {
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((n) => n + 1); listeners.add(f); return () => void listeners.delete(f); }, []);
  return live;
}
function update(next: Live) { if (JSON.stringify(next) !== JSON.stringify(live)) { live = next; listeners.forEach((f) => f()); } }

const worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const tracker = new Tracker();
export function swap() { const d = get('draft'); if (!d) return; tracker.sideFixed = true; set('draft', swapSide(d)); update({ ...live, side: true }); }

let started = false;
/** Watches for as long as the app is open, on every page. */
export function startTracking(c: Context) {
  const app = screen(); if (!app || started) return; started = true;
  let last: Reading | null = null;
  const heroes = { ids: c.data.heroes.map((h) => h.id), sheet: new URL(sheet, document.baseURI).href };
  // Reading a picture takes a while on a phone, so it happens off the main thread. If that fails, the page does it.
  let eyes: Worker | null = null, own: Reader | null = null, answered = false, empty = 0;
  const open = () => { eyes = worker(); eyes.postMessage({ heroes } satisfies Ask); };
  const giveUp = () => { eyes?.terminate(); eyes = null; own ??= new Reader(heroes); };
  try { open(); } catch { giveUp(); }
  const look = async (jpeg: string, names: boolean): Promise<Answer> => {
    if (own) return own.read(jpeg, names);
    try {
      return await new Promise<Answer>((done, fail) => {
        const w = eyes!, late = setTimeout(() => fail(new Error('reader did not answer')), answered ? 15_000 : 25_000);
        w.onmessage = (e: MessageEvent<Reply>) => { clearTimeout(late); if ('failed' in e.data) fail(new Error(e.data.failed)); else { answered = true; done(e.data); } };
        w.onerror = (e) => { clearTimeout(late); fail(new Error(e.message || 'reader did not start')); };
        w.postMessage({ jpeg, names } satisfies Ask);
      });
    } catch (e) { console.warn('Reading moved to the page:', e); giveUp(); return own!.read(jpeg, names); }
  };
  const tick = async () => {
    const next: Live = { ...live };
    try {
      next.on = app.running(); next.saving = app.samplesLeft();
      if (!next.on) { next.black = next.wide = false; next.seen = next.hidden = 0; next.error = ''; last = null; }
      const jpeg = next.on ? app.frame() : ''; let names: Names | null = null;
      if (jpeg) {
        if (!next.note) update({ ...next, note: 'Getting ready' });
        const a = await look(jpeg, tracker.wantsNames(get('draft')));
        names = a.names; next.error = ''; next.ms = a.ms; next.note = `Checked ${a.size}, ${(a.ms / 1000).toFixed(1)} s${own ? ', page' : ''}`; next.black = a.black; next.wide = a.wide; last = a.reading; next.seen = count(last) || (last?.mates?.heroes.flat().length ?? 0); next.hidden = last?.enemy.hidden?.filter(Boolean).length ?? 0;
        // A reader that never finds anything may be broken without knowing it. The page's own way is slower but proven.
        if (next.seen || !next.wide) empty = 0; else if (!own && ++empty >= 12) giveUp();
      }
      if (names) { const d = get('draft'), f = d && tracker.confirm(d, names); if (f && f !== d) set('draft', f); }
      // No new picture means the screen has not changed, so the last reading still holds.
      if (last) {
        const d = get('draft'), u = tracker.update(d, last);
        if (u && u !== d) {
          // A new match replaces the finished draft on screen, so keep that one under Saved.
          if (d && u.id !== d.id && d.slots.length === stepsOf(d).length && !get('drafts').some((x) => x.draft.id === d.id)) set('drafts', [savedFrom(c, d, get('prefs').rank), ...get('drafts')]);
          set('draft', u);
        }
      }
    } catch (e) { next.error = String(e).replace(/^Error: /, '').slice(0, 120); }
    next.side = tracker.sideKnown; next.final = tracker.final; update(next);
    setTimeout(tick, 500);
  };
  void tick();
}

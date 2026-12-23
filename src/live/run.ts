import { useEffect, useState } from 'preact/hooks';
import type { Context } from '../engine/context';
import { isDone } from '../engine/draft';
import { get, set } from '../store';
import { savedFrom } from '../ui/report';
import { count, type Reading } from './layout';
import { Tracker, swapSide } from './track';
import { Reader, type Answer } from './reader';
import type { Ask, Reply } from './worker';

/** Provided by the Android app only. In a browser this is missing and nothing here runs. */
interface Screen { start(): void; stop(): void; running(): boolean; frame(): string; saveSamples(count: number): void; samplesLeft(): number }
declare global { interface Window { DraftScreen?: Screen } }
export const screen = () => window.DraftScreen;

export interface Live { on: boolean; saving: number; black: boolean; wide: boolean; /** Heroes readable right now. */ seen: number; /** We know which side the player is on. */ side: boolean; /** Why the last picture could not be read. */ error: string; /** Time to read one picture. */ ms: number }
let live: Live = { on: false, saving: 0, black: false, wide: false, seen: 0, side: false, error: '', ms: 0 };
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
  const url = (f: string) => (f ? new URL(`img/${f}`, document.baseURI).href : ''), heroes = c.data.heroes.map((h) => ({ id: h.id, img: url(h.img), art: url(h.art) }));
  // Reading a picture takes a while on a phone, so it happens off the main thread. If that fails, the page does it.
  let eyes: Worker | null = null, own: Reader | null = null;
  const open = () => { eyes = worker(); eyes.postMessage({ heroes } satisfies Ask); };
  const giveUp = () => { eyes?.terminate(); eyes = null; own ??= new Reader(heroes); };
  try { open(); } catch { giveUp(); }
  const look = async (jpeg: string): Promise<Answer> => {
    if (own) return own.read(jpeg);
    try {
      return await new Promise<Answer>((done, fail) => {
        const w = eyes!, late = setTimeout(() => fail(new Error('reader did not answer')), 45_000);
        w.onmessage = (e: MessageEvent<Reply>) => { clearTimeout(late); if ('failed' in e.data) fail(new Error(e.data.failed)); else done(e.data); };
        w.onerror = (e) => { clearTimeout(late); fail(new Error(e.message || 'reader did not start')); };
        w.postMessage({ jpeg } satisfies Ask);
      });
    } catch (e) { giveUp(); throw e; }
  };
  const tick = async () => {
    const next: Live = { ...live };
    try {
      next.on = app.running(); next.saving = app.samplesLeft();
      if (!next.on) { next.black = next.wide = false; next.seen = 0; next.error = ''; last = null; }
      const jpeg = next.on ? app.frame() : '';
      if (jpeg) {
        const a = await look(jpeg);
        next.error = ''; next.ms = a.ms; next.black = a.black; next.wide = a.wide; last = a.reading; next.seen = count(last);
      }
      // No new picture means the screen has not changed, so the last reading still holds.
      if (last) {
        const d = get('draft'), u = tracker.update(d, last);
        if (u && u !== d) {
          // A new match replaces the finished draft on screen, so keep that one under Saved.
          if (d && u.id !== d.id && isDone(d) && !get('drafts').some((x) => x.draft.id === d.id)) set('drafts', [savedFrom(c, d, get('prefs').rank), ...get('drafts')]);
          set('draft', u);
        }
      }
    } catch (e) { next.error = String(e).replace(/^Error: /, '').slice(0, 120); }
    next.side = tracker.sideKnown; update(next);
    setTimeout(tick, 500);
  };
  void tick();
}

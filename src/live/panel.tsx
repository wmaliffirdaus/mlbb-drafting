import { useEffect, useRef, useState } from 'preact/hooks';
import { get, set } from '../store';
import { useEngine } from '../ui/parts';
import type { Context } from '../engine/context';
import { LAYOUT, readScreen, type Reading } from './layout';
import { makeRef, type Pixels, type Ref } from './match';
import { Tracker } from './track';

/** Provided by the Android app only. In a browser this is missing and the panel stays hidden. */
interface Screen { start(): void; stop(): void; running(): boolean; frame(): string; saveSamples(count: number): void; samplesLeft(): number }
declare global { interface Window { DraftScreen?: Screen } }
const SAMPLES = 40;

async function pixels(src: string): Promise<Pixels> {
  const img = new Image(); img.src = src; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0); return g.getImageData(0, 0, cv.width, cv.height);
}
let refs: Promise<Ref[]> | null = null;
const loadRefs = (c: Context) => (refs ??= Promise.all(c.data.heroes.map(async (h) => makeRef(h.id, await pixels(`img/${h.img}`)))).catch((e) => { refs = null; throw e; }));
/** Some games block capture, and then every picture is black. */
function isBlack(p: Pixels) { for (let i = 0; i < p.data.length; i += 4 * 97) if (p.data[i]! + p.data[i + 1]! + p.data[i + 2]! > 40) return false; return true; }

const tracker = new Tracker();
type State = { on: boolean; saving: number; black: boolean; shape: 'none' | 'wide' | 'tall' };

export function LivePanel() {
  const app = window.DraftScreen; const c = useEngine(); const shot = useRef<HTMLImageElement>(null); const last = useRef<Reading | null>(null);
  const [s, setS] = useState<State>({ on: !!app?.running(), saving: app?.samplesLeft() ?? 0, black: false, shape: 'none' });
  useEffect(() => {
    if (!app) return;
    let stopped = false, timer = 0, now: State = s;
    const tick = async () => {
      try {
        const next: State = { ...now, on: app.running(), saving: app.samplesLeft() };
        if (!next.on) { next.black = false; next.shape = 'none'; last.current = null; }
        const jpeg = next.on ? app.frame() : '';
        if (jpeg) {
          const src = `data:image/jpeg;base64,${jpeg}`, p = await pixels(src);
          next.black = isBlack(p); next.shape = p.width > p.height ? 'wide' : 'tall'; if (shot.current) shot.current.src = src;
          last.current = LAYOUT && next.shape === 'wide' && !next.black ? readScreen(p, LAYOUT, await loadRefs(c), get('draft')?.mySide ?? 'blue') : null;
        }
        // No new picture means the screen has not changed, so the last reading still holds.
        const d = get('draft'); if (d && !d.practice && last.current) { const u = tracker.update(d, last.current); if (u !== d) set('draft', u); }
        if (!stopped && JSON.stringify(next) !== JSON.stringify(now)) setS((now = next));
      } catch { /* one unreadable picture: try the next */ }
      if (!stopped) timer = window.setTimeout(tick, 600);
    };
    void tick(); return () => { stopped = true; clearTimeout(timer); };
  }, []);
  if (!app) return null;
  const text = !s.on ? 'Not watching. Tap Start, then share only Mobile Legends.' : s.black ? 'The picture is black. The game or phone is blocking capture.' : s.saving ? `Saving draft pictures, ${s.saving} left.` : s.shape === 'wide' ? (LAYOUT ? 'Tracking your draft.' : 'I can see the game.') : 'Waiting for the game.';
  return (
    <section class="live" aria-label="Screen tracking">
      {s.on && <img ref={shot} alt="What the app sees now" />}
      <p role="status"><strong>{text}</strong>{!LAYOUT && <span class="muted">Automatic picks are not ready yet. Save pictures of one draft so they can be set up.</span>}</p>
      <div class="actions">
        {s.on && !LAYOUT && <button type="button" class="btn small" onClick={() => app.saveSamples(s.saving ? 0 : SAMPLES)}>{s.saving ? 'Stop saving' : 'Save pictures'}</button>}
        <button type="button" class={`btn small ${s.on ? '' : 'primary'}`} onClick={() => (s.on ? app.stop() : app.start())}>{s.on ? 'Stop' : 'Start'}</button>
      </div>
    </section>
  );
}

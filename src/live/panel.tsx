import { useEffect, useState } from 'preact/hooks';
import { useStore } from '../store';
import { getLive, onLive, screen, swap } from './run';

const SAMPLES = 40;
export function LivePanel() {
  const app = screen(); const [, redraw] = useState(0); const [d] = useStore('draft');
  useEffect(() => onLive(() => redraw((n) => n + 1)), []);
  if (!app) return null;
  const s = getLive(), ours = d && !d.practice;
  const text = !s.on ? 'Automatic tracking is off' : s.black ? 'The picture is black. The game or phone is blocking capture.' : s.seen ? 'Tracking' : 'Waiting for a draft';
  return (
    <section class="live" aria-label="Automatic tracking">
      <p role="status"><strong>{text}</strong>{s.saving > 0 ? <span class="muted">Saving, {s.saving} left</span> : s.on && s.seen > 0 && <span class="muted">{s.seen} heroes read</span>}{!s.on && <span class="muted">Tap Start and share your screen.</span>}</p>
      <div class="actions">
        {s.on && ours && <button type="button" class="btn small" onClick={swap} aria-label={`You are ${d.mySide}. Swap sides`}>{d.mySide === 'blue' ? 'You: Blue' : 'You: Red'}</button>}
        {s.on && <button type="button" class="btn small" onClick={() => app.saveSamples(s.saving ? 0 : SAMPLES)}>{s.saving ? 'End save' : 'Save pics'}</button>}
        <button type="button" class={`btn small ${s.on ? '' : 'primary'}`} onClick={() => (s.on ? app.stop() : app.start())}>{s.on ? 'Stop' : 'Start'}</button>
      </div>
    </section>
  );
}

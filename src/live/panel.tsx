import { useStore } from '../store';
import { screen, swap, useLive } from './run';

const SAMPLES = 40;
export function LivePanel() {
  const app = screen(), s = useLive(); const [d] = useStore('draft');
  if (!app) return null;
  const ours = d && !d.practice;
  const text = !s.on ? 'Automatic tracking is off' : s.black ? 'The picture is black. The game or phone is blocking capture.' : s.error ? 'Could not read the screen' : s.seen ? 'Tracking' : s.final && ours ? 'Line-up confirmed' : 'Waiting for a draft';
  return (
    <section class="live" aria-label="Automatic tracking">
      <p role="status"><strong>{text}</strong>{s.saving > 0 ? <span class="muted">Saving, {s.saving} left</span> : s.on && (s.error ? <span class="muted">{s.error}</span> : s.seen > 0 ? <span class="muted">{s.hidden > 1 ? 'Enemy hidden, move this window' : `${s.seen} heroes read`}</span> : !(s.final && ours) && s.note && <span class="muted">{s.note}</span>)}{!s.on && <span class="muted">Tap Start and share your screen.</span>}</p>
      <div class="actions">
        {s.on && ours && <button type="button" class="btn small" onClick={swap} aria-label={s.side ? `You are ${d.mySide}. Swap sides` : 'Your side is found at the first pick. Swap sides'}>{!s.side ? 'Side: auto' : d.mySide === 'blue' ? 'You: Blue' : 'You: Red'}</button>}
        {s.on && <button type="button" class="btn small" onClick={() => app.saveSamples(s.saving ? 0 : SAMPLES)}>{s.saving ? 'End save' : 'Save pics'}</button>}
        <button type="button" class={`btn small ${s.on ? '' : 'primary'}`} onClick={() => (s.on ? app.stop() : app.start())}>{s.on ? 'Stop' : 'Start'}</button>
      </div>
    </section>
  );
}

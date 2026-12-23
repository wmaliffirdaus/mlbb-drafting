import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './style.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';
import type { Bundle } from './types';
import { Context } from './engine/context';
import { dropUnknown, get, useRoute } from './store';
import { isDone } from './engine/draft';
import { getLive, screen, startTracking } from './live/run';
import { DraftPage } from './ui/draft';
import { HeroPage, HeroesPage, MetaPage, SavedPage } from './ui/pages';
import { Engine, Icon } from './ui/parts';

const TABS = [['', 'Draft', 'draft'], ['heroes', 'Heroes', 'heroes'], ['meta', 'Meta', 'meta'], ['saved', 'Saved', 'saved']] as const;

let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;
let announce = () => {};
/** Switches to the new version, then reloads. A page open since the first install gets no takeover signal, so watch the new worker itself. */
async function applyNow() {
  const next = (await navigator.serviceWorker.getRegistration())?.waiting;
  if (!next) { location.reload(); return; }
  next.addEventListener('statechange', () => { if (next.state === 'activated') location.reload(); });
  void applyUpdate?.(true);
}
applyUpdate = registerSW({
  onNeedRefresh: () => {
    // The Android app updates itself, unless a draft is under way. Drafts are stored, and screen sharing carries on.
    const d = get('draft'); if (screen() && getLive().seen === 0 && (!d?.slots.length || isDone(d))) void applyNow(); else announce();
  },
  // An installed app can stay open for days, so look for new patch data whenever it comes back to the front.
  // The floating window may never be hidden or closed, so also look every few minutes.
  onRegisteredSW: (_url, reg) => { if (!reg) return; const look = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); }; document.addEventListener('visibilitychange', look); setInterval(look, 5 * 60_000); },
});

function App() {
  const route = useRoute(); const [engine, setEngine] = useState<Context | null>(null); const [error, setError] = useState(false); const [update, setUpdate] = useState(false);
  const load = () => { setError(false); fetch('data/mlbb.json').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((b: Bundle) => { const c = new Context(b); dropUnknown((id) => c.byId.has(id)); setEngine(c); startTracking(c); }).catch(() => setError(true)); };
  useEffect(() => { announce = () => setUpdate(true); load(); }, []);
  useEffect(() => { scrollTo(0, 0); }, [route.join('/')]);
  const at = route[0] === 'hero' ? 'heroes' : route[0] ?? '';
  if (!engine) return <main class="page boot">{error ? <><h1>Hero data did not load</h1><p>Check your connection and try again. After one successful visit the app works offline.</p><button type="button" class="btn primary" onClick={load}>Try again</button></> : <p class="muted" role="status">Loading hero data</p>}</main>;
  const stale = (Date.now() - Date.parse(engine.data.meta.updatedAt)) / 864e5 > 7;
  return (
    <Engine.Provider value={engine}>
      <nav class="tabs" aria-label="Main">{TABS.map(([path, name, icon]) => <a key={path} href={`#/${path}`} aria-current={at === path ? 'page' : undefined}><Icon name={icon} /><span>{name}</span></a>)}</nav>
      {stale && <p class="notice" role="status">These stats are more than a week old and may not match the live game.</p>}
      {route[0] === 'hero' ? <HeroPage key={route[1]} id={Number(route[1])} /> : at === 'heroes' ? <HeroesPage /> : at === 'meta' ? <MetaPage /> : at === 'saved' ? <SavedPage /> : <DraftPage />}
      {update && <div class="toast" role="status"><p>New data or features are ready. Your draft is kept.</p><button type="button" class="btn small primary" onClick={applyNow}>Update</button></div>}
    </Engine.Provider>
  );
}
render(<App />, document.getElementById('app')!);

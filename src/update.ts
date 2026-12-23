import { registerSW } from 'virtual:pwa-register';

let apply: ((reload?: boolean) => Promise<void>) | null = null;
const registration = async () => ('serviceWorker' in navigator ? navigator.serviceWorker.getRegistration() : undefined);

/** Switches to the new version, then reloads. A page open since the first install gets no takeover signal, so watch the new worker itself. */
export async function applyNow() {
  const next = (await registration())?.waiting;
  if (!next) { location.reload(); return; }
  next.addEventListener('statechange', () => { if (next.state === 'activated') location.reload(); });
  void apply?.(true);
}
/** Calls `ready` when a new version has been stored and only needs a reload. */
export function watchUpdates(ready: () => void) {
  apply = registerSW({
    onNeedRefresh: ready,
    // An installed app can stay open for days, so look for new patch data whenever it comes back to the front.
    // The floating window may never be hidden or closed, so also look every few minutes.
    onRegisteredSW: (_url, reg) => { if (!reg) return; const look = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); }; document.addEventListener('visibilitychange', look); setInterval(look, 5 * 60_000); },
  });
}
/** Looks for a new version now and installs it. Resolves with what to tell the player when nothing was installed. */
export async function checkNow(): Promise<string> {
  try {
    if (!navigator.onLine) throw new Error('offline');
    const reg = await registration(); if (!reg) return 'Close and reopen the app to update';
    await reg.update(); const next = reg.installing;
    if (next) await new Promise<void>((done, fail) => next.addEventListener('statechange', () => { if (next.state === 'redundant') fail(new Error('install failed')); else if (next.state !== 'installing') done(); }));
    if (!reg.waiting) return 'You have the newest version';
    await applyNow(); return 'Updating';
  } catch { return 'Could not check. Is the internet on?'; }
}
/** When this version was published, in the player's own time. */
export const VERSION = __VERSION__ && new Date(__VERSION__).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

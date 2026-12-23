export type Result = 'won' | 'lost';
export interface Played { result?: Result; /** Win estimate for the player's team when the draft was saved, 0-1. */ estimate?: number }

/** How results compare with the estimates. Only drafts with both a result and an estimate count. */
export function trackRecord(drafts: Played[]) {
  const done = drafts.filter((d): d is Required<Played> => !!d.result && d.estimate !== undefined);
  const wins = (x: Required<Played>[]) => x.filter((d) => d.result === 'won').length;
  const ahead = done.filter((d) => Math.round(d.estimate * 100) > 50), behind = done.filter((d) => Math.round(d.estimate * 100) < 50);
  return {
    played: done.length, won: wins(done),
    expected: done.length ? done.reduce((t, d) => t + d.estimate, 0) / done.length : 0,
    ahead: { played: ahead.length, won: wins(ahead) }, behind: { played: behind.length, won: wins(behind) },
  };
}
/** Below this, luck can easily explain any gap. */
export const ENOUGH = 30;

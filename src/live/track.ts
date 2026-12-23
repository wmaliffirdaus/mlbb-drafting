import { blocked, stepsOf, type Draft } from '../engine/draft';
import type { Reading } from './layout';

/** Turns readings into draft changes. A hero must be read the same way several times in a row before it counts. */
export class Tracker {
  private streak = new Map<number, { hero: number; n: number }>();
  /** What this tracker wrote, so it never overwrites a correction made by hand. */
  private wrote = new Map<number, number>();
  private draftId = '';
  constructor(private readonly need = 2) {}

  /** Returns the same object when nothing changed. */
  update(d: Draft, r: Reading): Draft {
    if (d.id !== this.draftId) { this.streak.clear(); this.wrote.clear(); this.draftId = d.id; }
    const steps = stepsOf(d); let slots = d.slots, changed = false;
    steps.forEach((step, i) => {
      const hero = r[step.side][step.kind === 'ban' ? 'bans' : 'picks'][step.n - 1] ?? null;
      if (hero === null) { this.streak.delete(i); return; }
      const s = this.streak.get(i), n = s?.hero === hero ? s.n + 1 : 1; this.streak.set(i, { hero, n });
      const now = slots[i] ?? 0; if (now === hero) return;
      const mine = now === 0 || this.wrote.get(i) === now;
      // Replacing a hero needs more proof than filling a gap: players hover over heroes before locking in.
      if (!mine || n < (now === 0 ? this.need : this.need + 1)) return;
      // Earlier turns that could not be read stay open as 0 and are filled in when they become readable.
      const next = Array.from({ length: Math.max(slots.length, i + 1) }, (_, k) => slots[k] ?? 0);
      if (blocked({ ...d, slots: next }, step, i).has(hero)) return;
      next[i] = hero; slots = next; this.wrote.set(i, hero); changed = true;
    });
    return changed ? { ...d, slots } : d;
  }
}

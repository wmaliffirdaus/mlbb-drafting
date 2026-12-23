import type { Side } from '../types';
import { isDone, modeOf, newDraft, other, stepsOf, type Draft, type ModeId, type Step } from '../engine/draft';
import type { Reading, TeamReading } from './layout';

const BAN_MODES: [number, ModeId][] = [[3, 'epic'], [4, 'legend'], [5, 'mythic']];
const banCount = (m: ModeId) => modeOf(m).steps.filter((s) => s.kind === 'ban').length / 2;
const slotKey = (mine: boolean, kind: Step['kind'], n: number) => `${mine ? 'mine' : 'enemy'} ${kind} ${n}`;
const empty = (): Reading => ({ mine: { bans: [], picks: [] }, enemy: { bans: [], picks: [] } });

/** Same heroes in the same places, under another mode or with the other side picking first. */
export function reshape(d: Draft, mode: ModeId, mySide: Side): Draft {
  const had = new Map(stepsOf(d).map((s, i) => [slotKey(s.side === d.mySide, s.kind, s.n), d.slots[i] ?? 0]));
  const next: Draft = { ...d, mode, mySide, order: 3, slots: [] };
  next.slots = stepsOf(next).map((s) => had.get(slotKey(s.side === mySide, s.kind, s.n)) ?? 0);
  while (next.slots.length && !next.slots[next.slots.length - 1]) next.slots.pop();
  return next;
}

/** Turns readings into a draft. A hero must be read the same way several times in a row before it counts. */
export class Tracker {
  private streak = new Map<string, { hero: number; n: number }>();
  /** What this tracker wrote, so it never overwrites a correction made by hand. */
  private wrote = new Map<string, number>();
  private draftId = '';
  private votes = new Map<string, Side>();
  /** Set once the player has swapped sides by hand. */
  sideFixed = false;
  /** False until the first picks show who goes first, or the player has said so. */
  get sideKnown() { return this.sideFixed || this.votes.size > 0; }
  constructor(private readonly need = 2, private readonly startMode: ModeId = 'mythic') {}

  /** Returns the same object when nothing changed, and a draft with a new id when a new match has started. */
  update(d: Draft | null, r: Reading): Draft | null {
    const seen = this.steady(r), bans = [...seen.mine.bans, ...seen.enemy.bans].filter((x): x is number => x !== null);
    if (d?.practice) return d;
    if (!d || this.isNewMatch(d, seen)) {
      // Two sure bans in the right places do not happen on any other screen.
      if (bans.length < 2) return d;
      d = newDraft(this.startMode, 'blue', false); this.begin(d.id);
    }
    if (d.id !== this.draftId) { this.begin(d.id); }
    const mode = this.modeFor(d, seen), side = this.sideFor(d, seen);
    if (mode !== d.mode || side !== d.mySide) d = reshape(d, mode, side);
    return this.fill(d, r);
  }

  private begin(id: string) { this.wrote.clear(); this.votes.clear(); this.draftId = id; this.sideFixed = false; }
  private steady(r: Reading): Reading {
    const out = empty();
    for (const who of ['mine', 'enemy'] as const) for (const kind of ['bans', 'picks'] as const) r[who][kind].forEach((hero, i) => {
      const k = slotKey(who === 'mine', kind === 'bans' ? 'ban' : 'pick', i + 1);
      if (hero === null) this.streak.delete(k); else { const s = this.streak.get(k); this.streak.set(k, { hero, n: s?.hero === hero ? s.n + 1 : 1 }); }
      out[who][kind][i] = hero !== null && this.streak.get(k)!.n >= this.need ? hero : null;
    });
    return out;
  }
  /** A finished or half-finished draft is over when the first bans on screen are all different. */
  private isNewMatch(d: Draft, seen: Reading): boolean {
    let same = 0, differ = 0;
    stepsOf(d).forEach((s, i) => { if (s.kind !== 'ban' || !d.slots[i]) return; const mine = s.side === d.mySide, now = seen[mine ? 'mine' : 'enemy'].bans[s.n - 1]; if (now) { if (now === d.slots[i]) same++; else differ++; } });
    return differ >= 2 && same === 0 && (isDone(d) || differ >= 3 || [...seen.mine.picks, ...seen.enemy.picks].every((x) => x === null));
  }
  private modeFor(d: Draft, seen: Reading): ModeId {
    if (d.mode === 'tournament') return d.mode;
    const last = (t: TeamReading) => t.bans.reduce((n: number, h, i) => (h !== null ? i + 1 : n), 0);
    const most = Math.max(last(seen.mine), last(seen.enemy)), picking = [...seen.mine.picks, ...seen.enemy.picks].some((x) => x !== null), now = banCount(d.mode);
    if (most > now) return BAN_MODES.find(([n]) => n >= most)![1];
    // Once picks begin no more bans come, so fewer bans means a lower rank. Needs a clear view of both ban rows.
    if (picking && most < now && most >= 3 && last(seen.mine) === most && last(seen.enemy) === most) return BAN_MODES.find(([n]) => n >= most)![1];
    return d.mode;
  }
  /**
   * Blue picks first, then turns go 2-2-2-2-1. Whenever the teams are one pick apart, an odd number for us means we
   * are blue. Every such moment gives one vote, so a single unread hero cannot flip the sides.
   */
  private sideFor(d: Draft, seen: Reading): Side {
    if (this.sideFixed || d.mode === 'tournament') return d.mySide;
    const mine = seen.mine.picks.filter(Boolean).length, enemy = seen.enemy.picks.filter(Boolean).length;
    if (Math.abs(mine - enemy) === 1) this.votes.set(`${mine}-${enemy}`, mine % 2 ? 'blue' : 'red');
    const all = [...this.votes.values()], blue = all.filter((v) => v === 'blue').length, red = all.length - blue;
    return blue > red ? 'blue' : red > blue ? 'red' : d.mySide;
  }

  private fill(d: Draft, r: Reading): Draft {
    const steps = stepsOf(d); let slots = d.slots, changed = false;
    steps.forEach((step, i) => {
      const mine = step.side === d.mySide, k = slotKey(mine, step.kind, step.n);
      const hero = r[mine ? 'mine' : 'enemy'][step.kind === 'ban' ? 'bans' : 'picks'][step.n - 1] ?? null, now = slots[i] ?? 0;
      if (hero === null || hero === now) return;
      const n = this.streak.get(k)?.n ?? 0;
      // Replacing a hero needs more proof than filling a gap: players hover over heroes before locking in.
      if ((now !== 0 && this.wrote.get(k) !== now) || n < (now === 0 ? this.need : this.need + 1)) return;
      // Both teams can ban the same hero. Anything else that appears twice is a misread, or a hero that has just moved.
      const clash = slots.findIndex((h, j) => h === hero && j !== i && !(step.kind === 'ban' && steps[j]!.kind === 'ban' && steps[j]!.side !== step.side));
      const next = Array.from({ length: Math.max(slots.length, i + 1) }, (_, j) => slots[j] ?? 0);
      if (clash >= 0) {
        const c = steps[clash]!, ck = slotKey(c.side === d.mySide, c.kind, c.n), shown = r[c.side === d.mySide ? 'mine' : 'enemy'][c.kind === 'ban' ? 'bans' : 'picks'][c.n - 1];
        // Team mates can trade heroes, so let go of the old place once the screen shows someone else there.
        if (this.wrote.get(ck) !== hero || !shown || shown === hero) return;
        next[clash] = 0;
      }
      // Earlier turns that could not be read stay open as 0 and are filled in when they become readable.
      next[i] = hero; slots = next; this.wrote.set(k, hero); changed = true;
    });
    return changed ? { ...d, slots } : d;
  }
}
export const swapSide = (d: Draft) => reshape(d, d.mode, other(d.mySide));

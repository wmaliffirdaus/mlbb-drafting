import type { Side } from '../types';
import { isDone, modeOf, newDraft, other, stepsOf, type Draft, type ModeId, type Step } from '../engine/draft';
import type { Names, Reading, TeamReading } from './layout';

const BAN_MODES: [number, ModeId][] = [[3, 'epic'], [4, 'legend'], [5, 'mythic']];
const banCount = (m: ModeId) => modeOf(m).steps.filter((s) => s.kind === 'ban').length / 2;
const slotKey = (mine: boolean, kind: Step['kind'], n: number) => `${mine ? 'mine' : 'enemy'} ${kind} ${n}`;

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
  /** Votes from the lit slots, which show whose turn it is. These beat counting heroes. */
  private turns = new Map<number, Side>();
  private lastSeen = 0; private lastNames = '';
  /** The loading screen has confirmed this line-up. */
  final = false;
  /** Set once the player has swapped sides by hand. */
  sideFixed = false;
  /** False until the first picks show who goes first, or the player has said so. */
  get sideKnown() { return this.sideFixed || this.turns.size > 0 || this.votes.size > 0; }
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
    if (bans.length >= 2) this.lastSeen = Date.now();
    const mode = this.modeFor(d, seen), side = this.sideFor(d, seen);
    if (mode !== d.mode || side !== d.mySide) d = reshape(d, mode, side);
    return this.drop(this.fill(d, r), r, seen);
  }

  private begin(id: string) { this.wrote.clear(); this.votes.clear(); this.turns.clear(); this.draftId = id; this.sideFixed = this.final = false; this.lastSeen = 0; this.lastNames = ''; }
  private steady(r: Reading): Reading {
    const out: Reading = { mine: { ...r.mine, bans: [], picks: [] }, enemy: { ...r.enemy, bans: [], picks: [] } };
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
    this.readTurn(seen);
    const mine = seen.mine.picks.filter(Boolean).length, enemy = seen.enemy.picks.filter(Boolean).length;
    // Team mates can show a hero they only asked for, so our own count means nothing before the enemy has picked.
    if (enemy > 0 && Math.abs(mine - enemy) === 1) this.votes.set(`${mine}-${enemy}`, mine % 2 ? 'blue' : 'red');
    const all = [...(this.turns.size ? this.turns : this.votes).values()], blue = all.filter((v) => v === 'blue').length, red = all.length - blue;
    return blue > red ? 'blue' : red > blue ? 'red' : d.mySide;
  }

  /** The team that picks first has turns that end at slots 1, 3 and 5. For the other team they end at 2, 4 and 5. */
  private readTurn(seen: Reading) {
    const last = (t: TeamReading) => (t.active ?? []).lastIndexOf(true) + 1, pair = (t: TeamReading, n: number) => !!t.active?.[n - 2];
    const e = last(seen.enemy), m = last(seen.mine); let first: Side | null = null, at = 0;
    // One lit enemy slot is enough when the slot after it is still waiting. For our own team we need to see both.
    if (e && e < 5 && (pair(seen.enemy, e) || seen.enemy.empty?.[e])) { first = e % 2 ? 'red' : 'blue'; at = e; }
    else if (e === 5 && pair(seen.enemy, 5)) { first = 'red'; at = 5; }
    else if (!e && m && pair(seen.mine, m)) { first = m % 2 ? 'blue' : 'red'; at = 10 + m; }
    const s = this.streak.get('turn'), n = first && s?.hero === at ? s.n + 1 : 1; this.streak.set('turn', { hero: first ? at : 0, n });
    if (first && n >= this.need) this.turns.set(at, first);
  }
  /** Team mates can ask for a hero long before their turn, and the game shows it in their slot. That is not a pick yet. */
  private tooEarly(steps: Step[], i: number, r: Reading): boolean {
    const open = r.enemy.empty; if (!open?.length) return false;
    if (!this.sideKnown && open.every(Boolean) && !r.mine.active?.[steps[i]!.n - 1]) return true;
    return steps.some((s, j) => j < i && s.kind === 'pick' && s.side !== steps[i]!.side && open[s.n - 1]);
  }
  /**
   * Clears a hero that has left its slot while the draft is still going on: the player only asked for it, and then took
   * one we cannot name. An open slot is honest, the old hero is wrong. After the last pick the game shows skins, so
   * from then on a changed picture means nothing.
   */
  private drop(d: Draft, r: Reading, seen: Reading): Draft {
    const steps = stepsOf(d), same = steps.filter((s, i) => s.kind === 'ban' && d.slots[i] && seen[s.side === d.mySide ? 'mine' : 'enemy'].bans[s.n - 1] === d.slots[i]).length;
    const going = same >= 2 && !!r.enemy.empty?.some(Boolean); let slots = d.slots;
    steps.forEach((s, i) => {
      if (s.kind !== 'pick') return;
      const t = r[s.side === d.mySide ? 'mine' : 'enemy'], k = slotKey(s.side === d.mySide, s.kind, s.n), gone = going && !!slots[i] && this.wrote.get(k) === slots[i] && (t.changed?.[s.n - 1] || t.empty?.[s.n - 1]);
      const n = gone ? (this.streak.get(`gone ${k}`)?.n ?? 0) + 1 : 0; this.streak.set(`gone ${k}`, { hero: 0, n });
      if (n >= this.need + 2) { slots = slots.map((h, j) => (j === i ? 0 : h)); this.wrote.delete(k); }
    });
    if (slots === d.slots) return d;
    while (slots.length && !slots[slots.length - 1]) slots.pop();
    return { ...d, slots };
  }

  /** The loading screen follows the draft, so only look for it for a few minutes. */
  wantsNames(d: Draft | null, now = Date.now()) { return !!d && !d.practice && d.id === this.draftId && this.lastSeen > 0 && now - this.lastSeen < 4 * 60_000 && !(this.final && picksIn(d) === 10); }
  /** Corrects the picks from the names on the loading screen. Players may stand in another order there, so right heroes stay where they are. */
  confirm(d: Draft, names: Names): Draft {
    const key = JSON.stringify(names), again = key === this.lastNames; this.lastNames = key; if (!again || d.id !== this.draftId) return d;
    const steps = stepsOf(d), row = (list: (number | null)[]) => list.filter((h): h is number => h !== null), rows = [row(names.top), row(names.bottom)] as const;
    const slotsOf = (side: Side) => steps.flatMap((s, i) => (s.kind === 'pick' && s.side === side ? [i] : [])), hits = (side: Side, list: number[]) => slotsOf(side).filter((i) => list.includes(d.slots[i] ?? 0)).length;
    // Which row is our team is worked out from the picks we already have.
    const as = hits(d.mySide, rows[0]) + hits(other(d.mySide), rows[1]), flipped = hits(d.mySide, rows[1]) + hits(other(d.mySide), rows[0]); if (Math.max(as, flipped) < 2 || as === flipped) return d;
    const slots = Array.from({ length: steps.length }, (_, i) => d.slots[i] ?? 0);
    for (const [side, list] of [[d.mySide, rows[as > flipped ? 0 : 1]], [other(d.mySide), rows[as > flipped ? 1 : 0]]] as const) {
      const at = slotsOf(side), missing = list.filter((h) => !at.some((i) => slots[i] === h));
      // Printed names are certain, so the same hero anywhere else was a misread, even in a ban.
      for (const h of missing) slots.forEach((x, i) => { if (x === h) slots[i] = 0; });
      // Fill gaps first. Then replace heroes that are not on the loading screen.
      for (const i of [...at.filter((i) => !slots[i]), ...at.filter((i) => slots[i] && !list.includes(slots[i]!))]) { const h = missing.shift(); if (!h) break; slots[i] = h; }
    }
    while (slots.length && !slots[slots.length - 1]) slots.pop();
    this.final = true; return slots.length === d.slots.length && slots.every((h, i) => h === d.slots[i]) ? d : { ...d, slots };
  }

  private fill(d: Draft, r: Reading): Draft {
    const steps = stepsOf(d); let slots = d.slots, changed = false;
    steps.forEach((step, i) => {
      const mine = step.side === d.mySide, k = slotKey(mine, step.kind, step.n);
      if (mine && step.kind === 'pick' && this.tooEarly(steps, i, r)) return;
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
const picksIn = (d: Draft) => stepsOf(d).filter((s, i) => s.kind === 'pick' && d.slots[i]).length;
export const swapSide = (d: Draft) => reshape(d, d.mode, other(d.mySide));

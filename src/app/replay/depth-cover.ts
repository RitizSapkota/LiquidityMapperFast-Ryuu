/**
 * Ryuu (2026-12-20, owner: "make sure users know when using the replay feature"): which minutes the map's columns hold depth for, per book,
 * as the columns come in (Hub.#postColumns). The replay bar says from it whether the heatmap at the replay's moment was recorded, sits in a
 * gap of the recording, or is not known yet (the columns for that moment not asked for). Only times are kept, never the depth itself.
 */
const MINUTE = 60_000;
/** A column counts for the moments up to this long after its window ends (the newest column of a recording that runs on is a minute old). */
const SLACK_MS = 3 * MINUTE;

export class DepthCover {
  /** Per book: the minute a column starts at → the window's length (the shortest seen). */
  readonly #minutes = new Map<string, Map<number, number>>();

  /** A frame's columns for `set.id` at `stepMs`: those with a book in them (a column with no bins held nothing). */
  note(set: { id: string; times: readonly number[]; counts: readonly number[] }, stepMs: number): void {
    let held = this.#minutes.get(set.id);
    if (!held) this.#minutes.set(set.id, held = new Map());
    for (let c = 0; c < set.times.length; c++) {
      if (!(set.counts[c]! > 0)) continue;
      const m = Math.floor(set.times[c]! / MINUTE), had = held.get(m);
      if (had === undefined || stepMs < had) held.set(m, stepMs);
    }
  }

  /** Whether any of `ids` has a column whose window holds `t` (or ended within a few minutes before it). */
  has(ids: readonly string[], t: number): boolean {
    for (const id of ids) {
      const held = this.#minutes.get(id);
      if (!held || !held.size) continue;
      // The windows are at most a day long: look back that far a minute at a time only where a long step was seen.
      let longest = MINUTE;
      for (const step of new Set(held.values())) if (step > longest) longest = step;
      const last = Math.floor(t / MINUTE), first = Math.floor((t - longest - SLACK_MS) / MINUTE);
      for (let m = last; m >= first; m--) {
        const step = held.get(m);
        if (step !== undefined && m * MINUTE + Math.max(step, MINUTE) + SLACK_MS >= t) return true;
      }
    }
    return false;
  }

  /** Another coin, or the page's books changed for good: what was held is forgotten. */
  clear(): void { this.#minutes.clear(); }
}

/**
 * Tags on the price axis: one per line that reaches the chart's right edge, at its price. A tag that would cover a more important one, or
 * something already on the axis (the live price's tag), is left out rather than moved, so a tag always sits at its own price.
 */
export interface TagWish { key: string; y: number; rank: number }
export interface Band { y0: number; y1: number }

/** The tags kept, most important (lowest rank) first; each is `height` tall, centred on its y, and must lie wholly inside [0, ph]. */
export function placeTags<T extends TagWish>(wishes: readonly T[], blocked: readonly Band[], height: number, ph: number): T[] {
  const taken: Band[] = [...blocked], kept: T[] = [], half = height / 2;
  for (const w of [...wishes].sort((a, b) => a.rank - b.rank || a.y - b.y)) {
    if (!(w.y - half >= 0 && w.y + half <= ph)) continue;
    const band = { y0: w.y - half, y1: w.y + half };
    if (taken.some(b => b.y0 < band.y1 && band.y0 < b.y1)) continue;
    taken.push(band); kept.push(w);
  }
  return kept;
}

/** A tag as `stackTags` lays it out: drawn at `at`, which is its own y unless a neighbour pushed it aside (a short leader then joins the two). */
export type Stacked<T> = T & { at: number };

/**
 * Ryuu (2026-12-21, owner: "consistent error", the levels at the right edge showed as short dashes with no names): every tag kept, none left
 * out because another stands near it. Tags too close are pushed apart (the least they must move, in price order, so their order on the axis is
 * their order in price) and kept inside [0, ph], clear of `blocked` where there is room for that. Only when the axis cannot hold them all
 * (more tags than `ph / height`) are the least important left out: `dropped` counts them, so the page can say so rather than lose them quietly.
 */
export function stackTags<T extends TagWish>(wishes: readonly T[], blocked: readonly Band[], height: number, ph: number): { kept: Stacked<T>[]; dropped: number } {
  const half = height / 2;
  const visible = wishes.filter(w => w.y >= -half && w.y <= ph + half);
  // The stretches of the axis a tag's centre may take: between the blocked bands (the live price's tag). Each is stacked on its own, so a level
  // above the price is never pushed past the price's tag to below it (review 2026-12-21: the axis read out of order around the live price).
  const bands = blocked.filter(b => b.y1 > 0 && b.y0 < ph).sort((a, b) => a.y0 - b.y0);
  const segs: [number, number][] = [];
  let lo = half;
  for (const b of bands) { const hi = b.y0 - half; if (hi >= lo) segs.push([lo, hi]); lo = Math.max(lo, b.y1 + half); }
  if (ph - half >= lo) segs.push([lo, ph - half]);
  if (!segs.length) segs.push([half, Math.max(half, ph - half)]);
  // A tag goes to the stretch its height is in, else the nearer one (a tag on the live price's tag moves to the nearer side of it).
  const segOf = (y: number): number => {
    let best = 0, d = Infinity;
    segs.forEach(([a, b], i) => { const dd = y < a ? a - y : y > b ? y - b : 0; if (dd < d) { d = dd; best = i; } });
    return best;
  };
  const groups: T[][] = segs.map(() => []);
  for (const w of visible) groups[segOf(w.y)]!.push(w);
  const kept: Stacked<T>[] = [];
  let dropped = 0;
  segs.forEach(([a, b], i) => {
    // Only when a stretch cannot hold them all are its least important left out (counted, so the page says so).
    const room = Math.max(0, Math.floor((b - a) / height) + 1);
    const g = groups[i]!, chosen = [...g].sort((x, y) => x.rank - y.rank || x.y - y.y).slice(0, room);
    dropped += g.length - chosen.length;
    if (!chosen.length) return;
    const byY = [...chosen].sort((x, y) => x.y - y.y || x.rank - y.rank);
    const at = byY.map(w => Math.min(b, Math.max(a, w.y)));
    // Push down where two overlap, then back up from the foot, so the stack fits and each tag moved as little as it can.
    for (let k = 1; k < at.length; k++) if (at[k]! < at[k - 1]! + height) at[k] = at[k - 1]! + height;
    if (at[at.length - 1]! > b) { at[at.length - 1] = b; for (let k = at.length - 2; k >= 0; k--) if (at[k]! > at[k + 1]! - height) at[k] = at[k + 1]! - height; }
    if (at[0]! < a) { at[0] = a; for (let k = 1; k < at.length; k++) if (at[k]! < at[k - 1]! + height) at[k] = at[k - 1]! + height; }
    byY.forEach((w, k) => kept.push({ ...w, at: at[k]! }));
  });
  kept.sort((x, y) => x.at - y.at);
  return { kept, dropped };
}

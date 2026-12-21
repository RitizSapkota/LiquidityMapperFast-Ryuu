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
  const half = height / 2, room = Math.max(0, Math.floor(ph / height));
  const visible = wishes.filter(w => w.y >= -half && w.y <= ph + half);
  const chosen = [...visible].sort((a, b) => a.rank - b.rank || a.y - b.y).slice(0, room);
  const dropped = visible.length - chosen.length;
  if (!chosen.length) return { kept: [], dropped };
  const byY = [...chosen].sort((a, b) => a.y - b.y || a.rank - b.rank);
  const free = (y: number): number => {
    // A tag that would sit on a blocked band (the live price's tag) moves to the nearer side of it.
    for (const b of blocked) if (y + half > b.y0 && y - half < b.y1) return (y - (b.y0 - half)) <= ((b.y1 + half) - y) ? b.y0 - half : b.y1 + half;
    return y;
  };
  const at = byY.map(w => Math.min(ph - half, Math.max(half, free(w.y))));
  // Push down where two overlap, then back up from the foot, so the stack fits and each tag moved as little as it can.
  for (let i = 1; i < at.length; i++) if (at[i]! < at[i - 1]! + height) at[i] = at[i - 1]! + height;
  if (at[at.length - 1]! > ph - half) { at[at.length - 1] = ph - half; for (let i = at.length - 2; i >= 0; i--) if (at[i]! > at[i + 1]! - height) at[i] = at[i + 1]! - height; }
  if (at[0]! < half) { at[0] = half; for (let i = 1; i < at.length; i++) if (at[i]! < at[i - 1]! + height) at[i] = at[i - 1]! + height; }
  return { kept: byY.map((w, i) => ({ ...w, at: at[i]! })), dropped };
}

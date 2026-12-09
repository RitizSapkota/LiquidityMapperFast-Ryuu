import type { Bounds } from '../view.ts';

/**
 * Directive 22 §2.2 (Ryuu Capital, 2026-12-09): a short break in the recorded book (a socket that dropped and came back, a tab the browser
 * paused for a moment) left a hard black stripe across the heatmap while the trades kept printing. A run of empty time columns with recorded
 * book on both sides that lasts at most `maxMs` is now carried over from the column before it, at `dim` of its strength, so the gap reads
 * as a fainter stretch of the book that stood there rather than a void; the next recorded column takes over as soon as it is there. Longer
 * breaks stay empty (the book then is not known), and nothing is drawn after the newest recorded column.
 *
 * The grid is the raster's (`[bid, ask]` per cell, `h` rows of `w` columns, row-major), changed in place. Returns how many columns were
 * carried over and how many gaps were left as they were, for the continuity reading.
 */
let seen = { stitched: 0, open: 0, rasters: 0 };
/** The continuity since the last call (the session ping reports it once a minute): 'gap', 'stitched', 'continuous', or '' with no raster. */
export function takeContinuity(): '' | 'gap' | 'stitched' | 'continuous' {
  const s = seen; seen = { stitched: 0, open: 0, rasters: 0 };
  return !s.rasters ? '' : s.open ? 'gap' : s.stitched ? 'stitched' : 'continuous';
}
export function stitchShortGaps(grid: Float32Array, w: number, h: number, bounds: Bounds, maxMs = 60_000, dim = 0.6): { stitched: number; open: number } {
  const out = { stitched: 0, open: 0 };
  if (!(w > 2) || !(h > 0) || grid.length < w * h * 2) return out;
  const colMs = (bounds.t1 - bounds.t0) / w;
  if (!(colMs > 0)) return out;
  const filled = new Uint8Array(w);
  for (let row = 0; row < h; row++) {
    let i = row * w * 2;
    for (let col = 0; col < w; col++, i += 2) if (!filled[col] && grid[i]! + grid[i + 1]! > 0) filled[col] = 1;
  }
  const most = Math.floor(maxMs / colMs);
  let last = -1;
  for (let col = 0; col < w; col++) {
    if (!filled[col]) continue;
    const gap = col - last - 1;
    if (last >= 0 && gap > 0) {
      if (gap <= most) {
        for (let row = 0; row < h; row++) {
          const base = row * w * 2, from = base + last * 2, b = grid[from]! * dim, a = grid[from + 1]! * dim;
          if (!(b + a > 0)) continue;
          for (let c = last + 1; c < col; c++) { grid[base + c * 2] = b; grid[base + c * 2 + 1] = a; }
        }
        out.stitched += gap;
      } else out.open++;
    }
    last = col;
  }
  seen.rasters++; seen.stitched += out.stitched; seen.open += out.open;
  return out;
}

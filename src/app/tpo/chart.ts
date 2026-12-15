/**
 * The TPO chart type (Ryuu, 2026-12-15, owner: "TPO type candle ... like Exocharts, Sierra"): each session's candles drawn as a market
 * profile instead, the way Exocharts' and Sierra Chart's TPO charts draw them. A session is a UTC day (a week on 4h and longer bars); its
 * periods are 30 minutes (or the bar, when bars are longer), lettered A-Z then a-z; each period's letter is written on every price row its
 * range touched, the rows' letters laid out from the session's left edge. The point of control (the row with the most letters, nearest the
 * session's middle on a tie) is boxed in gold, the value area (70% of the letters around it) is drawn bright and the rest dim, the initial
 * balance (the first two periods) is a bar along the left edge, the open and the close are marked. Built from the chart's own candles only.
 */
import type { CandleRow } from '../types.ts';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const TPO_PERIOD_MS = 30 * 60_000;
const DAY = 86_400_000, WEEK = 7 * DAY, MONDAY = 4 * DAY; // 1970-01-01 was a Thursday: weeks start on Monday 00:00 UTC

export interface TpoSession {
  t0: number; t1: number; step: number;
  /** Row index (price / step, floored) to the periods that touched it, in order. */
  rows: Map<number, number[]>;
  periods: number; open: number; close: number; poc: number; vah: number; val: number;
  /** The initial balance's low and high rows (first two periods). */
  ibLo: number; ibHi: number;
}

/** The session length for bars of `tf` ms. */
export const sessionMs = (tf: number): number => tf >= 4 * 3_600_000 ? WEEK : DAY;
const sessionStart = (t: number, len: number): number => len === WEEK ? Math.floor((t - MONDAY) / WEEK) * WEEK + MONDAY : Math.floor(t / DAY) * DAY;

/** The sessions of `candles` (bars of `tf` ms) whose time meets [from, to], at rows of `step` in price (exported for the tests). */
export function tpoSessions(candles: readonly CandleRow[], tf: number, step: number, from = -Infinity, to = Infinity): TpoSession[] {
  if (!(step > 0) || !candles.length) return [];
  const len = sessionMs(tf), period = Math.max(tf, TPO_PERIOD_MS), out = new Map<number, { t0: number; bars: CandleRow[] }>();
  for (const c of candles) {
    const s = sessionStart(c[0], len);
    if (s + len < from || s > to || !(c[2] >= c[3])) continue;
    let g = out.get(s); if (!g) out.set(s, g = { t0: s, bars: [] });
    g.bars.push(c);
  }
  const sessions: TpoSession[] = [];
  for (const g of [...out.values()].sort((a, b) => a.t0 - b.t0)) {
    g.bars.sort((a, b) => a[0] - b[0]);
    const rows = new Map<number, number[]>();
    let ibLo = Infinity, ibHi = -Infinity, periods = 0;
    const byPeriod = new Map<number, { hi: number; lo: number }>();
    for (const c of g.bars) {
      const k = Math.min(LETTERS.length - 1, Math.floor((c[0] - g.t0) / period));
      const p = byPeriod.get(k); if (p) { p.hi = Math.max(p.hi, c[2]); p.lo = Math.min(p.lo, c[3]); } else byPeriod.set(k, { hi: c[2], lo: c[3] });
    }
    for (const [k, p] of [...byPeriod.entries()].sort((a, b) => a[0] - b[0])) {
      const lo = Math.floor(p.lo / step), hi = Math.floor(p.hi / step);
      for (let r = lo; r <= hi; r++) { let list = rows.get(r); if (!list) rows.set(r, list = []); list.push(k); }
      if (k < 2) { ibLo = Math.min(ibLo, lo); ibHi = Math.max(ibHi, hi); }
      periods = Math.max(periods, k + 1);
    }
    if (!rows.size) continue;
    const keys = [...rows.keys()].sort((a, b) => a - b), mid = (keys[0]! + keys[keys.length - 1]!) / 2;
    let poc = keys[0]!;
    for (const r of keys) { const n = rows.get(r)!.length, m = rows.get(poc)!.length; if (n > m || (n === m && Math.abs(r - mid) < Math.abs(poc - mid))) poc = r; }
    // The value area: from the POC, the next row (pair) with more letters joins, until 70% of all letters are in.
    const total = keys.reduce((s, r) => s + rows.get(r)!.length, 0), need = total * 0.7;
    let vah = poc, val = poc, inside = rows.get(poc)!.length;
    const n = (r: number): number => rows.get(r)?.length ?? 0;
    while (inside < need && (vah < keys[keys.length - 1]! || val > keys[0]!)) {
      const up = vah < keys[keys.length - 1]! ? n(vah + 1) + n(vah + 2) : -1, down = val > keys[0]! ? n(val - 1) + n(val - 2) : -1;
      if (up >= down) { inside += n(vah + 1) + (vah + 2 <= keys[keys.length - 1]! ? n(vah + 2) : 0); vah = Math.min(keys[keys.length - 1]!, vah + 2); }
      else { inside += n(val - 1) + (val - 2 >= keys[0]! ? n(val - 2) : 0); val = Math.max(keys[0]!, val - 2); }
    }
    const first = g.bars[0]!, last = g.bars[g.bars.length - 1]!;
    sessions.push({ t0: g.t0, t1: g.t0 + len, step, rows, periods, open: first[1], close: last[4], poc, vah, val, ibLo, ibHi });
  }
  return sessions;
}

/** A row height in price for a plot `ph` px tall showing `span` of price: rows of about 12 px, on a 1-2-2.5-5 step. */
export function tpoStep(span: number, ph: number): number {
  const raw = span * 12 / Math.max(1, ph), mag = 10 ** Math.floor(Math.log10(raw));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * mag >= raw) return f * mag;
  return 10 * mag;
}

export interface TpoInk { text: string; dim: string; value: string; poc: string; ib: string; open: string; close: string; mono: string }

/** Draws the sessions in plot coordinates (`x(t)`, `y(price)`). */
export function paintTpo(ctx: CanvasRenderingContext2D, sessions: readonly TpoSession[], x: (t: number) => number, y: (p: number) => number, ink: TpoInk): void {
  ctx.save();
  for (const s of sessions) {
    const x0 = x(s.t0) + 2, width = x(s.t1) - x(s.t0) - 6, rowH = Math.abs(y(0) - y(s.step));
    if (!(width > 6) || !(rowH > 0.5)) continue;
    const widest = Math.max(...[...s.rows.values()].map(l => l.length));
    const cw = Math.min(10, width / Math.max(1, widest)), letters = cw >= 5 && rowH >= 7;
    const size = Math.max(6, Math.min(11, rowH - 1, cw * 1.5));
    ctx.font = `600 ${size}px ${ink.mono}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    // Initial balance: a bar along the session's left edge.
    if (Number.isFinite(s.ibLo)) { ctx.fillStyle = ink.ib; ctx.fillRect(x0 - 2, y((s.ibHi + 1) * s.step), 2, Math.max(1, y(s.ibLo * s.step) - y((s.ibHi + 1) * s.step))); }
    for (const [r, list] of s.rows) {
      const top = y((r + 1) * s.step), h = Math.max(1, y(r * s.step) - top), inValue = r >= s.val && r <= s.vah;
      if (letters) {
        ctx.fillStyle = inValue ? ink.value : ink.dim;
        list.forEach((k, i) => ctx.fillText(LETTERS[k]!, x0 + 2 + i * cw, top + h / 2));
      } else {
        ctx.fillStyle = inValue ? ink.value : ink.dim;
        ctx.fillRect(x0 + 2, top + (h > 3 ? 0.5 : 0), Math.max(1, list.length * cw), h > 3 ? h - 1 : h);
      }
      if (r === s.poc) { ctx.strokeStyle = ink.poc; ctx.lineWidth = 1.2; ctx.strokeRect(x0 + 1.5, top + 0.5, Math.max(4, list.length * cw + 2), h - 1); }
    }
    // The POC carried to the session's right edge, and the open (◂ on the left) and the close (▸ on the right).
    const yp = y((s.poc + 0.5) * s.step);
    ctx.strokeStyle = ink.poc; ctx.globalAlpha = 0.45; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x0, yp); ctx.lineTo(x0 + width, yp); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = ink.open; ctx.fillRect(x0 - 6, y(s.open) - 1, 4, 2);
    ctx.fillStyle = ink.close; ctx.fillRect(x0 + width - 2, y(s.close) - 1, 5, 2);
  }
  ctx.restore();
}

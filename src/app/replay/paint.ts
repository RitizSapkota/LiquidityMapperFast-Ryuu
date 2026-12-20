import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import { price as fmtPrice } from '../format.ts';
import { t } from '../i18n.ts';
import { unrealized, type PracticeBook } from './practice.ts';

/** Signed dollars to the cent (as the replay bar's sheet writes them). */
const money = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Ryuu (2026-12-20): the replay's practice trades on the map. Each fill a small triangle at its moment and price (up and in the buy colour for
 * a buy, down and in the sell colour for a sell); the open position a dashed line at its entry from where it opened to the moment shown, with
 * its side, size and open result in a tag. Drawn under the replay's cover, so nothing after its moment shows.
 */
export function paintPractice(ctx: CanvasRenderingContext2D, book: PracticeBook, v: View, pw: number, ph: number, p: Palette, now: number, mark: number): void {
  ctx.save();
  for (const f of book.fills) {
    const x = v.xOf(f.t, pw), y = v.yOf(f.price, ph);
    if (x < -8 || x > pw + 8 || y < -8 || y > ph + 8) continue;
    const s = 7, up = f.side > 0;
    // Outlined in the text colour, so a buy on a rising candle (the same green) still stands out.
    ctx.fillStyle = up ? p.bid : p.ask; ctx.strokeStyle = p.text; ctx.lineWidth = 1.5;
    ctx.beginPath();
    // The point at the fill's price: a buy's triangle under it pointing up, a sell's over it pointing down.
    if (up) { ctx.moveTo(x, y); ctx.lineTo(x - s, y + s * 1.6); ctx.lineTo(x + s, y + s * 1.6); }
    else { ctx.moveTo(x, y); ctx.lineTo(x - s, y - s * 1.6); ctx.lineTo(x + s, y - s * 1.6); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  if (book.pos !== 0 && book.open) {
    const y = Math.round(v.yOf(book.avg, ph)) + 0.5, x0 = Math.max(0, v.xOf(book.open.from, pw)), x1 = Math.min(pw, v.xOf(now, pw));
    if (y >= 0 && y <= ph && x1 > x0) {
      const long = book.pos > 0, color = long ? p.bid : p.ask;
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
      const pnl = unrealized(book, mark);
      const text = `${long ? t('Long') : t('Short')} ${fmtPrice(book.avg)} · ${money(pnl)}`;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const w = ctx.measureText(text).width + 10, tx = Math.max(2, Math.min(x1 - w - 4, pw - w - 2)), ty = y - 18 < 2 ? y + 4 : y - 18;
      ctx.fillStyle = color; ctx.globalAlpha = 0.92; ctx.fillRect(tx, ty, w, 15); ctx.globalAlpha = 1;
      ctx.fillStyle = p.bg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, tx + 5, ty + 8);
    }
  }
  ctx.restore();
}

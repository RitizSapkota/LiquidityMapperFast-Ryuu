import { t } from '../i18n.ts';
import { LabelBoard } from '../labels.ts';
import { usd as fmtUsd } from '../format.ts';
import type { Palette } from '../theme.ts';
import type { View } from '../view.ts';
import type { GoneWall, TrackedWall } from './detect.ts';

/** How long a wall has stood, short: 45s, 12m, 3h. */
export function ageText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
}
/** How far a price is from the chart's, in percent with a sign. */
export function distanceText(price: number, mid: number): string {
  const d = (price / mid - 1) * 100;
  return `${d > 0 ? '+' : ''}${d.toFixed(Math.abs(d) < 1 ? 2 : 1)}%`;
}

/**
 * Key walls on the plot (Ryuu Capital, 2026-12-14): each named wall a line in its side's colour from when it was first named to the right edge,
 * as strong as it is persistent, and a tag at the right with its size, its distance from the price and how long it has stood. A wall that went
 * stays a short while, grey and dashed, saying whether it was pulled or taken. Names share the frame's label board with the other lines' names.
 */
export function paintKeyWalls(ctx: CanvasRenderingContext2D, live: readonly TrackedWall[], gone: readonly GoneWall[], v: View, pw: number, ph: number, p: Palette, mid: number, now: number, board: LabelBoard = new LabelBoard()): void {
  if (!live.length && !gone.length) return;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
  ctx.font = '600 10px var(--mono, ui-monospace), ui-monospace, monospace'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  const tag = (text: string, y: number, colour: string, alpha: number): void => {
    const w = ctx.measureText(text).width + 10, x1 = pw - 6, box = { x0: x1 - w, x1, y0: y - 8, y1: y + 8 };
    if (y < 8 || y > ph - 8 || !board.claim(box)) return;
    ctx.globalAlpha = 0.92; ctx.fillStyle = p.panel; ctx.fillRect(box.x0, box.y0, w, 16);
    ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.strokeRect(box.x0 + 0.5, box.y0 + 0.5, w - 1, 15);
    ctx.fillStyle = colour; ctx.fillText(text, x1 - 5, y + 0.5);
  };
  for (const g of gone) {
    const y = Math.round(v.yOf(g.price, ph)) + 0.5;
    const fade = Math.max(0.25, 1 - (now - g.at) / 90_000);
    ctx.globalAlpha = 0.6 * fade; ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(pw - 140, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]);
    tag(`${g.end === 'pulled' ? t('Pulled') : t('Taken')} ${fmtUsd(g.usd)}`, y, p.muted, 0.8 * fade);
  }
  for (const w of live) {
    const y = Math.round(v.yOf(w.price, ph)) + 0.5, colour = w.side === 'bid' ? p.bid : p.ask;
    const x0 = Math.max(0, v.xOf(w.since, pw));
    ctx.globalAlpha = 0.35 + 0.55 * w.persistence; ctx.strokeStyle = colour; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(pw, y); ctx.stroke();
    // A short cap where it was first named.
    if (x0 > 0) { ctx.beginPath(); ctx.moveTo(x0, y - 4); ctx.lineTo(x0, y + 4); ctx.stroke(); }
    const name = w.side === 'bid' ? t('Bid wall') : t('Ask wall');
    tag(`${name} ${fmtUsd(w.usd)} · ${distanceText(w.price, mid)} · ${ageText(now - w.since)}`, y, colour, 1);
  }
  ctx.restore();
}

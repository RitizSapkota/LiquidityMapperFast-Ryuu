/**
 * Ryuu Capital (2026-12-17): the chart picture a desk chat message shows for `re BTC 5m`: up to 120 candles of that coin and timeframe from the
 * exchange's free public candles, drawn like a chart screenshot: price scale, time axis, volume, the high and the low marked, a last-price tag
 * and the time. In a sent message it is the chart as it was when the message was posted (it never changes later, so a call reads the same
 * tomorrow); while a member is writing, it is the chart now, refreshed every 15 s. Clicking it opens that coin and timeframe on the main chart.
 * The /chat page draws the same picture (site/assets/chat.js).
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { pixelRatio } from '../pixel-ratio.ts';

interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
const cache = new Map<string, { at: number; bars: Promise<Bar[]> }>();
const FRESH = 15_000;

/** The candles: those up to `end` (a sent message, kept for good), or the newest (cached 15 s). Futures first, spot when futures has none. */
function bars(coin: string, tf: string, end?: number): Promise<Bar[]> {
  const key = `${coin}:${tf}:${end ?? 'now'}`, hit = cache.get(key);
  if (hit && (end || Date.now() - hit.at < FRESH)) return hit.bars;
  const get = async (base: string): Promise<Bar[]> => {
    const r = await fetch(`${base}?symbol=${encodeURIComponent(coin)}USDT&interval=${encodeURIComponent(tf)}&limit=120${end ? `&endTime=${end}` : ''}`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(String(r.status));
    const rows = ((await r.json()) as (string | number)[][]).map(k => ({ t: +k[0]!, o: +k[1]!, h: +k[2]!, l: +k[3]!, c: +k[4]!, v: +k[5]! }));
    if (!rows.length) throw new Error('empty');
    return rows;
  };
  const p = get('https://fapi.binance.com/fapi/v1/klines').catch(() => get('https://api.binance.com/api/v3/klines'));
  cache.set(key, { at: Date.now(), bars: p });
  p.catch(() => cache.delete(key));
  return p;
}

export const fmtPrice = (n: number): string => n >= 1000 ? n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(3) : n.toPrecision(4);

/** A round step for about `n` price lines over `span`: 1, 2 or 5 times a power of ten. */
export function niceStep(span: number, n = 5): number {
  const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}

const hhmm = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const dayLabel = (ms: number): string => new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' });

function draw(canvas: HTMLCanvasElement, list: Bar[], tf: string): void {
  const dpr = Math.min(2, pixelRatio()), w = canvas.clientWidth || 320, h = canvas.clientHeight || 180;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  if (!g || !list.length) return;
  g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const css = getComputedStyle(canvas);
  const up = css.getPropertyValue('--up').trim() || '#16c784', down = css.getPropertyValue('--down').trim() || '#ea3943';
  const ink = '#8b93a5', grid = 'rgba(255,255,255,0.06)';
  const small = w < 360, font = `${small ? 9 : 10}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  g.font = font;
  let hi = -Infinity, lo = Infinity, hiAt = 0, loAt = 0, maxV = 0;
  list.forEach((b, i) => { if (b.h > hi) { hi = b.h; hiAt = i; } if (b.l < lo) { lo = b.l; loAt = i; } maxV = Math.max(maxV, b.v); });
  const axis = Math.ceil(g.measureText(fmtPrice(hi)).width) + 12, timeH = 16, top = 6;
  const plotW = w - axis, plotH = h - timeH - top, volH = plotH * 0.16, priceH = plotH - volH - 2;
  const pad = (hi - lo || hi * 0.01) * 0.1, pHi = hi + pad, pLo = lo - pad;
  const y = (v: number): number => top + (pHi - v) / (pHi - pLo) * priceH;
  // Price lines and their labels.
  const step = niceStep(pHi - pLo, small ? 4 : 6);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  for (let v = Math.ceil(pLo / step) * step; v <= pHi; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    g.strokeStyle = grid; g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke();
    g.fillStyle = ink; g.fillText(fmtPrice(v), plotW + 6, yy);
  }
  // Candles and volume.
  const n = list.length, sx = plotW / n, body = Math.max(1, Math.min(9, sx * 0.62)), base = top + plotH;
  list.forEach((b, i) => {
    const x = i * sx + sx / 2, col = b.c >= b.o ? up : down;
    g.globalAlpha = 0.35; g.fillStyle = col;
    const vh = maxV ? b.v / maxV * volH : 0;
    g.fillRect(x - body / 2, base - vh, body, vh);
    g.globalAlpha = 1; g.strokeStyle = col;
    g.beginPath(); g.moveTo(Math.round(x) + 0.5, y(b.h)); g.lineTo(Math.round(x) + 0.5, y(b.l)); g.stroke();
    const top2 = y(Math.max(b.o, b.c));
    g.fillRect(x - body / 2, top2, body, Math.max(1, y(Math.min(b.o, b.c)) - top2));
  });
  // Time axis: about six labels, hours for intraday candles, days for daily and weekly ones.
  const daily = /[dw]$/.test(tf), every = Math.max(1, Math.ceil(n / (small ? 4 : 6)));
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = ink;
  for (let i = every - 1; i < n; i += every) {
    const x = i * sx + sx / 2;
    g.strokeStyle = grid; g.beginPath(); g.moveTo(Math.round(x) + 0.5, top); g.lineTo(Math.round(x) + 0.5, base); g.stroke();
    if (x > 18 && x < plotW - 18) g.fillText(daily ? dayLabel(list[i]!.t) : hhmm(list[i]!.t), x, h - 4);
  }
  // The high and the low, marked with an arrow and their price.
  const mark = (i: number, price: number, above: boolean): void => {
    const x = i * sx + sx / 2, yy = y(price), tx = Math.min(Math.max(x, 26), plotW - 26);
    g.fillStyle = '#e6e8ee'; g.beginPath();
    if (above) { g.moveTo(x - 3, yy - 9); g.lineTo(x + 3, yy - 9); g.lineTo(x, yy - 4); }
    else { g.moveTo(x - 3, yy + 9); g.lineTo(x + 3, yy + 9); g.lineTo(x, yy + 4); }
    g.fill();
    g.textAlign = 'center'; g.textBaseline = above ? 'bottom' : 'top';
    g.fillText(fmtPrice(price), tx, above ? yy - 10 : yy + 10);
  };
  mark(hiAt, hi, true); mark(loAt, lo, false);
  // The last price: a dotted line and a tag on the scale.
  const last = list[n - 1]!, ly = Math.round(y(last.c)) + 0.5, lc = last.c >= last.o ? up : down;
  g.strokeStyle = lc; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, ly); g.lineTo(plotW, ly); g.stroke(); g.setLineDash([]);
  g.fillStyle = lc; g.fillRect(plotW + 1, ly - 7, axis - 1, 14);
  g.fillStyle = '#0b0e14'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(fmtPrice(last.c), plotW + 5, ly);
  // The house mark, faint, bottom left of the price area.
  g.fillStyle = 'rgba(255,255,255,0.16)'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.font = `500 ${small ? 10 : 11}px system-ui, sans-serif`;
  g.fillText('Ryuu Capital', 6, base - volH - 4);
}

/**
 * A chart picture. `at` is when the message was sent (the chart is drawn as it was then); left out while writing, the chart is now and
 * refreshes. `open` shows the coin and timeframe on the main chart (left out where there is no chart).
 */
export function liveCard(coin: string, tf: string, open?: (coin: string, tf: string) => void, at?: number): HTMLElement {
  const canvas = el('canvas', { class: 'ct-card-c' });
  const price = el('span', { class: 'ct-card-p', textContent: '…' }), change = el('span', { class: 'ct-card-d' });
  const stamp = el('time', { class: 'ct-card-t', textContent: at ? hhmm(at) : t('Live') });
  const card = el(open ? 'button' : 'div', { class: `ct-card${at ? '' : ' now'}`, ...(open ? { type: 'button', tip: t('Open {coin} {tf} on the chart', { coin, tf }), onclick: () => open(coin, tf) } : {}) },
    el('header', {}, el('b', { textContent: `${coin}USDT · ${tf} · BINANCE` }), price, change), canvas, stamp);
  let timer = 0, list: Bar[] = [];
  const paint = async (): Promise<void> => {
    if (!card.isConnected) { window.clearInterval(timer); return; }
    try {
      list = await bars(coin, tf, at);
      const last = list[list.length - 1]!, first = list[0]!;
      card.classList.remove('bad');
      price.textContent = fmtPrice(last.c);
      const pct = (last.c / first.o - 1) * 100;
      change.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`; change.className = `ct-card-d ${pct >= 0 ? 'up' : 'down'}`;
      draw(canvas, list, tf);
    } catch {
      card.classList.add('bad'); price.textContent = t('No chart for {coin}', { coin }); change.textContent = '';
    }
  };
  // Redraw on a resize (the panel opening, a phone turning) without asking again.
  new ResizeObserver(() => { if (list.length) draw(canvas, list, tf); }).observe(canvas);
  requestAnimationFrame(() => {
    void paint();
    if (!at) timer = window.setInterval(() => { if (!card.isConnected) window.clearInterval(timer); else if (!document.hidden) void paint(); }, FRESH);
  });
  return card;
}

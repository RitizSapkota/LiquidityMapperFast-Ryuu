import { el } from '../dom.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { togglePanel, type Panel } from '../ui.ts';
import type { Store } from '../store.ts';
import type { LiqStanding } from '../liq-levels.ts';

/**
 * Ryuu Capital (2026-12-05): the liquidation outlook. For the next 15 minutes, hour or four hours: where forced selling (longs liquidated) and
 * forced buying (shorts liquidated) are most likely, by weighting the dollars at each liquidation level with the chance that price trades there
 * in that time.
 *
 * The chance is the textbook one for a random walk with no drift: P(touch) = 2 · (1 − Φ(|ln(level / price)| / σ√t)), with σ measured from the
 * last 24 hours of 5-minute closes. It is an estimate of where the pressure would be if price went there, not a forecast of where price goes:
 * markets have fat tails and trends, and the levels are an estimate too (Hyperliquid positions, as the liquidation column shows them).
 * In English, as the guide is (guide/ is not in the language packs).
 */
interface LevelSource { standing(): LiqStanding | null }
const HORIZONS = [{ label: '15m', min: 15 }, { label: '1h', min: 60 }, { label: '4h', min: 240 }] as const;
const SELL = [214, 51, 98], BUY = [23, 165, 137];

function phi(x: number): number {
  // Abramowitz and Stegun 7.1.26 for erf, |error| < 1.5e-7.
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
export function touchChance(level: number, price: number, sigma: number): number {
  if (!(level > 0) || !(price > 0) || !(sigma > 0)) return 0;
  return Math.min(1, 2 * (1 - phi(Math.abs(Math.log(level / price)) / sigma)));
}

/** σ of 5-minute log returns over the last day, from Binance's perpetual, else Bybit's. null when neither answers. */
async function fiveMinuteSigma(): Promise<number | null> {
  const closes = async (): Promise<number[]> => {
    try {
      const r = await fetch('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=5m&limit=289');
      if (r.ok) return ((await r.json()) as unknown[][]).map(k => Number(k[4]));
    } catch { /* next source */ }
    const r = await fetch('https://api.bybit.com/v5/market/kline?category=linear&symbol=BTCUSDT&interval=5&limit=289');
    const j = await r.json() as { result?: { list?: string[][] } };
    return (j.result?.list ?? []).map(k => Number(k[4])).reverse();
  };
  try {
    const c = (await closes()).filter(x => x > 0);
    if (c.length < 50) return null;
    const rets = c.slice(1).map((x, i) => Math.log(x / c[i]!));
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    return Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
  } catch { return null; }
}

const usd = (x: number): string => x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${x.toFixed(0)}`;
const px = (x: number): string => `$${Math.round(x).toLocaleString('en-US')}`;

/** A Max Pain cluster: the price window of the most liquidation dollars still standing on one side of the price. */
export interface PainCluster { p0: number; p1: number; usd: number; distPct: number }

/**
 * Ryuu Capital (directive 12 §2.3): Max Pain, the largest cluster of liquidations still standing below the price (longs, forced selling) and
 * above it (shorts, forced buying): the window `widthPct` % of the price wide, within `reachPct` % of it, that holds the most dollars. The
 * levels are Hyperliquid's positions only (the liquidation column's), so this is where that venue's leverage sits, not where price will go.
 */
export function maxPain(s: LiqStanding, price: number, widthPct = 0.5, reachPct = 10): { below: PainCluster | null; above: PainCluster | null } {
  const w = price * widthPct / 100, n = s.k.length, mid = (i: number): number => (s.k[i]! + 0.5) * s.step;
  const best = (sums: Float64Array, inSide: (p: number) => boolean): PainCluster | null => {
    let top: PainCluster | null = null, i = 0;
    for (let j = 0; j < n; j++) {
      if (!inSide(mid(j))) continue;
      if (i < j && !inSide(mid(i))) i = j;
      while (mid(j) - mid(i) >= w) i++;
      const usd = sums[j + 1]! - sums[i]!;
      if (usd > 0 && (!top || usd > top.usd)) {
        const p0 = s.k[i]! * s.step, p1 = (s.k[j]! + 1) * s.step, c = (p0 + p1) / 2;
        top = { p0, p1, usd, distPct: (c / price - 1) * 100 };
      }
    }
    return top;
  };
  if (!(price > 0) || n === 0) return { below: null, above: null };
  return {
    below: best(s.long, p => p < price && p >= price * (1 - reachPct / 100)),
    above: best(s.short, p => p > price && p <= price * (1 + reachPct / 100)),
  };
}

export interface Outlook { lo: number; hi: number; rows: { p0: number; p1: number; sell: number; buy: number }[]; sellBelow: number; buyAbove: number; sellTotal: number; buyTotal: number }

/** The expected forced dollars in `bands` price bands between price · e^(∓3σ√t), and what lies beyond them. */
export function outlookOf(s: LiqStanding, price: number, sigmaH: number, bands = 48): Outlook {
  const span = Math.max(3 * sigmaH, 0.015), lo = price * Math.exp(-span), hi = price * Math.exp(span);
  const rows = Array.from({ length: bands }, (_, i) => ({ p0: lo + (hi - lo) * i / bands, p1: lo + (hi - lo) * (i + 1) / bands, sell: 0, buy: 0 }));
  let sellBelow = 0, buyAbove = 0, sellTotal = 0, buyTotal = 0;
  for (let i = 0; i < s.k.length; i++) {
    const mid = (s.k[i]! + 0.5) * s.step, p = touchChance(mid, price, sigmaH);
    const sell = (s.long[i + 1]! - s.long[i]!) * p, buy = (s.short[i + 1]! - s.short[i]!) * p;
    sellTotal += sell; buyTotal += buy;
    if (mid < lo) { sellBelow += sell; continue; }
    if (mid >= hi) { buyAbove += buy; continue; }
    const r = rows[Math.min(bands - 1, Math.floor((mid - lo) / (hi - lo) * bands))]!;
    r.sell += sell; r.buy += buy;
  }
  return { lo, hi, rows, sellBelow, buyAbove, sellTotal, buyTotal };
}

function paint(canvas: HTMLCanvasElement, o: Outlook, price: number): void {
  const dpr = pixelRatio(), w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.scale(dpr, dpr);
  const css = getComputedStyle(canvas), text = css.color || '#ccc';
  const axis = 74, col = (w - axis - 12) / 2, top = 28, bottom = h - 8, y = (p: number): number => bottom - (p - o.lo) / (o.hi - o.lo) * (bottom - top);
  const max = Math.max(...o.rows.map(r => Math.max(r.sell, r.buy)), 1);
  ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = text; ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgb(${SELL})`; ctx.fillText('Forced selling (longs)', axis + col / 2, 12);
  ctx.fillStyle = `rgb(${BUY})`; ctx.fillText('Forced buying (shorts)', axis + col + 12 + col / 2, 12);
  for (const r of o.rows) {
    const y0 = y(r.p1), y1 = y(r.p0), hh = Math.max(1, y1 - y0);
    ctx.fillStyle = `rgba(${SELL},${(r.sell / max) ** 0.7})`; ctx.fillRect(axis, y0, col, hh);
    ctx.fillStyle = `rgba(${BUY},${(r.buy / max) ** 0.7})`; ctx.fillRect(axis + col + 12, y0, col, hh);
  }
  ctx.strokeStyle = 'rgba(128,128,128,0.35)'; ctx.fillStyle = text; ctx.textAlign = 'right';
  for (let i = 0; i <= 6; i++) {
    const p = o.lo + (o.hi - o.lo) * i / 6, yy = y(p);
    ctx.beginPath(); ctx.moveTo(axis - 4, yy); ctx.lineTo(w - 4, yy); ctx.stroke();
    ctx.fillText(px(p), axis - 8, yy);
  }
  const ys = y(price);
  ctx.strokeStyle = text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(axis - 4, ys); ctx.lineTo(w - 4, ys); ctx.stroke();
  ctx.font = 'bold 11px system-ui, sans-serif'; ctx.fillText(`Now ${px(price)}`, w - 8, ys - 9);
}

function heaviest(o: Outlook, side: 'sell' | 'buy'): string {
  const r = o.rows.reduce((a, b) => b[side] > a[side] ? b : a, o.rows[0]!);
  return r[side] > 0 ? `${px(r.p0)}–${px(r.p1)}` : '—';
}

/** The Liquidation outlook panel, under `anchor`. */
export function toggleOutlook(anchor: HTMLElement, store: Store, source: LevelSource): Panel | null {
  return togglePanel(anchor, { title: 'Liquidation outlook', width: 440, align: 'right' }, (_tools, body) => {
    body.classList.add('outlook-body');
    let horizon: number = HORIZONS[1].min, sigma5: number | null = null, asked = false;
    const status = el('span', { className: 'fine' }), canvas = el('canvas'), sum = el('div', { className: 'ol-sum' }), painRow = el('div', { className: 'ol-sum ol-pain', tip: 'The 0.5%-wide window within 10% of the price holding the most liquidation dollars still standing (Hyperliquid positions): where that leverage sits, not where price will go.' });
    const picks = HORIZONS.map(hz => el('button', { type: 'button', textContent: hz.label, onclick: () => { horizon = hz.min; draw(); } }));
    body.append(
      el('div', { className: 'ol-head' }, el('span', { textContent: 'BTC perpetual · where forced orders are most likely' }), el('div', { className: 'ol-horizon' }, ...picks)),
      canvas, sum, painRow,
      el('p', { className: 'fine', textContent: 'Darker = a larger share of the dollars that would be liquidated, weighted by the chance price trades there in the time chosen (from the last day\'s volatility). An estimate of pressure, not a forecast of direction. Not financial advice.' }),
      status);
    const draw = (): void => {
      for (const [i, b] of picks.entries()) b.setAttribute('aria-pressed', String(HORIZONS[i]!.min === horizon));
      const s = source.standing(), price = store.state.mark.price;
      if (!s || !(price > 0)) {
        status.textContent = 'Waiting for the liquidation levels (BTC only)…';
        if (!asked) { asked = true; const l = store.state.liqLevels; if (!l.on) store.set({ liqLevels: { ...l, on: true, liq: true } }); }
        return;
      }
      if (sigma5 === null) { status.textContent = 'Measuring volatility…'; return; }
      const sigmaH = sigma5 * Math.sqrt(horizon / 5), o = outlookOf(s, price, sigmaH);
      paint(canvas, o, price);
      const ratio = o.buyTotal > 0 && o.sellTotal > 0 ? (o.sellTotal >= o.buyTotal ? `${(o.sellTotal / o.buyTotal).toFixed(1)}× more forced selling` : `${(o.buyTotal / o.sellTotal).toFixed(1)}× more forced buying`) : '';
      sum.replaceChildren(
        el('div', {}, el('span', { textContent: 'Expected forced selling' }), el('b', { textContent: usd(o.sellTotal) }), el('span', { textContent: `Heaviest: ${heaviest(o, 'sell')}` })),
        el('div', {}, el('span', { textContent: 'Expected forced buying' }), el('b', { textContent: usd(o.buyTotal) }), el('span', { textContent: `Heaviest: ${heaviest(o, 'buy')}` })));
      const pain = maxPain(s, price), painText = (c: PainCluster | null): string => c ? `${px(c.p0)}–${px(c.p1)} · ${usd(c.usd)} · ${c.distPct >= 0 ? '+' : ''}${c.distPct.toFixed(2)}%` : '—';
      painRow.replaceChildren(
        el('div', { className: 'ol-pain-below' }, el('span', { textContent: 'Max Pain below (longs)' }), el('b', { textContent: painText(pain.below) })),
        el('div', { className: 'ol-pain-above' }, el('span', { textContent: 'Max Pain above (shorts)' }), el('b', { textContent: painText(pain.above) })));
      status.textContent = `Typical move in this time: ±${(sigmaH * 100).toFixed(2)}% (one σ). ${ratio}. Beyond the chart: ${usd(o.sellBelow)} selling below, ${usd(o.buyAbove)} buying above.`;
    };
    void fiveMinuteSigma().then(v => { sigma5 = v ?? 0.0015; draw(); });
    draw();
    const timer = window.setInterval(() => { if (!body.isConnected) { window.clearInterval(timer); return; } draw(); }, 5_000);
  });
}

/**
 * Radar (Ryuu, 2026-12-18, owner: "in the empty space add a really advanced cool feature that can assist with trading"): the Pulse box's
 * free room holds a map of what stands within 5 % of the price, both ways, on one strip:
 * - liquidations by price (the chart's own levels, liq-levels.ts): shorts' above, longs' below, each bar the dollars in its slice;
 * - the GEX walls and gamma flip of BTC's options (gex/layer.ts), as ticks;
 * - beside it, the nearest level each way with its distance, on which side more liquidations lie within 2 %, and the
 *   options' regime (below the flip dealers' hedging tends to add to moves, above it to damp them).
 * A read of where the levels stand, never a forecast. Office switch `radar`.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { usd } from '../format.ts';
import { paletteOf } from '../theme.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { switchedOff } from './announce.ts';
import { onTheWay, type LiqStanding } from '../liq-levels.ts';
import type { GexLevels } from '../gex/data.ts';
import type { Store } from '../store.ts';

export const SPAN = 0.05;
export const BINS = 40;

export interface Slice { lo: number; hi: number; usd: number }
/** The liquidations in each slice of the price's ±`span`, `bins` slices a side, nearest first (exported for the tests). */
export function slices(s: LiqStanding, px: number, span = SPAN, bins = BINS): { up: Slice[]; down: Slice[] } {
  const side = (dir: 1 | -1): Slice[] => {
    const out: Slice[] = [];
    let prev = 0;
    for (let i = 1; i <= bins; i++) {
      const edge = px * (1 + dir * span * i / bins), cum = onTheWay(s, px, edge)?.usd ?? 0;
      const a = px * (1 + dir * span * (i - 1) / bins);
      out.push({ lo: Math.min(a, edge), hi: Math.max(a, edge), usd: Math.max(0, cum - prev) });
      prev = Math.max(prev, cum);
    }
    return out;
  };
  return { up: side(1), down: side(-1) };
}

export interface RadarLevel { price: number; kind: 'call' | 'put' | 'flip' | 'shorts' | 'longs'; usd: number }
/** Within 2 % the share of liquidations above the price (0…1), null with none; and the nearest level each way (exported for the tests). */
export function radarRead(sl: { up: Slice[]; down: Slice[] } | null, gex: GexLevels | null, px: number): { pull: number | null; above: RadarLevel | null; below: RadarLevel | null } {
  const near = (list: Slice[]): number => list.filter(x => Math.abs((x.lo + x.hi) / 2 / px - 1) <= 0.02).reduce((a, x) => a + x.usd, 0);
  const up = sl ? near(sl.up) : 0, down = sl ? near(sl.down) : 0;
  const levels: RadarLevel[] = [];
  // The liquidation pools that stand out: a slice of at least twice its side's average and at least $250k.
  if (sl) for (const [list, kind] of [[sl.up, 'shorts'], [sl.down, 'longs']] as const) {
    const mean = list.reduce((a, x) => a + x.usd, 0) / Math.max(1, list.length);
    for (const x of list) if (x.usd >= 250_000 && x.usd >= 2 * mean) levels.push({ price: (x.lo + x.hi) / 2, kind, usd: x.usd });
  }
  if (gex) {
    for (const w of gex.callWalls) levels.push({ price: w.strike, kind: 'call', usd: w.usd });
    for (const w of gex.putWalls) levels.push({ price: w.strike, kind: 'put', usd: w.usd });
    if (gex.flip !== null) levels.push({ price: gex.flip, kind: 'flip', usd: 0 });
  }
  const pick = (dir: 1 | -1): RadarLevel | null => levels.filter(l => dir * (l.price - px) > px * 0.0005 && Math.abs(l.price / px - 1) <= SPAN * 2)
    .sort((a, b) => Math.abs(a.price - px) - Math.abs(b.price - px))[0] ?? null;
  return { pull: up + down > 0 ? up / (up + down) : null, above: pick(1), below: pick(-1) };
}

const COLORS = { call: '#6c7cff', put: '#e040fb', flip: '#f5a623' } as const;

export interface RadarFeed { liq(): LiqStanding | null; gex(): GexLevels | null; wantGex(): void; coin(): string }

export function mountRadar(box: HTMLElement, store: Store, feed: RadarFeed): void {
  const canvas = el('canvas', { class: 'rd-canvas' });
  const above = el('span', { class: 'rd-line up' }), below = el('span', { class: 'rd-line down' }), state = el('span', { class: 'rd-line rd-state' });
  const root = el('span', { class: 'rd ryuu-flag-radar', tip: t('Radar: liquidations within 5% of the price (shorts above, longs below), the GEX walls and gamma flip, the nearest level each way and where the larger pool lies. A read of the levels, not a forecast. Not financial advice.') },
    el('i', { class: 'rd-title', textContent: t('Radar ±5%') }), canvas, el('span', { class: 'rd-text' }, above, below, state));
  box.append(root);

  const fmt = (x: number): string => Math.round(x).toLocaleString('en-US');
  const name = (l: RadarLevel): string => l.kind === 'call' ? t('Call wall') : l.kind === 'put' ? t('Put wall') : l.kind === 'flip' ? t('Gamma flip')
    : l.kind === 'shorts' ? t('Shorts {usd}', { usd: '$' + usd(l.usd) }) : t('Longs {usd}', { usd: '$' + usd(l.usd) });
  const line = (l: RadarLevel | null, px: number, arrow: string): string => l ? `${arrow} ${fmt(l.price)} ${name(l)} ${l.price > px ? '+' : '−'}${Math.abs((l.price / px - 1) * 100).toFixed(1)}%` : `${arrow} –`;

  const paint = (): void => {
    if (switchedOff('radar') || root.offsetParent === null) return;
    const px = store.state.mark.price, btc = feed.coin() === 'BTC';
    if (btc) feed.wantGex();
    const liq = px > 0 ? feed.liq() : null, gex = btc ? feed.gex() : null;
    const sl = liq ? slices(liq, px) : null, read = px > 0 ? radarRead(sl, gex, px) : { pull: null, above: null, below: null };
    above.textContent = line(read.above, px, '↑'); below.textContent = line(read.below, px, '↓');
    const pull = read.pull === null ? t('Liquidations –') : Math.abs(read.pull - 0.5) < 0.05 ? t('Liquidations even') : read.pull >= 0.5 ? t('More above: {pct}%', { pct: String(Math.round(read.pull * 100)) }) : t('More below: {pct}%', { pct: String(Math.round((1 - read.pull) * 100)) });
    const regime = !gex || gex.flip === null ? '' : px < gex.flip ? ` · ${t('−γ moves can run')}` : ` · ${t('+γ moves damped')}`;
    // A line too long for the box is whole in its tip; the last one leaves its note there rather than end in dots (measured when it changes only).
    above.dataset.tip = above.textContent ?? ''; below.dataset.tip = below.textContent ?? '';
    // Any coin but BTC: its liquidations are the tracked wallets' (liq-url.ts `SAMPLE_ATTRIBUTION`), said here as on the chart.
    const words = pull + regime + (liq && !btc ? ` · ${t('sample')}` : '');
    if (state.dataset.tip !== words) {
      state.dataset.tip = state.textContent = words;
      if (words !== pull && state.scrollWidth > state.clientWidth) state.textContent = pull;
    }
    state.dataset.state = read.pull === null ? 'flat' : read.pull > 0.6 ? 'up' : read.pull < 0.4 ? 'down' : 'flat';

    // The strip: −5 % at the left, the price in the middle, +5 % at the right.
    const W = Math.max(40, Math.round(canvas.clientWidth)), H = Math.max(20, Math.round(canvas.clientHeight)), dpr = pixelRatio();
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
    const c = canvas.getContext('2d')!, p = paletteOf(store.state.theme);
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (!(px > 0)) return;
    const x = (price: number): number => W / 2 + (price / px - 1) / SPAN * (W / 2), base = H - 8;
    c.strokeStyle = p.line; c.lineWidth = 1; c.beginPath(); c.moveTo(0, base + 0.5); c.lineTo(W, base + 0.5); c.stroke();
    c.fillStyle = p.muted; c.font = '9px ui-monospace, monospace'; c.textBaseline = 'bottom';
    for (const pct of [-4, -2, 2, 4]) { const gx = x(px * (1 + pct / 100)); c.fillRect(Math.round(gx), base, 1, 3); }
    if (sl) {
      const top = Math.max(1, ...sl.up.map(s => s.usd), ...sl.down.map(s => s.usd));
      for (const [list, col] of [[sl.up, p.candleUp], [sl.down, p.candleDown]] as const) {
        c.fillStyle = col;
        for (const s of list) {
          if (!s.usd) continue;
          const h = Math.max(1, Math.sqrt(s.usd / top) * (base - 4)), x0 = x(s.lo), x1 = x(s.hi);
          c.globalAlpha = 0.85; c.fillRect(Math.min(x0, x1) + 0.5, base - h, Math.max(1, Math.abs(x1 - x0) - 1), h); c.globalAlpha = 1;
        }
      }
    }
    if (gex) {
      const ticks: [number, string][] = [...gex.callWalls.map(w => [w.strike, COLORS.call] as [number, string]), ...gex.putWalls.map(w => [w.strike, COLORS.put] as [number, string]), ...(gex.flip !== null ? [[gex.flip, COLORS.flip] as [number, string]] : [])];
      for (const [price, col] of ticks) {
        const gx = x(price);
        if (gx < 0 || gx > W) continue;
        c.strokeStyle = col; c.lineWidth = 2; c.setLineDash(col === COLORS.flip ? [3, 2] : []); c.beginPath(); c.moveTo(Math.round(gx) + 0.5, 1); c.lineTo(Math.round(gx) + 0.5, base); c.stroke(); c.setLineDash([]);
      }
    }
    c.fillStyle = p.text; c.fillRect(Math.round(W / 2), 0, 1, base + 4);
    c.textAlign = 'left'; c.fillStyle = p.muted; c.fillText('−5%', 1, H); c.textAlign = 'right'; c.fillText('+5%', W - 1, H);
  };
  window.setInterval(paint, 2_000);
  window.setTimeout(paint, 500);
}

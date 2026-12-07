/**
 * Ryuu Capital (directive 14 §1.4 / §3.3): the visual risk & margin calculator on the clean chart (/chart). Three lines laid over the chart,
 * Entry, Stop and Target, dragged by their tags; a small panel reads the account, the risk per trade and the leverage, and says at once the
 * dollars at risk, the position size, the margin it uses, the reward to risk and an estimated liquidation price. A calculator, never a call
 * to trade: the liquidation price is an estimate for an isolated linear perpetual (each exchange's margin rules differ). English, like
 * Ryuu's other panels under guide/.
 */

/** The maintenance margin the liquidation estimate assumes (0.5 %, a common first tier for BTC on the large venues). */
export const MAINT_MARGIN = 0.005;

export interface RiskInput { entry: number; stop: number; target: number; account: number; riskPct: number; leverage: number }
export interface RiskResult {
  side: 'long' | 'short';
  riskUsd: number; size: number; notional: number; margin: number;
  rewardUsd: number; rr: number; liq: number;
  stopPct: number; targetPct: number;
  /** The stop is beyond the estimated liquidation price: the position would be liquidated first. */
  liqBeforeStop: boolean;
  /** The margin is more than the account. */
  overMargin: boolean;
}

export function riskCalc(i: RiskInput): RiskResult | null {
  const { entry, stop, target, account, riskPct, leverage } = i;
  if (!(entry > 0) || !(stop > 0) || stop === entry || !(account > 0) || !(riskPct > 0) || !(leverage >= 1)) return null;
  const side = stop < entry ? 'long' : 'short', per = Math.abs(entry - stop);
  const riskUsd = account * riskPct / 100, size = riskUsd / per, notional = size * entry, margin = notional / leverage;
  const reward = target > 0 && (side === 'long' ? target > entry : target < entry) ? Math.abs(target - entry) * size : 0;
  const liq = side === 'long' ? entry * (1 - 1 / leverage + MAINT_MARGIN) : entry * (1 + 1 / leverage - MAINT_MARGIN);
  return {
    side, riskUsd, size, notional, margin, rewardUsd: reward, rr: reward / riskUsd, liq,
    stopPct: (stop / entry - 1) * 100, targetPct: target > 0 ? (target / entry - 1) * 100 : 0,
    liqBeforeStop: side === 'long' ? liq >= stop : liq <= stop,
    overMargin: margin > account,
  };
}

/** What the calculator lays over: the chart's plot in window pixels, and the price at a height (heat-pane.ts). */
export interface RiskChart {
  plotBox(): { left: number; top: number; width: number; height: number };
  yOfPrice(price: number): number;
  priceAtY(clientY: number): number;
  mark(): number;
  coin(): string;
}

const SAVED = 'ryuu-risk-calc-v1';
type Saved = { account: number; riskPct: number; leverage: number };
function readSaved(): Saved {
  try { const s = JSON.parse(localStorage.getItem(SAVED) ?? '') as Partial<Saved>; return { account: Number(s.account) || 10_000, riskPct: Number(s.riskPct) || 1, leverage: Number(s.leverage) || 10 }; } catch { return { account: 10_000, riskPct: 1, leverage: 10 }; }
}
const money = (x: number): string => `$${x.toLocaleString('en-US', { maximumFractionDigits: x >= 100 ? 0 : 2 })}`;
const px = (x: number): string => x.toLocaleString('en-US', { maximumFractionDigits: x >= 1000 ? 1 : x >= 1 ? 2 : 6 });
const pct = (x: number): string => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}%`;

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e;
};

/** Toggle the calculator over `chart`; true when it is now on. */
let active: { close(): void } | null = null;
export function toggleRiskCalc(chart: RiskChart): boolean {
  if (active) { active.close(); active = null; return false; }
  const saved = readSaved(), m = chart.mark() || 1;
  const prices = { entry: m, stop: m * 0.99, target: m * 1.02 };
  let coin = chart.coin();

  const layer = h('div', 'rk-layer');
  const lines = (['target', 'entry', 'stop'] as const).map(kind => {
    const line = h('div', `rk-line rk-${kind}`), tag = h('div', 'rk-tag');
    line.append(tag); layer.append(line);
    tag.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); tag.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => { const p = chart.priceAtY(ev.clientY); if (p > 0) { prices[kind] = p; paint(); } };
      const up = (): void => { tag.removeEventListener('pointermove', move); tag.removeEventListener('pointerup', up); tag.removeEventListener('pointercancel', up); };
      tag.addEventListener('pointermove', move); tag.addEventListener('pointerup', up); tag.addEventListener('pointercancel', up);
    });
    return { kind, line, tag };
  });

  const panel = h('aside', 'rk-panel');
  panel.setAttribute('aria-label', 'Risk and margin calculator');
  const field = (label: string, value: number, step: string, suffix: string, set: (v: number) => void): HTMLElement => {
    const input = h('input'); input.type = 'number'; input.value = String(value); input.step = step; input.min = '0';
    input.oninput = () => { const v = Number(input.value); if (v > 0) { set(v); save(); paint(); } };
    const row = h('label', 'rk-field'); row.append(h('span', '', label), input, h('i', '', suffix)); return row;
  };
  const out = h('div', 'rk-out'), warn = h('div', 'rk-warn');
  const flip = h('button', 'rk-flip', 'Flip long/short'); flip.type = 'button';
  flip.onclick = () => { const e = prices.entry; prices.stop = 2 * e - prices.stop; prices.target = 2 * e - prices.target; paint(); };
  const reset = h('button', 'rk-flip', 'To price'); reset.type = 'button';
  reset.onclick = () => { const k = (chart.mark() || prices.entry) / prices.entry; prices.entry *= k; prices.stop *= k; prices.target *= k; paint(); };
  const close = h('button', 'rk-x', '×'); close.type = 'button'; close.title = 'Close the calculator';
  close.onclick = () => { active?.close(); active = null; document.querySelector('.cc-risk')?.setAttribute('aria-pressed', 'false'); };
  panel.append(
    h('div', 'rk-head', 'Risk & margin'), close,
    field('Account', saved.account, '100', '$', v => { saved.account = v; }),
    field('Risk', saved.riskPct, '0.1', '%', v => { saved.riskPct = v; }),
    field('Leverage', saved.leverage, '1', '×', v => { saved.leverage = v; }),
    out, warn, h('div', 'rk-btns'),
    h('small', 'rk-note', 'Drag the Entry, Stop and Target tags. Liquidation is estimated for an isolated linear perpetual (0.5% maintenance); each exchange\'s rules differ. A calculator, not advice.'));
  panel.querySelector('.rk-btns')!.append(flip, reset);
  const save = (): void => { try { localStorage.setItem(SAVED, JSON.stringify(saved)); } catch { /* storage unavailable */ } };

  const row = (k: string, v: string, cls = ''): HTMLElement => { const r = h('div', `rk-row ${cls}`.trim()); r.append(h('span', '', k), h('b', '', v)); return r; };
  let raf = 0, shown = '';
  const paint = (): void => {
    const r = riskCalc({ ...prices, ...saved });
    const box = chart.plotBox();
    layer.style.left = `${box.left}px`; layer.style.top = `${box.top}px`; layer.style.width = `${box.width}px`; layer.style.height = `${box.height}px`;
    for (const l of lines) {
      const y = chart.yOfPrice(prices[l.kind]) - box.top;
      l.line.hidden = !(y >= -2 && y <= box.height + 2);
      l.line.style.top = `${Math.round(y)}px`;
      const word = l.kind === 'entry' ? 'Entry' : l.kind === 'stop' ? 'Stop' : 'Target';
      const extra = !r ? '' : l.kind === 'stop' ? ` · −${money(r.riskUsd)} (${pct(r.stopPct)})` : l.kind === 'target' && r.rewardUsd > 0 ? ` · +${money(r.rewardUsd)} (${pct(r.targetPct)})` : l.kind === 'entry' ? ` · ${r.side.toUpperCase()}` : '';
      const text = `${word} ${px(prices[l.kind])}${extra}`;
      if (l.tag.textContent !== text) l.tag.textContent = text;
    }
    const key = `${prices.entry}|${prices.stop}|${prices.target}|${saved.account}|${saved.riskPct}|${saved.leverage}|${coin}`;
    if (key === shown) return;
    shown = key;
    if (!r) { out.replaceChildren(row('Set a stop away from the entry', '')); warn.textContent = ''; return; }
    out.replaceChildren(
      row('$ Risk', money(r.riskUsd), 'rk-risk'),
      row('Position size', `${r.size.toLocaleString('en-US', { maximumFractionDigits: r.size >= 100 ? 0 : 4 })} ${coin} · ${money(r.notional)}`),
      row('Margin used', `${money(r.margin)} (${(r.margin / saved.account * 100).toFixed(1)}% of account)`),
      row('Reward : risk', r.rewardUsd > 0 ? `${r.rr.toFixed(2)} R · +${money(r.rewardUsd)}` : '–'),
      row('Est. liquidation', `${px(r.liq)} (${pct((r.liq / prices.entry - 1) * 100)})`, 'rk-liq'));
    warn.textContent = r.liqBeforeStop ? 'The estimated liquidation price is before your stop: lower the leverage or move the stop.'
      : r.overMargin ? 'The margin is more than the account: lower the size or raise the leverage.' : '';
  };
  const loop = (): void => { if (chart.coin() !== coin) { coin = chart.coin(); reset.click(); } paint(); raf = requestAnimationFrame(loop); };
  document.body.append(layer, panel);
  loop();
  active = { close: () => { cancelAnimationFrame(raf); layer.remove(); panel.remove(); } };
  return true;
}

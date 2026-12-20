import { el } from './dom.ts';
import { t } from './i18n.ts';

/**
 * Ryuu (2026-12-14, owner): the free public chart. A visitor who is not a member opens /chart and the server marks the page
 * `<html data-access="delayed" data-delay="5" data-price="$45">` (functions/_middleware.js, Back Office › Access). The page then runs that
 * many minutes behind the market (replay/clock.ts `startDelay`) and says so, with the way to go live. Members never get the mark.
 * The delay is applied in the browser: it keeps the free chart honest for a visitor, it is not a lock on the exchanges' public data.
 */

const MAX_MIN = 60;

/** The free chart's delay in minutes, 0 on a member's page. In development `?delayed` (or `?delayed=10`) tries it without the server. */
export function freeDelayMinutes(root: HTMLElement = document.documentElement, search = location.search, dev = import.meta.env?.DEV === true): number {
  const clamp = (n: number): number => Math.min(MAX_MIN, Math.max(1, Math.round(n)));
  if (root.dataset.access === 'delayed') return clamp(Number(root.dataset.delay) || 15);
  const q = new URLSearchParams(search);
  if (dev && q.has('delayed')) return clamp(Number(q.get('delayed')) || 15);
  return 0;
}

/**
 * Ryuu (2026-12-20, owner): how much of the chart the free visitor gets (Back Office › Access, `<html data-free-tools>`). 'half' (the default):
 * every average and oscillator, volume profile, key levels, the order-book heatmap and the drawing tools. 'basic': candles, volume, EMA and
 * SMA. Order flow, footprint, TPO, liquidations, GEX, cohorts, the DOM and news stay members-only either way. In development `?freetools=basic`.
 */
export type FreeTools = 'basic' | 'half';
export function freeTools(root: HTMLElement = document.documentElement, search = location.search, dev = import.meta.env?.DEV === true): FreeTools {
  const v = root.dataset.freeTools ?? (dev ? new URLSearchParams(search).get('freetools') : null);
  return v === 'basic' ? 'basic' : 'half';
}
/** The indicators (guide/indicators.ts keys) a free visitor may switch on. */
export function freeIndicators(tools: FreeTools): readonly string[] {
  return tools === 'basic' ? ['ema', 'sma'] : ['ema', 'sma', 'vwap', 'rvwap', 'bb', 'amtvwap', 'hull', 'rsi', 'stochrsi', 'macd'];
}

/** The notice on the free chart: always in view, the delay in words, and the upgrade to live at the membership price. */
export function delayNotice(minutes: number, price = document.documentElement.dataset.price || '$45'): HTMLElement {
  const next = encodeURIComponent('/chart');
  return el('div', { class: 'delay-notice', role: 'status' },
    el('span', { class: 'dn-dot', ariaHidden: 'true' }),
    el('b', { textContent: t('Delayed {n} min', { n: minutes }) }),
    el('span', { class: 'dn-text', textContent: t('Free chart: prices, book and flow are {n} minutes behind the market.', { n: minutes }) }),
    el('a', { class: 'dn-go', href: '/join', textContent: t('Go live · {price}/month', { price }) }),
    el('a', { class: 'dn-in', href: `/signin?next=${next}`, textContent: t('Member sign in') }));
}

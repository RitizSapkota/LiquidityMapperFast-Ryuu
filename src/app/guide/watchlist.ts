import { el } from '../dom.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';
import type { Coin } from '../../shared/coins.ts';

/**
 * Ryuu Capital (2026-12-09): the Watchlist tab on the terminal's right edge. A visitor stars coins (this browser keeps the list), and the
 * panel shows each with its last price and 24 h change, read from Binance's public futures tickers (Bybit's for a coin Binance does not list)
 * every ten seconds while it is open. A row opens that coin. Not advice.
 */

const LIST_KEY = 'ryuu-watchlist', OPEN_KEY = 'ryuu-watchlist-open', MAX = 30;
const BINANCE = 'https://fapi.binance.com/fapi/v1/ticker/24hr', BYBIT = 'https://api.bybit.com/v5/market/tickers?category=linear';

export function readList(raw: string | null): string[] {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === 'string' && /^[A-Za-z0-9]{1,20}$/.test(c)))].slice(0, MAX) : []; } catch { return []; }
}
const load = (): string[] => { try { return readList(localStorage.getItem(LIST_KEY)); } catch { return []; } };
const store = (list: readonly string[]): void => { try { localStorage.setItem(LIST_KEY, JSON.stringify(list)); } catch { /* private mode */ } };

export function starred(coin: string): boolean { return load().includes(coin); }
/** Star or unstar a coin; tells the page (the toolbar star and the panel follow). */
export function setStar(coin: string, on: boolean): void {
  const list = load().filter(c => c !== coin);
  store(on ? [...list, coin].slice(0, MAX) : list);
  dispatchEvent(new CustomEvent('ryuu-watchlist'));
}

/** A price as a trader reads it: more decimals the smaller it is. */
export function priceText(p: number): string {
  if (!(p > 0)) return '–';
  const d = p >= 1000 ? 1 : p >= 10 ? 2 : p >= 1 ? 3 : p >= 0.01 ? 5 : 8;
  return p.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

interface Quote { price: number; change: number }

async function quotes(coins: readonly Coin[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  const get = async (url: string): Promise<unknown> => { try { const r = await fetch(url, { signal: AbortSignal.timeout(6000) }); return r.ok ? await r.json() : null; } catch { return null; } };
  if (coins.some(c => c.markets.binance)) {
    const rows = await get(BINANCE) as { symbol: string; lastPrice: string; priceChangePercent: string }[] | null;
    const by = new Map((rows ?? []).map(r => [r.symbol, r]));
    for (const c of coins) {
      const l = c.markets.binance, r = l && by.get(l.symbol);
      if (l && r) out.set(c.coin, { price: Number(r.lastPrice) / (l.unit || 1), change: Number(r.priceChangePercent) });
    }
  }
  if (coins.some(c => !out.has(c.coin) && c.markets.bybit)) {
    const j = await get(BYBIT) as { result?: { list?: { symbol: string; lastPrice: string; price24hPcnt: string }[] } } | null;
    const by = new Map((j?.result?.list ?? []).map(r => [r.symbol, r]));
    for (const c of coins) {
      const l = c.markets.bybit, r = l && by.get(l.symbol);
      if (!out.has(c.coin) && l && r) out.set(c.coin, { price: Number(r.lastPrice) / (l.unit || 1), change: Number(r.price24hPcnt) * 100 });
    }
  }
  return out;
}

/** Mounts the tab and its panel, and a star beside the coin in `starHost` (the toolbar). */
export function mountWatchlist(starHost?: Element | null): void {
  if (document.querySelector('.wl-tab')) return;
  const tab = el('button', { type: 'button', class: 'wl-tab', tip: 'Watchlist: the coins you starred, with price and 24 h change. Click one to open it.' }, el('i', { class: 'edge-chev', ariaHidden: 'true' }), el('span', { textContent: 'Watchlist' }));
  const panel = el('aside', { class: 'wl-panel', ariaLabel: 'Watchlist' });
  const input = el('input', { class: 'wl-input', placeholder: 'Add a coin (BTC, SOL, HYPE…)', spellcheck: false, autocomplete: 'off' });
  input.setAttribute('list', 'wl-coins');
  const options = el('datalist', { id: 'wl-coins' });
  const note = el('p', { class: 'wl-note', role: 'status' });
  const body = el('div', { class: 'wl-body' });
  const here = currentCoin().coin;
  const starThis = el('button', { type: 'button', class: 'wl-add' });
  panel.append(
    el('header', { class: 'wl-head' }, el('b', { textContent: 'WATCHLIST' }), el('button', { type: 'button', class: 'wl-x', textContent: '×', ariaLabel: 'Close', onclick: () => toggle(false) })),
    el('div', { class: 'wl-form' }, input, options, starThis), note, body,
    el('p', { class: 'wl-foot', textContent: 'Prices from Binance and Bybit public tickers, every 10 s. Kept in this browser. Not financial advice.' }));
  document.body.append(tab, panel);

  // The star beside the coin in the toolbar.
  const star = el('button', { type: 'button', class: 'wl-star' });
  if (starHost) starHost.after(star);
  const paintStars = (): void => {
    const on = starred(here);
    star.textContent = on ? '★' : '☆'; star.classList.toggle('on', on);
    star.dataset.tip = on ? `Remove ${here} from your watchlist` : `Add ${here} to your watchlist`; star.ariaLabel = star.dataset.tip;
    starThis.textContent = on ? `★ ${here}` : `☆ Add ${here}`; starThis.classList.toggle('on', on);
  };
  star.onclick = () => setStar(here, !starred(here));
  starThis.onclick = () => setStar(here, !starred(here));

  let coins: Coin[] = [], timer = 0;
  const say = (t: string): void => { note.textContent = t; window.setTimeout(() => { if (note.textContent === t) note.textContent = ''; }, 5000); };
  const add = (): void => {
    const want = input.value.trim().toUpperCase();
    if (!want) return;
    const c = coins.find(x => x.coin.toUpperCase() === want);
    if (!c) { say(`${want} is not in the terminal's coin list.`); return; }
    if (load().length >= MAX) { say(`The watchlist holds ${MAX} coins. Remove one first.`); return; }
    input.value = ''; setStar(c.coin, true);
  };
  input.onkeydown = e => { if (e.key === 'Enter') add(); };
  input.onchange = add;

  const draw = async (): Promise<void> => {
    if (!coins.length) {
      coins = (await loadCatalogue()).coins;
      options.replaceChildren(...coins.slice(0, 400).map(c => el('option', { value: c.coin })));
    }
    const list = load();
    if (!list.length) { body.replaceChildren(el('p', { class: 'wl-empty', textContent: 'No coins yet. Star the coin you are on (☆ beside its name), or add one above.' })); return; }
    const chosen = list.map(n => coins.find(c => c.coin === n)).filter((c): c is Coin => !!c);
    const q = await quotes(chosen);
    body.replaceChildren(...list.map(name => {
      const v = q.get(name), up = (v?.change ?? 0) >= 0;
      const row = el('div', { class: `wl-row${name === here ? ' here' : ''}`, role: 'button', tabIndex: 0, tip: `Open ${name}` },
        el('b', { textContent: name }),
        el('span', { class: 'wl-px', textContent: v ? priceText(v.price) : '–' }),
        el('span', { class: `wl-ch ${v ? (up ? 'up' : 'down') : ''}`, textContent: v ? `${up ? '+' : ''}${v.change.toFixed(2)}%` : '' }),
        el('button', { type: 'button', class: 'wl-rm', textContent: '✕', ariaLabel: `Remove ${name}`, onclick: (e: Event) => { e.stopPropagation(); setStar(name, false); } }));
      row.onclick = () => switchCoin(name);
      row.onkeydown = e => { if (e.key === 'Enter') switchCoin(name); };
      return row;
    }));
  };

  const toggle = (open: boolean): void => {
    // One side panel at a time: the wallets panel closes for this one.
    if (open) document.querySelector<HTMLElement>('.tw-tab.on')?.click();
    panel.classList.toggle('open', open); tab.classList.toggle('on', open);
    document.documentElement.classList.toggle('wl-open', open);
    try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* private mode */ }
    window.clearInterval(timer);
    if (open) { void draw(); timer = window.setInterval(() => { if (document.visibilityState === 'visible') void draw(); }, 10_000); }
  };
  tab.onclick = () => toggle(!panel.classList.contains('open'));
  // The wallets tab opening closes this one.
  document.addEventListener('click', e => { if ((e.target as Element | null)?.closest?.('.tw-tab') && panel.classList.contains('open')) toggle(false); }, true);
  addEventListener('ryuu-watchlist', () => { paintStars(); if (panel.classList.contains('open')) void draw(); });
  addEventListener('storage', e => { if (e.key === LIST_KEY) { paintStars(); if (panel.classList.contains('open')) void draw(); } });
  paintStars();
  let wasOpen = false;
  try { wasOpen = localStorage.getItem(OPEN_KEY) === '1'; } catch { /* private mode */ }
  if (wasOpen) toggle(true);
}

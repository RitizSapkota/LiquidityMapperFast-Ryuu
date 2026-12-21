import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';
import { switchedOff } from './announce.ts';
import type { Coin } from '../../shared/coins.ts';
import { LIST_KEY, MAX, loadList as load, priceText, setStar, starred } from './watchlist-data.ts';
import type { WatchlistPane } from './watchlist-pane.ts';

export { readList, priceText, setStar, starred } from './watchlist-data.ts';

/**
 * Ryuu Capital (2026-12-09): the Watchlist tab on the terminal's right edge, and a star beside the coin in the toolbar.
 * 2026-12-21 (owner: "a watchlist that can stay open all the time, with all markets"): the panel holds the watchlist pane
 * (guide/watchlist-pane.ts: My list, Top markets, All, with OI and volume), and **Pin open** keeps it open across reloads, beside the chart
 * where the screen is wide enough. With the Office switch `flag_watchlist` off, the panel is the first, simple list of starred coins.
 */

const OPEN_KEY = 'ryuu-watchlist-open', PIN_KEY = 'ryuu-watchlist-pin';
const BINANCE = 'https://fapi.binance.com/fapi/v1/ticker/24hr', BYBIT = 'https://api.bybit.com/v5/market/tickers?category=linear';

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

/** The first watchlist (Office switch `flag_watchlist` off): starred coins with price and 24 h change. Returns what stops it. */
function mountSimple(host: HTMLElement, here: string, isOpen: () => boolean): () => void {
  const input = el('input', { class: 'wl-input', placeholder: t('Add a coin (BTC, SOL, HYPE…)'), ariaLabel: t('Add a coin'), spellcheck: false, autocomplete: 'off' });
  input.setAttribute('list', 'wl-coins');
  const options = el('datalist', { id: 'wl-coins' });
  const note = el('p', { class: 'wl-note', role: 'status' });
  const body = el('div', { class: 'wl-body' });
  const starThis = el('button', { type: 'button', class: 'wl-add' });
  host.replaceChildren(el('div', { class: 'wl-form' }, input, options, starThis), note, body,
    el('p', { class: 'wl-foot', textContent: t('Prices from Binance and Bybit public tickers, every 10 s. Kept in this browser. Not financial advice.') }));
  const paintAdd = (): void => { const on = starred(here); starThis.textContent = on ? `★ ${here}` : `☆ ${t('Add {coin}', { coin: here })}`; starThis.classList.toggle('on', on); };
  starThis.onclick = () => setStar(here, !starred(here));

  let coins: Coin[] = [];
  const say = (text: string): void => { note.textContent = text; window.setTimeout(() => { if (note.textContent === text) note.textContent = ''; }, 5000); };
  const add = (): void => {
    const want = input.value.trim().toUpperCase();
    if (!want) return;
    const c = coins.find(x => x.coin.toUpperCase() === want);
    if (!c) { say(t("{coin} is not in the terminal's coin list.", { coin: want })); return; }
    if (load().length >= MAX) { say(t('The watchlist holds {n} coins. Remove one first.', { n: MAX })); return; }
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
    if (!list.length) { body.replaceChildren(el('p', { class: 'wl-empty', textContent: t('No coins yet. Star the coin you are on (☆ beside its name), or add one above.') })); return; }
    const chosen = list.map(n => coins.find(c => c.coin === n)).filter((c): c is Coin => !!c);
    const q = await quotes(chosen);
    body.replaceChildren(...list.map(name => {
      const v = q.get(name), up = (v?.change ?? 0) >= 0;
      const row = el('div', { class: `wl-row${name === here ? ' here' : ''}`, role: 'button', tabIndex: 0, tip: t('Open {coin}', { coin: name }) },
        el('b', { textContent: name }),
        el('span', { class: 'wl-px', textContent: v ? priceText(v.price) : '–' }),
        el('span', { class: `wl-ch ${v ? (up ? 'up' : 'down') : ''}`, textContent: v ? `${up ? '+' : ''}${v.change.toFixed(2)}%` : '' }),
        el('button', { type: 'button', class: 'wl-rm', textContent: '✕', ariaLabel: t('Remove {coin}', { coin: name }), onclick: (e: Event) => { e.stopPropagation(); setStar(name, false); } }));
      row.onclick = () => switchCoin(name);
      row.onkeydown = e => { if (e.key === 'Enter') switchCoin(name); };
      return row;
    }));
  };
  const onList = (): void => { paintAdd(); if (isOpen()) void draw(); };
  const onStorage = (e: StorageEvent): void => { if (e.key === LIST_KEY) onList(); };
  addEventListener('ryuu-watchlist', onList);
  addEventListener('storage', onStorage);
  paintAdd(); void draw();
  const timer = window.setInterval(() => { if (isOpen() && document.visibilityState === 'visible') void draw(); }, 10_000);
  return () => { window.clearInterval(timer); removeEventListener('ryuu-watchlist', onList); removeEventListener('storage', onStorage); host.replaceChildren(); };
}

const phone = (): boolean => (document.documentElement.dataset.layout ?? '').startsWith('phone');
const proWanted = (): boolean => !switchedOff('watchlist');

/**
 * Ryuu (2026-12-21, owner: "place panels wherever they like", "a watchlist that can stay open all the time"): the page can stand the
 * watchlist in a column beside the map (layout.ts side pane 'watch'), dragged by its header to either side, over or under the flow column,
 * the book and the News. `open` flips the page's switch; `host` is where the pane goes, filled once. Not on a phone, nor with the Office
 * switches `dockpanels` or `watchlist` off: the panel over the edge then, as before.
 */
export interface WatchDock { open(on: boolean): void; isOpen(): boolean; host: HTMLElement; usable(): boolean }
let dock: WatchDock | null = null, onDock: () => void = () => {};
export function dockWatchlist(d: WatchDock): void { dock = d; onDock(); }
/** The page's switch changed (the column's ×, a layout applied): the pane is filled the first time it opens, and the tab follows. */
export function watchDockChanged(): void { onDock(); }

/** Mounts the tab and its panel, and a star beside the coin in `starHost` (the toolbar). */
export function mountWatchlist(starHost?: Element | null): void {
  if (document.querySelector('.wl-tab')) return;
  const here = currentCoin().coin;
  const tab = el('button', { type: 'button', class: 'wl-tab' }, el('i', { class: 'edge-chev', ariaHidden: 'true' }), el('span', { textContent: t('Watchlist') }));
  const panel = el('aside', { class: 'wl-panel', ariaLabel: t('Watchlist') });
  const pin = el('button', { type: 'button', class: 'wl-pin', textContent: t('Pin open'), tip: t('Keep the watchlist open, also after a reload, beside the chart where the screen has room.') });
  const content = el('div', { class: 'wl-content' });
  const close = el('button', { type: 'button', class: 'wl-x', textContent: '×', ariaLabel: t('Close') });
  panel.append(el('header', { class: 'wl-head' }, el('b', { textContent: t('Watchlist') }), el('span', { class: 'wl-head-r' }, pin, close)), content);
  document.body.append(tab, panel);

  // The star beside the coin in the toolbar.
  const star = el('button', { type: 'button', class: 'wl-star' });
  if (starHost) starHost.after(star);
  const paintStar = (): void => {
    const on = starred(here);
    star.textContent = on ? '★' : '☆'; star.classList.toggle('on', on);
    star.dataset.tip = on ? t('Remove {coin} from your watchlist', { coin: here }) : t('Add {coin} to your watchlist', { coin: here }); star.ariaLabel = star.dataset.tip;
  };
  star.onclick = () => setStar(here, !starred(here));

  let pinned = false;
  const isOpen = (): boolean => panel.classList.contains('open');
  // `keep`: the pin let go for a while (the Office switch off, the column taking over), not by the person: what they chose is kept for later.
  const setPinned = (on: boolean, keep = false): void => {
    const was = pinned;
    pinned = on && proWanted();
    pin.classList.toggle('on', pinned); pin.ariaPressed = String(pinned);
    document.documentElement.classList.toggle('wl-pinned', pinned);
    if (!keep) try { localStorage.setItem(PIN_KEY, pinned ? '1' : '0'); } catch { /* private mode */ }
    // The chart takes the room the panel leaves it, or gives it back.
    if (was !== pinned) dispatchEvent(new Event('resize'));
  };

  // What fills the panel: the pane, or the simple list with the Office switch off. The switches arrive a moment after the page starts.
  let mode: 'pro' | 'simple' | null = null, pane: WatchlistPane | null = null, stopSimple: (() => void) | null = null;
  const fill = (): void => {
    const want = proWanted() ? 'pro' : 'simple';
    if (want === mode) { pane?.refresh(); return; }
    pane?.destroy(); pane = null; stopSimple?.(); stopSimple = null;
    mode = want;
    panel.classList.toggle('wl-pro', want === 'pro');
    pin.hidden = want !== 'pro';
    if (want === 'simple') { setPinned(false, true); stopSimple = mountSimple(content, here, isOpen); }
    else {
      // Back on: the pin the person left is theirs again.
      let was = false; try { was = localStorage.getItem(PIN_KEY) === '1'; } catch { /* private mode */ }
      if (was && !phone() && !useCol()) setPinned(true);
      void import('./watchlist-pane.ts').then(m => { if (mode === 'pro' && !pane) pane = m.mountWatchlistPane(content); });
    }
  };
  const paintTab = (): void => {
    tab.dataset.tip = proWanted() ? t('Watchlist: every market with price, 24 h change, open interest and volume, and your own list. Click one to open it.')
      : t('Watchlist: the coins you starred, with price and 24 h change. Click one to open it.');
  };
  new MutationObserver(() => { paintTab(); if (mode !== null && isOpen()) fill(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-ryuu-off'] });

  const toggle = (open: boolean): void => {
    // One side panel at a time: the wallets panel closes for this one (a pinned watchlist stays under the others instead).
    if (open && !pinned) document.querySelector<HTMLElement>('.tw-tab.on')?.click();
    panel.classList.toggle('open', open); tab.classList.toggle('on', open);
    document.documentElement.classList.toggle('wl-open', open);
    try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* private mode */ }
    if (open) fill();
    if (pinned) dispatchEvent(new Event('resize'));
  };
  pin.onclick = () => setPinned(!pinned);
  // The column: what the pin did, done by the layout (the column takes its room beside the map, and is dragged where it is wanted).
  const useCol = (): boolean => !!dock && dock.usable() && proWanted();
  let colPane: WatchlistPane | null = null;
  const colSync = (): void => {
    // Docked, the column has its own edge tab when closed (the layout's): the slide-over's tab goes (review 2026-12-21: it stood over the book).
    document.documentElement.classList.toggle('wl-docked', useCol());
    if (!useCol()) { if (!isOpen()) tab.classList.remove('on'); return; }
    if (pinned || isOpen()) { setPinned(false); toggle(false); dock!.open(true); }
    const open = dock!.isOpen();
    tab.classList.toggle('on', open);
    if (open && !colPane) void import('./watchlist-pane.ts').then(m => { if (!colPane) { colPane = m.mountWatchlistPane(dock!.host); } });
    else colPane?.refresh();
  };
  onDock = colSync;
  // Closing a pinned watchlist unpins it: the pin means "open", and closed is what was asked.
  close.onclick = () => { setPinned(false); toggle(false); };
  tab.onclick = () => { if (useCol()) { dock!.open(!dock!.isOpen()); colSync(); return; } if (isOpen()) setPinned(false); toggle(!isOpen()); };
  // The wallets tab opening closes this one, unless it is pinned.
  document.addEventListener('click', e => { if ((e.target as Element | null)?.closest?.('.tw-tab') && isOpen() && !pinned) toggle(false); }, true);
  addEventListener('ryuu-watchlist', paintStar);
  addEventListener('storage', e => { if (e.key === LIST_KEY) paintStar(); });
  paintStar(); paintTab();
  let wasOpen = false, wasPinned = false;
  try { wasOpen = localStorage.getItem(OPEN_KEY) === '1'; wasPinned = localStorage.getItem(PIN_KEY) === '1'; } catch { /* private mode */ }
  // A phone has no room beside the chart: there the panel opens only as it was left, and the pin waits for a wider screen.
  if (wasPinned && !phone()) { setPinned(true); toggle(true); } else if (wasOpen) toggle(true);
  colSync();
}

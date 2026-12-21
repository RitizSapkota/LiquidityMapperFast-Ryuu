import { el } from './dom.ts';
import { compactBar } from './device.ts';
import { makeDraggable } from './drag.ts';
import { usd } from './format.ts';
import { COIN_VENUES, MIN_MARKETS, TRADFI_ADDED, isSingleMarket, tradfiKind, type Catalogue, type Coin, type CoinVenue, type TradfiKind } from '../shared/coins.ts';
import { venueLabel } from './venues.ts';
import { followsName } from './tradfi.ts';
import { switchedOff } from './guide/announce.ts';
import { liqBeyondBtcOff } from './liq-url.ts';
import { currentCoin, loadCatalogue, sizeScale, switchCoin } from './coin.ts';
import { t } from './i18n.ts';

/** Rows drawn before the person types: enough to scroll through the largest coins, and the search finds the rest. */
const FIRST_ROWS = 60;

/** Other names a single market is looked for by (spaces and signs left out of both). */
const ALSO: Readonly<Record<string, readonly string[]>> = {
  SP500: ['SNP500', 'US500', 'SPX500', 'SPY'], XYZ100: ['NASDAQ100', 'NAS100', 'NDX100', 'US100', 'QQQ'],
  NVDA: ['NVIDIA'], AAPL: ['APPLE'], TSLA: ['TESLA'], GOLD: ['XAU', 'XAUUSD'], SILVER: ['XAG', 'XAGUSD'],
  CL: ['WTI', 'OIL', 'CRUDE', 'USOIL'], BRENTOIL: ['BRENT', 'UKOIL', 'OIL', 'CRUDE'],
};

/** The groups of the picker's markets list (ATAS-style: what kind of market on the left, the exchanges under it; owner, 2026-12-20). */
export type CoinGroup = 'all' | 'crypto' | TradfiKind;
export const COIN_GROUPS: readonly CoinGroup[] = ['all', 'crypto', 'index', 'stock', 'commodity'];
/** Whether a coin belongs to a group. */
export const inGroup = (coin: string, group: CoinGroup): boolean => group === 'all' || (group === 'crypto' ? tradfiKind(coin) === null : tradfiKind(coin) === group);
/** The coins the picker offers: with the Office switch `flag_tradfi` off, the markets it added are left out (the two indexes stay). */
export const offered = (coins: readonly Coin[], tradfi: boolean): Coin[] => tradfi ? [...coins] : coins.filter(c => !TRADFI_ADDED.includes(c.coin));
/** The coins of a group listed on a venue (null: on any), in the list's order. */
export const browse = (coins: readonly Coin[], group: CoinGroup, venue: CoinVenue | null): Coin[] => coins.filter(c => inGroup(c.coin, group) && (venue === null || !!c.markets[venue]));

/** The coins whose name starts with what was typed first, then those that contain it, then those known by it too, in the list's order (by volume). */
export function matchCoins(coins: readonly Coin[], query: string): Coin[] {
  const q = query.trim().toUpperCase();
  if (!q) return [...coins];
  const bare = q.replace(/&/g, 'N').replace(/[^A-Z0-9]/g, '');
  const also = (c: Coin): boolean => bare.length > 1 && isSingleMarket(c.coin) && [c.coin, ...ALSO[c.coin] ?? []].some(name => name.startsWith(bare));
  const starts = coins.filter(c => c.coin.startsWith(q)), holds = coins.filter(c => !c.coin.startsWith(q) && c.coin.includes(q));
  return [...starts, ...holds, ...coins.filter(c => !c.coin.includes(q) && also(c))];
}

/** "×0.1", "×0.04": how a coin's size settings compare with BTC's. */
export const scaleText = (scale: number): string => `×${Number(scale.toPrecision(2))}`;

/**
 * The coin picker: the coins on most of the markets, largest first, with a search. Choosing one loads the page again on it (app/coin.ts),
 * so nothing here changes the running page. `liq`: Liquidation levels are on and have an address to be read from (the Liq tab's own
 * condition). The picker then says before the choice that they are BTC's alone, above the list, and BTC's row carries their name (Karl,
 * 2026-11-30: "make it clear upfront that only Bitcoin is supported for certain features"). `positions`: the same for a member's +PnL
 * positions, where the page has them (never to a visitor without Plus, nor on a phone, which leaves them out; Karl, 2026-12-08).
 */
export async function openCoinDialog(opts: { liq?: boolean; positions?: boolean } = {}): Promise<void> {
  const dialog = el('dialog', { class: 'venues coins' });
  const close = el('button', { textContent: t('Close'), onclick: () => dialog.close() });
  dialog.append(el('h3', { textContent: t('Coin') }), el('p', { class: 'muted', textContent: t('Loading…') }));
  document.body.append(dialog); dialog.showModal();
  const drag = makeDraggable(dialog, { grabs: target => target.closest('h3') !== null, enabled: () => !compactBar(), size: () => ({ width: dialog.offsetWidth, need: dialog.offsetHeight }) });
  const keepInside = (): void => drag.clamp();
  window.addEventListener('resize', keepInside);
  dialog.addEventListener('close', () => { window.removeEventListener('resize', keepInside); dialog.remove(); });

  const list: Catalogue = await loadCatalogue();
  if (!dialog.isConnected) return;
  const here = currentCoin().coin, total = COIN_VENUES.length;
  const search = el('input', { type: 'search', placeholder: t('Search coins'), ariaLabel: t('Search coins'), autocomplete: 'off', spellcheck: false });
  // Ryuu (2026-12-21): other Hyperliquid coins have levels too (the tracked wallets'), unless the Office has them off: BTC's tag then is +PnL only.
  const liqBtcOnly = opts.liq && liqBeyondBtcOff();
  const btcOnly = [...(liqBtcOnly ? [t('Liq levels')] : []), ...(opts.positions ? [t('+PnL positions')] : [])];
  const tradfi = !switchedOff('tradfi'), coins = offered(list.coins, tradfi);
  if (tradfi) { search.placeholder = t('Search markets'); search.ariaLabel = t('Search markets'); }
  // What each single market follows; the row says it is a Hyperliquid perpetual: its price is Hyperliquid's, never the exchange's or the index's.
  const tags = (coin: string): string[] => coin === 'BTC' ? btcOnly : isSingleMarket(coin) ? [followsName(coin) ?? coin] : [];
  const rows = el('div', { class: 'coin-list', role: 'listbox' });
  const row = (c: Coin): HTMLElement => el('button', { type: 'button', class: c.coin === here ? 'coin-row on' : 'coin-row', role: 'option', ariaSelected: String(c.coin === here), onclick: () => { dialog.close(); switchCoin(c.coin); } },
    el('span', { class: 'coin-name' }, c.coin, ...tags(c.coin).map(textContent => el('span', { class: 'coin-tag', textContent }))),
    el('span', { class: 'muted', textContent: isSingleMarket(c.coin) ? t('Hyperliquid perp') : t('{n} of {total} markets', { n: COIN_VENUES.filter(v => c.markets[v]).length, total }) }),
    el('span', { class: 'muted coin-volume', textContent: c.volumeUsd > 0 ? `$${usd(c.volumeUsd)}` : '' }));
  // The markets list: a kind of market and an exchange to narrow the list to (both "all" at first), then the search within them.
  let group: CoinGroup = 'all', venue: CoinVenue | null = null;
  const inView = (): Coin[] => matchCoins(browse(coins, group, venue), search.value);
  const groupName = (g: CoinGroup): string => ({ all: t('All markets'), crypto: t('Crypto'), index: t('Stock indexes'), stock: t('Stocks'), commodity: t('Commodities') })[g];
  const side = el('nav', { class: 'coin-side', ariaLabel: t('Markets and exchanges') });
  const pick = (label: string, count: number, on: boolean, run: () => void): HTMLElement =>
    el('button', { type: 'button', class: on ? 'coin-pick on' : 'coin-pick', ariaPressed: String(on), onclick: run }, el('span', { textContent: label }), el('span', { class: 'muted', textContent: String(count) }));
  const paintSide = (): void => {
    const groups = COIN_GROUPS.filter(g => g === 'all' || coins.some(c => inGroup(c.coin, g)));
    const venues = COIN_VENUES.filter(v => browse(coins, group, v).length > 0);
    if (venue && !venues.includes(venue)) venue = null;
    side.replaceChildren(
      el('h4', { textContent: t('Markets') }), ...groups.map(g => pick(groupName(g), browse(coins, g, null).length, g === group, () => { group = g; show(); })),
      el('h4', { textContent: t('Exchanges') }), pick(t('All exchanges'), browse(coins, group, null).length, venue === null, () => { venue = null; show(); }),
      ...venues.map(v => pick(venueLabel(v), browse(coins, group, v).length, v === venue, () => { venue = v; show(); })));
  };
  const show = (): void => {
    if (tradfi) paintSide();
    const found = inView(), shown = search.value.trim() ? found : found.slice(0, FIRST_ROWS);
    rows.replaceChildren(...(shown.length ? shown.map(row) : [el('p', { class: 'muted', textContent: t('No coin matches.') })]));
  };
  search.oninput = show;
  // Enter takes the best match, so typing a name and pressing Enter is enough.
  search.onkeydown = event => { if (event.key !== 'Enter') return; const first = inView()[0]; if (first) { dialog.close(); switchCoin(first.coin); } };
  show();

  const notes: HTMLElement[] = [];
  if (list.coins.length > 1) {
    const built = list.builtAt > 0 ? new Date(list.builtAt).toISOString().slice(0, 10) : '';
    notes.push(el('p', { class: 'muted', textContent: t('Coins on at least {min} of the {total} markets, largest 24 h volume first. List of {date}.', { min: MIN_MARKETS, total, date: built }) }));
    if (coins.some(c => isSingleMarket(c.coin))) notes.push(el('p', { class: 'muted', textContent: tradfi
      ? t("Stocks, indexes and commodities here are perpetual contracts on Hyperliquid: the price is Hyperliquid's, not the stock exchange's, the index's or the futures market's, and they trade around the clock. The page shows Hyperliquid's data alone for them.")
      : t("SP500 and XYZ100 follow US stock indexes. They trade on Hyperliquid, so the page shows Hyperliquid's data alone for them.") }),
      ...(tradfi ? [el('p', { class: 'muted', textContent: t('On these there are no liquidation levels or GEX levels (BTC only). Hyperliquid keeps only its newest 5,000 candles of each timeframe (about 17 days of 5-minute candles), so older candles are there only where our recording or this browser kept them.') })] : []));
  } else notes.push(el('p', { class: 'muted', textContent: t('The coin list could not be read, so only BTC is offered.') }));
  if (here !== 'BTC') notes.push(el('p', { class: 'muted', textContent: t("Size settings (trade bubbles, absorption, sounds, size rows) follow the coin's volume: on {coin} they are {factor} of BTC's.", { coin: here, factor: scaleText(sizeScale()) }) }));
  const btcNote = liqBtcOnly && opts.positions ? t('Liquidation levels and +PnL positions are for BTC only for now.') : liqBtcOnly ? t('Liquidation levels are for BTC only for now.')
    : [opts.liq ? t('Liquidation levels: BTC in full, other Hyperliquid coins from the tracked wallets only (a sample).') : '', opts.positions ? t('+PnL positions are for BTC only for now.') : ''].filter(Boolean).join(' ');
  if (tradfi) dialog.classList.add('markets');
  dialog.replaceChildren(el('h3', { textContent: tradfi ? t('Markets') : t('Coin') }), ...(btcNote ? [el('p', { class: 'coin-liq-note', textContent: btcNote })] : []), search,
    tradfi ? el('div', { class: 'coin-browse' }, side, rows) : rows, ...notes, el('div', { class: 'row' }, close));
  if (!compactBar()) search.focus();
}

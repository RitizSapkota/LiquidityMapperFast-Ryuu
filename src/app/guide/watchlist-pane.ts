import { el } from '../dom.ts';
import { clock, usd } from '../format.ts';
import { t } from '../i18n.ts';
import { venueLabel } from '../venues.ts';
import { followsName, perpSentence } from '../tradfi.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';
import { COIN_GROUPS, inGroup, offered, type CoinGroup } from '../coin-dialog.ts';
import { switchedOff } from './announce.ts';
import { XYZ_DEX, type Coin } from '../../shared/coins.ts';
import {
  LIST_KEY, MAX, buildRows, changeText, keepLast, loadList, nextSort, parseBinance, parseBybit, parseHyperliquid, pickRows, priceText, quoteOld, readAt, setStar, stillMissing,
  type WlDir, type WlFilter, type WlQuote, type WlRow, type WlSort, type WlView,
} from './watchlist-data.ts';

/**
 * Ryuu Capital (owner, 2026-12-21: "a watchlist that can stay open all the time, with all markets"): the watchlist as a pane that can sit in
 * any box (the slide-over on the right edge today; a column of the layout later). Three views (My list, the starred markets; Top markets, the
 * 30 with the most 24 h volume; All), the kinds of market of the coin picker, a search, and five columns: market, price, 24 h change, open
 * interest and 24 h volume in dollars, each sortable both ways. A row opens its market; its star adds it to My list or takes it off.
 *
 * Numbers come from public answers every 30 s (60 s on a phone) while the pane is in view and the tab is visible: Hyperliquid's `metaAndAssetCtxs` for its own
 * perpetuals and trade[XYZ]'s (the stocks, indexes and commodities), then Bybit's tickers for a coin Hyperliquid does not list (they carry open
 * interest), then Binance's (they do not: its open interest stays "–"). Each row's numbers are of the one exchange it is read from.
 */

const HL = 'https://api.hyperliquid.xyz/info', BYBIT = 'https://api.bybit.com/v5/market/tickers?category=linear', BINANCE = 'https://fapi.binance.com/fapi/v1/ticker/24hr';
const STATE_KEY = 'ryuu-watchlist-view';
/**
 * How often the list is read while it is on screen and the tab is in front (review 2026-12-21: every 10 s, with Bybit's whole list each time,
 * came to about 118 MB an hour pinned; Hyperliquid sends its lists uncompressed, about 72.6 KB and 71.0 KB). Every 30 s, every 60 s on a phone,
 * and Bybit's list (183 KB compressed, for the few coins Hyperliquid does not list) at most every 120 s: about 22.7 MB an hour pinned, 14.1 on a phone.
 */
const everyMs = (): number => (document.documentElement.dataset.layout ?? '').startsWith('phone') ? 60_000 : 30_000;
export const BYBIT_EVERY_MS = 120_000;
let bybitKept: { at: number; body: unknown } | null = null;
async function bybitList(): Promise<unknown> {
  if (bybitKept && Date.now() - bybitKept.at < BYBIT_EVERY_MS) return bybitKept.body;
  const body = await getJson(BYBIT);
  if (body) bybitKept = { at: Date.now(), body };
  return body ?? bybitKept?.body ?? null;
}

async function getJson(url: string, body?: object): Promise<unknown> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** Every quote the offered coins have: Hyperliquid (its own and trade[XYZ]'s) first, then Bybit and Binance for what it does not list. */
async function readQuotes(coins: readonly Coin[]): Promise<{ sources: Map<string, WlQuote>[]; ok: boolean }> {
  const [own, xyz] = await Promise.all([getJson(HL, { type: 'metaAndAssetCtxs' }), getJson(HL, { type: 'metaAndAssetCtxs', dex: XYZ_DEX })]);
  const now = Date.now(), sources = [readAt(parseHyperliquid(own, coins), now), readAt(parseHyperliquid(xyz, coins), now)];
  const forBybit = stillMissing(coins, sources, 'bybit');
  if (forBybit.length) { const body = await bybitList(); sources.push(readAt(parseBybit(body, forBybit), bybitKept?.at ?? Date.now())); }
  const forBinance = stillMissing(coins, sources, 'binance');
  if (forBinance.length) sources.push(readAt(parseBinance(await getJson(BINANCE), forBinance), Date.now()));
  return { sources, ok: sources.some(m => m.size > 0) };
}

const VIEWS: readonly WlView[] = ['mine', 'top', 'all'];
const SORTS: readonly WlSort[] = ['coin', 'price', 'change', 'oi', 'volume'];
function readState(): Omit<WlFilter, 'query'> | null {
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as Partial<WlFilter> | null;
    if (!v || !VIEWS.includes(v.view as WlView)) return null;
    return { view: v.view as WlView, group: COIN_GROUPS.includes(v.group as CoinGroup) ? v.group as CoinGroup : 'all',
      sort: SORTS.includes(v.sort as WlSort) ? v.sort as WlSort : null, dir: v.dir === 'asc' ? 'asc' : 'desc' };
  } catch { return null; }
}

const money = (v: number | null): string => v === null ? '–' : `$${usd(v)}`;

export interface WatchlistPane { refresh(): void; destroy(): void }

/** Builds the watchlist into `host` and keeps it fresh while it is in view. `destroy` stops it and empties the host. */
export function mountWatchlistPane(host: HTMLElement): WatchlistPane {
  host.classList.add('wlp');
  const saved = readState();
  const f: WlFilter = { view: saved?.view ?? (loadList().length ? 'mine' : 'top'), group: saved?.group ?? 'all', query: '', sort: saved?.sort ?? null, dir: saved?.dir ?? 'desc' };
  const save = (): void => { try { localStorage.setItem(STATE_KEY, JSON.stringify({ view: f.view, group: f.group, sort: f.sort, dir: f.dir })); } catch { /* private mode */ } };

  const viewName = (v: WlView): string => ({ mine: t('My list'), top: t('Top markets'), all: t('All') })[v];
  const groupName = (g: CoinGroup): string => ({ all: t('All'), crypto: t('Crypto'), index: t('Stock indexes'), stock: t('Stocks'), commodity: t('Commodities') })[g];
  const colName = (k: WlSort): string => ({ coin: t('Market'), price: t('Price'), change: t('24h %'), oi: t('OI'), volume: t('Vol 24h') })[k];
  const colTip = (k: WlSort): string => ({
    coin: t('Sort by name'), price: t('Sort by price'), change: t('Sort by 24 h change'),
    oi: t('Open interest in dollars, on the exchange the row is read from. Click to sort.'),
    volume: t('24 h volume in dollars, on the exchange the row is read from. Click to sort.'),
  })[k];

  const views = el('div', { class: 'wlp-views', role: 'group', ariaLabel: t('Watchlist views') });
  const chips = el('div', { class: 'wlp-chips', role: 'group', ariaLabel: t('Kinds of market') });
  const search = el('input', { type: 'search', class: 'wlp-search', placeholder: t('Search markets'), ariaLabel: t('Search markets'), autocomplete: 'off', spellcheck: false });
  const head = el('div', { class: 'wlp-row wlp-head', role: 'row' });
  const body = el('div', { class: 'wlp-body', role: 'rowgroup' });
  const note = el('p', { class: 'wlp-note', role: 'status' });
  // Prices that stopped coming (review 2026-12-21: they stood there like new ones): the time they are of, and their rows dimmed.
  const asOf = el('p', { class: 'wlp-asof', role: 'status', hidden: true });
  const foot = el('p', { class: 'wlp-foot', textContent: t('Hyperliquid, Binance and Bybit public data, read every 30 s while shown (60 s on a phone). Not financial advice.') });
  host.replaceChildren(views, chips, search, asOf, el('div', { class: 'wlp-table', role: 'table', ariaLabel: t('Watchlist') }, head, body), note, foot);

  let coins: Coin[] = [], all: WlRow[] = [], loaded = false, failed = false, busy = false, lastRead = 0, timer = 0, dead = false;
  let noteTimer = 0;
  const say = (text: string): void => { note.textContent = text; window.clearTimeout(noteTimer); noteTimer = window.setTimeout(() => { if (note.textContent === text) note.textContent = ''; }, 5000); };

  const paintViews = (): void => views.replaceChildren(...VIEWS.map(v => el('button', {
    type: 'button', class: v === f.view ? 'wlp-view on' : 'wlp-view', ariaPressed: String(v === f.view), textContent: viewName(v),
    onclick: () => { f.view = v; save(); paint(); },
  })));
  const paintChips = (): void => {
    const shown = offered(coins, tradfi());
    const groups = COIN_GROUPS.filter(g => g === 'all' || shown.some(c => inGroup(c.coin, g)));
    if (!groups.includes(f.group)) f.group = 'all';
    chips.hidden = groups.length < 3;
    chips.replaceChildren(...groups.map(g => el('button', {
      type: 'button', class: g === f.group ? 'wlp-chip on' : 'wlp-chip', ariaPressed: String(g === f.group), textContent: groupName(g),
      onclick: () => { f.group = g; save(); paint(); },
    })));
  };
  const paintHead = (): void => head.replaceChildren(el('span', { class: 'wlp-star-h', ariaHidden: 'true' }), ...SORTS.map(k => {
    const on = f.sort === k, arrow = on ? (f.dir === 'desc' ? ' ▼' : ' ▲') : '';
    const b = el('button', { type: 'button', class: `wlp-col wlp-h-${k}${on ? ' on' : ''}`, textContent: colName(k) + arrow, tip: colTip(k), ariaLabel: colTip(k),
      onclick: () => { Object.assign(f, nextSort(f, k)); save(); paint(); } });
    b.setAttribute('role', 'columnheader');
    b.setAttribute('aria-sort', on ? (f.dir === 'desc' ? 'descending' : 'ascending') : 'none');
    return b;
  }));

  // Rows are kept by market and their text changed only where it changed, so a refresh every ten seconds does not redraw the list.
  const made = new Map<string, { node: HTMLElement; star: HTMLButtonElement; px: HTMLElement; ch: HTMLElement; oi: HTMLElement; vol: HTMLElement }>();
  const set = (node: HTMLElement, text: string): void => { if (node.textContent !== text) node.textContent = text; };
  const toggleStar = (coin: string): void => {
    const on = !loadList().includes(coin);
    if (!setStar(coin, on)) say(t('My list holds {n} markets. Remove one first.', { n: MAX }));
  };
  const rowOf = (r: WlRow, mine: ReadonlySet<string>, here: string): HTMLElement => {
    let m = made.get(r.coin);
    if (!m) {
      const follows = r.kind ? followsName(r.coin) : null;
      const star = el('button', { type: 'button', class: 'wlp-star' });
      star.onclick = e => { e.stopPropagation(); toggleStar(r.coin); };
      const name = el('span', { class: 'wlp-coin' }, el('b', { textContent: r.coin }), ...(follows ? [el('span', { class: 'coin-tag wlp-tag', textContent: follows })] : []));
      const px = el('span', { class: 'wlp-num wlp-price' }), ch = el('span', { class: 'wlp-num wlp-change' }), oi = el('span', { class: 'wlp-num wlp-oi' }), vol = el('span', { class: 'wlp-num wlp-volume' });
      const node = el('div', { class: 'wlp-row', role: 'row', tabIndex: 0 }, star, name, px, ch, oi, vol);
      node.onclick = () => switchCoin(r.coin);
      node.onkeydown = e => { if (e.key === 'Enter' && e.target === node) switchCoin(r.coin); };
      m = { node, star, px, ch, oi, vol };
      made.set(r.coin, m);
    }
    const on = mine.has(r.coin), q = r.quote;
    set(m.star, on ? '★' : '☆'); m.star.classList.toggle('on', on);
    const starTip = on ? t('Remove {coin} from My list', { coin: r.coin }) : t('Add {coin} to My list', { coin: r.coin });
    if (m.star.ariaLabel !== starTip) { m.star.ariaLabel = starTip; m.star.dataset.tip = starTip; }
    m.node.classList.toggle('here', r.coin === here);
    const tip = [q ? t('{coin}: read from {venue}. Click to open it.', { coin: r.coin, venue: venueLabel(q.source) }) : t('Open {coin}', { coin: r.coin }), perpSentence(r.coin) ?? ''].filter(Boolean).join(' ');
    if (m.node.dataset.tip !== tip) m.node.dataset.tip = tip;
    set(m.px, q ? priceText(q.price) : '–');
    set(m.ch, changeText(q?.change ?? null));
    m.ch.classList.toggle('up', (q?.change ?? 0) > 0); m.ch.classList.toggle('down', (q?.change ?? 0) < 0);
    set(m.oi, money(q?.oiUsd ?? null));
    set(m.vol, money(q?.volumeUsd ?? null));
    return m.node;
  };

  const when = (at: number): string => clock(at, Date.now() - at > 12 * 3_600_000);
  let onShow: WlRow[] = [];
  /** Dim the rows whose price is old and say of when: with each paint, and each second between them. */
  const paintOld = (): void => {
    const now = Date.now(), old = onShow.filter(r => quoteOld(r.quote, now, everyMs(), BYBIT_EVERY_MS));
    for (const r of onShow) {
      const node = made.get(r.coin)?.node, is = old.includes(r);
      if (!node || node.classList.contains('old') === is) continue;
      node.classList.toggle('old', is);
    }
    const oldest = Math.min(...old.map(r => r.quote!.at!));
    asOf.hidden = !old.length;
    if (old.length) set(asOf, old.length === onShow.filter(r => r.quote).length ? t('Prices as of {time}', { time: when(oldest) }) : t('Dimmed prices as of {time}', { time: when(oldest) }));
  };

  const tradfi = (): boolean => !switchedOff('tradfi');
  const paint = (): void => {
    if (dead) return;
    paintViews(); paintChips(); paintHead();
    if (!loaded) { body.replaceChildren(el('p', { class: 'wlp-empty', textContent: t('Loading…') })); return; }
    const offeredNames = new Set(offered(coins, tradfi()).map(c => c.coin));
    const list = loadList().filter(n => offeredNames.has(n) || !coins.some(c => c.coin === n));
    // A starred name the catalogue does not have (an old list, a coin that left it) still gets its row, without numbers.
    const rows = [...all.filter(r => offeredNames.has(r.coin)), ...(f.view === 'mine' ? buildRows(list.filter(n => !coins.some(c => c.coin === n)), []) : [])];
    const shown = pickRows(rows, list, f, coins);
    const mine = new Set(list), here = currentCoin().coin;
    onShow = shown;
    if (!shown.length) {
      paintOld();
      const text = f.view === 'mine' && !loadList().length ? t('No markets in My list yet. Star one (☆) in Top markets or All, or with the star beside the coin name.') : t('No market matches.');
      body.replaceChildren(el('p', { class: 'wlp-empty', textContent: text }));
      return;
    }
    const nodes = shown.map(r => rowOf(r, mine, here));
    if (nodes.length !== body.children.length || nodes.some((n, i) => body.children[i] !== n)) body.replaceChildren(...nodes);
    paintOld();
  };

  const inView = (): boolean => host.isConnected && host.getClientRects().length > 0 && document.visibilityState === 'visible';
  const refresh = async (): Promise<void> => {
    if (dead || busy) return;
    busy = true;
    try {
      if (!coins.length) coins = (await loadCatalogue()).coins;
      const ask = offered(coins, tradfi());
      const { sources, ok } = await readQuotes(ask);
      if (dead) return;
      lastRead = Date.now();
      if (ok || !all.length) all = keepLast(buildRows(coins.map(c => c.coin), sources), all);
      if (!ok) { if (!failed) say(t('Prices could not be read just now. Trying again shortly.')); }
      failed = !ok; loaded = true;
      paint();
    } finally { busy = false; }
  };
  const tick = (): void => { if (inView()) void refresh(); };
  const onVisible = (): void => { if (document.visibilityState === 'visible' && Date.now() - lastRead >= everyMs()) tick(); };
  const onList = (): void => paint();
  const onStorage = (e: StorageEvent): void => { if (e.key === LIST_KEY) paint(); };
  search.oninput = () => { f.query = search.value; paint(); };
  search.onkeydown = e => { if (e.key === 'Enter') { const first = body.querySelector<HTMLElement>('.wlp-row'); first?.click(); } };
  document.addEventListener('visibilitychange', onVisible);
  addEventListener('ryuu-watchlist', onList);
  addEventListener('storage', onStorage);
  // A timer each second that reads when the time has come: the pace follows the layout (a phone reads less often) without a new timer.
  timer = window.setInterval(() => { if (loaded && inView()) paintOld(); if (Date.now() - lastRead >= everyMs() - 500) tick(); }, 1000);
  paint();
  void refresh();

  return {
    refresh: () => { if (Date.now() - lastRead >= 1000) void refresh(); },
    destroy: () => {
      dead = true; window.clearInterval(timer); window.clearTimeout(noteTimer);
      document.removeEventListener('visibilitychange', onVisible);
      removeEventListener('ryuu-watchlist', onList); removeEventListener('storage', onStorage);
      host.replaceChildren(); host.classList.remove('wlp');
    },
  };
}

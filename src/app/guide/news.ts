import { el } from '../dom.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';

/**
 * Ryuu Capital (2026-12-06): the live news panel. Headlines from /api/news (functions/api/news.js), docked at the side of the terminal:
 * category pills, search, this-coin and high-impact filters, pause, the feed's health, and ticker pills that open the chart on that coin.
 * Each story opens its summary and a link to the publisher; nothing of the article itself is shown.
 */

export interface NewsItem {
  id: string; title: string; summary: string; source: string; sourceId: string; url: string;
  publishedAt: string; ingestedAt: string; symbols: string[];
  category: 'MACRO' | 'BTC' | 'ETH' | 'ALTS' | 'LISTING' | 'REGULATION' | 'SECURITY' | 'DEFI';
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  tone?: 'BULL' | 'BEAR' | 'NEUTRAL';
  vsEst?: 'ABOVE' | 'BELOW' | 'INLINE';
}
interface Feed { ok: boolean; updatedAt: string; health: 'LIVE' | 'DEGRADED' | 'DOWN'; sources: { id: string; name: string; ok: boolean; count: number; error?: string }[]; items: NewsItem[] }

const CATS = ['ALL', 'MACRO', 'BTC', 'ETH', 'ALTS', 'LISTING', 'REGULATION', 'SECURITY', 'DEFI'] as const;
const KEY = 'hlm-ryuu-news';
const POLL_MS = 30_000;

interface Prefs { open: boolean; side: 'right' | 'left'; width: number; cat: string; high: boolean; coin: boolean }
const prefs: Prefs = { open: false, side: 'right', width: 380, cat: 'ALL', high: false, coin: false, ...read() };
function read(): Partial<Prefs> { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>; } catch { return {}; } }
function save(): void { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* kept for this visit */ } }

/** Items shown under the current filters (exported for the tests). */
export function filterNews(items: readonly NewsItem[], f: { cat: string; high: boolean; coin: string | null; query: string }): NewsItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter(i => (f.cat === 'ALL' || i.category === f.cat) && (!f.high || i.impact === 'HIGH') && (!f.coin || i.symbols.includes(f.coin))
    && (!q || i.title.toLowerCase().includes(q) || i.summary.toLowerCase().includes(q) || i.source.toLowerCase().includes(q) || i.symbols.some(s => s.toLowerCase() === q.replace(/^\$/, ''))));
}

/** "12s", "4m", "3h", "2d". */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}

let panel: HTMLElement | null = null;
let onToggle: (open: boolean) => void = () => {};

/**
 * Ryuu (2026-12-21, owner: "place panels wherever they like"): the page can stand the news in a column beside the map (layout.ts side pane
 * 'news'), dragged by its header to either side, above or under the flow column or the book, instead of the panel over the chart. `open`
 * flips the page's switch; `host` is where the feed goes, filled once. Not on a phone, nor with the Office switch `dockpanels` off: the panel
 * over the chart then, as before.
 */
export interface NewsDock { open(on: boolean): void; isOpen(): boolean; host: HTMLElement; usable(): boolean }
let dock: NewsDock | null = null, docked = false;
const inColumn = (): boolean => !!dock && dock.usable();
export function dockNews(d: NewsDock): void { dock = d; }
/** The page's switch changed (the pane's ×, a layout applied): the feed is filled the first time it opens, and the button follows. */
export function newsDockChanged(): void {
  // The column not to be used (the Office switch off): the button follows the panel over the chart.
  if (!inColumn()) { onToggle(prefs.open); return; }
  // The panel over the chart open (left so before the column could be used, or opened before the column was set up): the column takes it
  // over, so the two never stand at once (review 2026-12-21).
  if (prefs.open) { prefs.open = false; save(); if (panel) panel.hidden = true; dock!.open(true); }
  const open = dock!.isOpen();
  if (open && !docked) { docked = true; const p = build(); p.classList.add('in-tab', 'in-col'); p.hidden = false; dock!.host.append(p); p.dispatchEvent(new Event('nw-open')); }
  onToggle(open);
}

export function newsOpen(): boolean { return inColumn() ? dock!.isOpen() : prefs.open; }
/** Called by the toolbar's News button so it can light up. */
export function watchNews(listener: (open: boolean) => void): void { onToggle = listener; listener(prefs.open); }
export function toggleNews(force?: boolean): void {
  if (inColumn()) {
    const want = force ?? !dock!.isOpen();
    if (panel) panel.hidden = true;
    dock!.open(want); newsDockChanged();
    return;
  }
  const open = force ?? !prefs.open;
  prefs.open = open; save();
  const existed = panel !== null;
  if (open) (panel ??= build()).hidden = false; else if (panel) panel.hidden = true;
  if (open && existed) panel!.dispatchEvent(new Event('nw-open'));
  if (panel) place(panel);
  onToggle(open);
}
/** 2026-12-09: the news as a tab of its own (workspace-tabs.ts): a second feed, filling the tab, with no dock or close of its own. */
export function mountNewsIn(host: HTMLElement): void {
  const p = build();
  p.classList.add('in-tab');
  p.hidden = false;
  host.append(p);
  p.dispatchEvent(new Event('nw-open'));
}
/** Opens the panel again on load when it was open last time. */
export function restoreNews(): void {
  // The panel over the chart left open last time opens in its column now, once (the column's switch is kept by the page from then on).
  if (inColumn()) { if (prefs.open) { prefs.open = false; save(); dock!.open(true); } newsDockChanged(); return; }
  if (prefs.open) toggleNews(true);
}

function place(p: HTMLElement): void {
  const bar = [...document.querySelectorAll<HTMLElement>('#app > .cc-bar, #app > .toolbar')].filter(b => b.offsetHeight > 0).pop();
  p.style.top = `${bar ? Math.round(bar.getBoundingClientRect().bottom) : 0}px`;
  p.style.width = `${Math.min(Math.max(prefs.width, 300), Math.max(300, innerWidth - 120))}px`;
  p.classList.toggle('left', prefs.side === 'left');
}

function build(): HTMLElement {
  let feed: Feed | null = null, failed = false, paused = false, query = '', openId = '';
  let fresh = new Set<string>();
  let coins: Set<string> | null = null;
  void loadCatalogue().then(c => { coins = new Set(c.coins.map(x => x.coin)); render(); }).catch(() => {});

  const health = el('span', { class: 'nw-health', role: 'status' });
  const pause = el('button', { type: 'button', class: 'nw-btn', textContent: 'Pause', tip: 'Pause the live feed (the list stops changing) or resume it.' });
  const dock = el('button', { type: 'button', class: 'nw-btn nw-dock', textContent: '⇄', ariaLabel: 'Dock on the other side', tip: 'Dock the news on the other side of the chart.' });
  const close = el('button', { type: 'button', class: 'nw-btn nw-close', textContent: '✕', ariaLabel: 'Close the news', tip: 'Close the news' });
  const search = el('input', { type: 'search', class: 'nw-search', placeholder: 'Search headlines, source or $TICKER', ariaLabel: 'Search the news', autocomplete: 'off', spellcheck: false });
  const cats = el('div', { class: 'nw-cats', role: 'toolbar', ariaLabel: 'Category' });
  const high = el('button', { type: 'button', class: 'nw-toggle', textContent: 'High impact', tip: 'Only the stories most likely to move the market (ETF, SEC, Fed, hacks, listings…).' });
  const coin = el('button', { type: 'button', class: 'nw-toggle', textContent: `$${currentCoin().coin} only`, tip: 'Only stories that name the coin on the chart.' });
  const list = el('div', { class: 'nw-list', role: 'feed', ariaBusy: 'true' });
  const foot = el('div', { class: 'nw-foot' });
  const grip = el('div', { class: 'nw-grip', ariaHidden: 'true' });
  const p = el('aside', { class: 'nw-panel', ariaLabel: 'News' },
    grip,
    el('div', { class: 'nw-head' }, el('b', { textContent: 'NEWS' }), health, el('span', { class: 'nw-sp' }), pause, dock, close),
    el('div', { class: 'nw-controls' }, search, el('div', { class: 'nw-row' }, high, coin)),
    cats, list, foot);

  for (const c of CATS) {
    const b = el('button', { type: 'button', class: 'nw-cat', textContent: c === 'ALL' ? 'All' : c === 'REGULATION' ? 'Regulation' : c === 'SECURITY' ? 'Security' : c === 'LISTING' ? 'Listings' : c === 'MACRO' ? 'Macro' : c === 'ALTS' ? 'Alts' : c === 'DEFI' ? 'DeFi' : c });
    b.dataset.cat = c;
    b.onclick = () => { prefs.cat = c; save(); render(); };
    cats.append(b);
  }
  const lit = (b: HTMLElement, on: boolean): void => b.setAttribute('aria-pressed', String(on));
  high.onclick = () => { prefs.high = !prefs.high; save(); render(); };
  coin.onclick = () => { prefs.coin = !prefs.coin; save(); render(); };
  search.oninput = () => { query = search.value; render(); };
  pause.onclick = () => { paused = !paused; pause.textContent = paused ? 'Resume' : 'Pause'; if (!paused) void poll(); stamp(); };
  dock.onclick = () => { prefs.side = prefs.side === 'right' ? 'left' : 'right'; save(); place(p); };
  close.onclick = () => toggleNews(false);

  // Width: drag the inner edge.
  grip.onpointerdown = e => {
    grip.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => { prefs.width = Math.round(prefs.side === 'right' ? innerWidth - m.clientX : m.clientX); place(p); };
    const up = (): void => { grip.removeEventListener('pointermove', move); save(); };
    grip.addEventListener('pointermove', move); grip.addEventListener('lostpointercapture', up, { once: true });
  };
  addEventListener('resize', () => { if (!p.hidden) place(p); });

  const time = (iso: string): string => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const pill = (s: string): HTMLElement => {
    const here = s === currentCoin().coin, known = !coins || coins.has(s);
    const b = el('button', { type: 'button', class: `nw-pill${here ? ' here' : ''}`, textContent: `$${s}`, disabled: !known,
      tip: here ? `The chart is on ${s}.` : known ? `Open the chart on ${s}.` : `${s} is not on Ryuu's markets yet.` });
    b.onclick = e => { e.stopPropagation(); if (!here) switchCoin(s); };
    return b;
  };
  const row = (i: NewsItem): HTMLElement => {
    const r = el('article', { class: `nw-item imp-${i.impact.toLowerCase()}${fresh.has(i.id) ? ' fresh' : ''}${openId === i.id ? ' open' : ''}`, tabIndex: 0 },
      el('div', { class: 'nw-meta' },
        el('time', { dateTime: i.publishedAt, textContent: time(i.publishedAt), tip: new Date(i.publishedAt).toLocaleString() }),
        el('span', { class: 'nw-src', textContent: i.source }),
        el('span', { class: 'nw-cat-tag', textContent: i.category }),
        ...(i.impact === 'HIGH' ? [el('span', { class: 'nw-imp', textContent: 'HIGH' })] : []),
        ...(i.vsEst ? [el('span', { class: `nw-est est-${i.vsEst.toLowerCase()}`, textContent: i.vsEst === 'ABOVE' ? 'ABOVE EST' : i.vsEst === 'BELOW' ? 'BELOW EST' : 'IN LINE', tip: 'The released number against the estimate in the headline.' })] : []),
        ...(i.tone && i.tone !== 'NEUTRAL' ? [el('span', { class: `nw-tone tone-${i.tone.toLowerCase()}`, textContent: i.tone === 'BULL' ? '▲' : '▼', tip: i.tone === 'BULL' ? 'Headline reads bullish (word count, not a forecast).' : 'Headline reads bearish (word count, not a forecast).' })] : [])),
      el('div', { class: 'nw-title', textContent: i.title }),
      ...(i.symbols.length ? [el('div', { class: 'nw-pills' }, ...i.symbols.map(pill))] : []));
    if (openId === i.id) {
      r.append(el('div', { class: 'nw-story' },
        ...(i.summary ? [el('p', { textContent: i.summary })] : []),
        el('a', { href: i.url, target: '_blank', rel: 'noopener noreferrer nofollow', textContent: `Read at ${i.source} ↗` }),
        el('span', { class: 'nw-ago', textContent: `${ago(Date.now() - Date.parse(i.publishedAt))} ago` })));
    }
    const toggle = (): void => { openId = openId === i.id ? '' : i.id; render(); };
    r.onclick = e => { if ((e.target as HTMLElement).closest('a')) return; toggle(); };
    r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
    return r;
  };

  function render(): void {
    for (const b of cats.children) lit(b as HTMLElement, (b as HTMLElement).dataset.cat === prefs.cat);
    lit(high, prefs.high); lit(coin, prefs.coin);
    coin.textContent = `$${currentCoin().coin} only`;
    if (!feed) { list.replaceChildren(el('p', { class: 'nw-empty', textContent: failed ? 'The news feed could not be reached. Trying again…' : 'Loading the news…' })); return; }
    const shown = filterNews(feed.items, { cat: prefs.cat, high: prefs.high, coin: prefs.coin ? currentCoin().coin : null, query });
    list.replaceChildren(...(shown.length ? shown.map(row) : [el('p', { class: 'nw-empty', textContent: 'No story matches these filters.' })]));
    list.ariaBusy = 'false';
    const ok = feed.sources.filter(s => s.ok).map(s => s.name), down = feed.sources.filter(s => !s.ok).map(s => s.name);
    foot.textContent = `Sources: ${ok.join(', ')}${down.length ? ` · not answering: ${down.join(', ')}` : ''}. Headlines link to their publishers. Not financial advice.`;
  }

  function stamp(): void {
    if (!feed) { health.className = `nw-health ${failed ? 'down' : ''}`; health.textContent = failed ? 'OFFLINE' : '…'; return; }
    const age = Date.now() - Date.parse(feed.updatedAt), stale = failed || age > 5 * 60_000;
    const state = feed.health === 'DOWN' ? 'down' : stale || feed.health === 'DEGRADED' ? 'degraded' : 'live';
    health.className = `nw-health ${state}`;
    health.textContent = paused ? `PAUSED · Updated ${ago(age)} ago` : state === 'live' ? `LIVE · Updated ${ago(age)} ago` : state === 'down' ? 'FEED DOWN' : `DEGRADED · Updated ${ago(age)} ago`;
    const down = feed.sources.filter(s => !s.ok);
    health.dataset.tip = down.length ? `Not answering: ${down.map(s => s.name).join(', ')}` : `All ${feed.sources.length} sources answering.`;
  }

  async function poll(): Promise<void> {
    if (paused || p.hidden || document.hidden) return;
    try {
      const res = await fetch('/api/news', { cache: 'no-store' });
      const next = await res.json() as Feed;
      if (!Array.isArray(next.items)) throw new Error('bad feed');
      const before = feed ? new Set(feed.items.map(i => i.id)) : null;
      fresh = new Set(before ? next.items.filter(i => !before.has(i.id)).map(i => i.id) : []);
      feed = next; failed = false;
    } catch { failed = true; }
    render(); stamp();
  }
  void poll();
  setInterval(() => void poll(), POLL_MS);
  setInterval(stamp, 1000);
  p.addEventListener('nw-open', () => { place(p); void poll(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });

  document.body.append(p);
  render(); stamp();
  return p;
}

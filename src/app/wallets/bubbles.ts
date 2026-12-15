import type { Store } from '../store.ts';
import type { RiskChart } from '../guide/risk-calc.ts';
import { el } from '../dom.ts';
import { t, tn } from '../i18n.ts';
import { price as priceText, usd as usdText } from '../format.ts';
import { paletteOf } from '../theme.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { switchedOff } from '../guide/announce.ts';
import { freeDelayMinutes } from '../delayed.ts';
import { useCohorts, cohortView, cohortVersion, setCohortCoin, cohortPreview, walletPositions } from '../guide/cohort-feed.ts';
import { TIER_COLORS, COMBINED_COLOR, FAVOURITE_COLOR, liqClusters, type LiqCluster, byRoom, packLane, pickBubbles, profitTiers, radiusOf, shortAddress, totalsOf, type Bubble, type BubbleFilter, type Placed, type SideShown } from './model.ts';
import { marksMember, onMarks, refreshMarks, walletMarks } from './marks.ts';

/**
 * Ryuu (2026-12-15, owner): wallet bubbles on the chart (see model.ts). A lane on the right of the plot holds a bubble per tracked wallet's
 * open position in the coin, at its entry price; a small panel picks the profit tiers (any mix of them, combined into one colour and one
 * total or kept apart), favourites only, and longs, shorts or both. Pointing at a bubble shows the position; a click opens the wallet on
 * Ryuu's own wallet page (/wallet). For members: a visitor on the free chart sees the panel's members note instead. Back Office switch
 * `flag_wbubbles`. Free Hyperliquid public data (the 30 largest wallets of each tier, read every minute on the server).
 */

const KEY = 'ryuu-wbubbles-v1';
interface Saved { on: boolean; tiers: number[]; favouritesOnly: boolean; side: SideShown; combine: boolean; folded: boolean; panelOff: boolean; liqs: boolean }
const DEFAULTS: Saved = { on: false, tiers: [0, 1, 2, 3, 4, 5, 6, 7], favouritesOnly: false, side: 'both', combine: false, folded: false, panelOff: false, liqs: true };

/** The words of the Clean Chart's Cohorts menu entry. */
export const bubblesMenuWords = (): { title: string; sub: string } => ({
  title: t('Wallet bubbles'),
  sub: t('Tracked wallets\' positions at their entry price, by profit tier; click one to open the wallet.'),
});

export interface WalletBubbles { on(): boolean; set(on: boolean): void }

/** The cluster's words, on the chart and in the panel. */
const clusterWords = (c: LiqCluster): string => {
  const v = { usd: `$${usdText(c.usd)}`, lo: priceText(c.lo), hi: priceText(c.hi) };
  return c.side === 'long' ? t('Losing traders\' long liquidations: {usd} at {lo} – {hi}', v) : t('Losing traders\' short liquidations: {usd} at {lo} – {hi}', v);
};

const ago = (at: number): string => { const m = Math.round((Date.now() - at) / 60_000); return m < 1 ? t('just now') : t('{n} min ago', { n: m }); };
const money = (v: number): string => `$${usdText(Math.abs(v))}`;
const signed = (v: number): string => `${v >= 0 ? '+' : '−'}${money(v)}`;

export function mountWalletBubbles(store: Store, chart: RiskChart, opts: { barsOn(): boolean }): WalletBubbles {
  const saved: Saved = (() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as Saved; } catch { return { ...DEFAULTS }; } })();
  const write = (): void => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage off */ } };

  const canvas = el('canvas', { class: 'wb-canvas' });
  const title = el('b'), fold = el('button', { type: 'button', class: 'wb-x' }), close = el('button', { type: 'button', class: 'wb-x', textContent: '×', ariaLabel: t('Hide this panel'), tip: t('Hide this panel') });
  // Ryuu (2026-12-15, owner): × hides the panel only; the bubbles stay. The pill brings the panel back; Indicators switches the bubbles off.
  const pill = el('button', { type: 'button', class: 'wb-pill', textContent: `◉ ${t('Wallet bubbles')}`, tip: t('Wallet bubbles') });
  const body = el('div', { class: 'wb-body' });
  const panel = el('section', { class: 'wb-panel' }, el('header', { class: 'wb-head' }, title, el('span', { class: 'wb-fill' }), fold, close), body);
  const hot = el('a', { class: 'wb-hot', target: '_blank', rel: 'noopener' });
  const card = el('div', { class: 'wb-card', role: 'tooltip' });
  const root = el('div', { class: 'wb-layer ryuu-flag-wbubbles' }, canvas, panel, pill, hot, card);
  root.hidden = true; hot.hidden = true; card.hidden = true;
  document.body.append(root);
  close.onclick = () => { saved.panelOff = true; write(); paintPanel(); };
  pill.onclick = () => { saved.panelOff = false; write(); paintPanel(); };
  fold.onclick = () => { saved.folded = !saved.folded; write(); paintPanel(); };

  let stopFeed: (() => void) | null = null, stopMarks: (() => void) | null = null, raf = 0, lastKey = '', panelKey = '', marksVer = 0;
  let placed: { b: Bubble; at: Placed }[] = [], hovered: Bubble | null = null, left = 0;
  /** A bubble clicked (or right-clicked): its card stays open, with a link to the wallet page, until closed or a press elsewhere. */
  let pinned: Bubble | null = null;
  let clusters: LiqCluster[] = [];
  const liqsOn = (): boolean => saved.liqs && !switchedOff('wliqs');
  const visitor = (): boolean => freeDelayMinutes() > 0 || cohortPreview() || marksMember() === false;
  const live = (): boolean => saved.on && !switchedOff('wbubbles');
  const filter = (): BubbleFilter => ({ tiers: new Set(saved.tiers), favouritesOnly: saved.favouritesOnly, side: saved.side, combine: saved.combine });

  /** The bubbles' lane: from the right edge (left of the liquidity bars when they are on) some 30 % of the plot leftwards. */
  const lane = (W: number): { left: number; right: number } => {
    const right = W - (opts.barsOn() ? Math.min(220, W * 0.22) + 10 : 8);
    return { right, left: Math.max(8, right - Math.min(320, W * 0.3)) };
  };
  function place(): void {
    const b = chart.plotBox();
    root.style.left = `${b.left}px`; root.style.top = `${b.top}px`; root.style.width = `${b.width}px`; root.style.height = `${b.height}px`;
    // The panel stands left of the lane where there is room for both, else at the plot's left (a phone's: a sheet at the foot, in CSS).
    const roomy = b.width >= 900, l = lane(b.width);
    panel.style.right = b.width <= 600 ? '' : roomy ? `${b.width - l.left + 10}px` : 'auto';
    panel.style.left = b.width <= 600 ? '' : roomy ? 'auto' : '8px';
  }

  /** The bubbles shown now, before placing. */
  function shown(): Bubble[] {
    const v = cohortView();
    if (!v || visitor()) return [];
    return pickBubbles(walletPositions(), v.groups, filter(), walletMarks());
  }

  function paintCanvas(list: Bubble[]): void {
    const b = chart.plotBox(), dpr = pixelRatio(), W = Math.round(b.width), H = Math.round(b.height);
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = `${W}px`; canvas.style.height = `${H}px`; }
    const c = canvas.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    placed = []; left = 0; clusters = [];
    if (!list.length) return;
    const p = paletteOf(store.state.theme), { right, left: laneLeft } = lane(W);
    if (liqsOn()) paintLiqs(c, list, W, H, laneLeft, right, b.top);
    const inView = list.map(bb => ({ bb, y: chart.yOfPrice(bb.entry) - b.top })).filter(x => x.y >= -20 && x.y <= H + 20).sort((x, y) => byRoom(x.bb, y.bb));
    const largest = Math.max(...inView.map(x => x.bb.usd), 1), maxR = Math.max(8, Math.min(20, W / 60));
    const spots = packLane(inView.map(x => ({ y: x.y, r: radiusOf(x.bb.usd, largest, 3, maxR) })), laneLeft, right);
    inView.forEach((x, i) => { const at = spots[i]; if (at) placed.push({ b: x.bb, at }); else left++; });
    // Largest first underneath, so small bubbles stay visible on top.
    c.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace'; c.textBaseline = 'middle'; c.textAlign = 'right';
    for (const { b: bb, at } of [...placed].sort((x, y) => y.b.usd - x.b.usd)) {
      const hl = hovered && hovered.address === bb.address && hovered.entry === bb.entry;
      c.beginPath(); c.arc(at.x, at.y, at.r, 0, Math.PI * 2);
      c.globalAlpha = bb.side === 'long' ? (hl ? 0.85 : 0.55) : (hl ? 0.35 : 0.12); c.fillStyle = bb.color; c.fill();
      c.globalAlpha = 1; c.lineWidth = bb.side === 'long' ? 1.25 : 2; c.strokeStyle = bb.color; c.stroke();
      if (bb.favourite) { c.beginPath(); c.arc(at.x, at.y, at.r + 2.5, 0, Math.PI * 2); c.lineWidth = 1.5; c.stroke(); }
      if (hl) { c.beginPath(); c.arc(at.x, at.y, at.r + 4, 0, Math.PI * 2); c.lineWidth = 1; c.strokeStyle = p.text; c.stroke(); }
    }
    // Favourites carry their tag (or the short address) to their left.
    for (const { b: bb, at } of placed) {
      if (!bb.favourite) continue;
      const text = bb.tag || shortAddress(bb.address), tw = c.measureText(text).width, x = at.x - at.r - 6;
      c.globalAlpha = 0.86; c.fillStyle = p.panel; c.fillRect(x - tw - 4, at.y - 7, tw + 8, 14);
      c.globalAlpha = 1; c.fillStyle = bb.color; c.fillText(text, x, at.y);
    }
  }

  /** Ryuu (2026-12-15, owner): liquidation clusters. A thin profile at the lane's right edge (red: positions in loss, grey: in profit) and,
   * on each side of the price, a dashed box over the band where the losing positions' liquidations bunch up most, with its dollars. */
  function paintLiqs(c: CanvasRenderingContext2D, list: Bubble[], W: number, H: number, laneLeft: number, right: number, top: number): void {
    const v = cohortView();
    if (!v?.price) return;
    const pal = paletteOf(store.state.theme);
    const { bins, clusters: found } = liqClusters(list, v.price);
    const yOf = (px: number): number => chart.yOfPrice(px) - top;
    const vis = bins.filter(bn => yOf(bn.hi) < H + 4 && yOf(bn.lo) > -4);
    const most = Math.max(1, ...vis.map(bn => bn.loss + bn.profit)), bar = Math.min(70, (right - laneLeft) * 0.3);
    for (const bn of vis) {
      const y0 = yOf(bn.hi), h = Math.max(1, yOf(bn.lo) - y0 - 0.5), wl = bar * bn.loss / most, wp = bar * bn.profit / most;
      c.globalAlpha = 0.75; c.fillStyle = '#ff5c6c'; c.fillRect(right - wl, y0, wl, h);
      c.globalAlpha = 0.35; c.fillStyle = pal.text; c.fillRect(right - wl - wp, y0, wp, h);
    }
    c.globalAlpha = 1;
    c.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace'; c.textBaseline = 'bottom'; c.textAlign = 'left';
    for (const cl of found) {
      const y0 = yOf(cl.hi), y1 = yOf(cl.lo);
      if (y1 < -4 || y0 > H + 4 || cl.share < 0.15) continue;
      clusters.push(cl);
      c.setLineDash([4, 3]); c.lineWidth = 1.25; c.strokeStyle = '#ff5c6c';
      c.strokeRect(laneLeft, y0, right - laneLeft, Math.max(3, y1 - y0)); c.setLineDash([]);
      c.globalAlpha = 0.08; c.fillStyle = '#ff5c6c'; c.fillRect(laneLeft, y0, right - laneLeft, Math.max(3, y1 - y0)); c.globalAlpha = 1;
      const text = clusterWords(cl), tw = c.measureText(text).width, ty = cl.side === 'long' ? y1 + 14 : y0 - 2, tx = Math.max(2, Math.min(W - tw - 8, laneLeft));
      c.globalAlpha = 0.88; c.fillStyle = pal.panel; c.fillRect(tx - 3, ty - 12, tw + 6, 13);
      c.globalAlpha = 1; c.fillStyle = '#ff8a96'; c.fillText(text, tx, ty);
    }
    c.textBaseline = 'middle'; c.textAlign = 'right';
  }

  function chip(text: string, pressed: boolean, tip: string, onClick: () => void, color?: string): HTMLButtonElement {
    const b = el('button', { type: 'button', class: 'wb-chip', tip }, ...(color ? [el('i', { class: 'wb-dot' })] : []), text);
    if (color) (b.firstChild as HTMLElement).style.background = color;
    b.setAttribute('aria-pressed', String(pressed)); b.onclick = onClick; return b;
  }
  const toggleTier = (k: number): void => { const s = new Set(saved.tiers); if (s.has(k)) s.delete(k); else s.add(k); saved.tiers = [...s].sort(); saved.favouritesOnly = false; changed(); };
  const changed = (): void => { write(); lastKey = ''; paintPanel(); };

  function sideRow(list: Bubble[], label: string, color: string): HTMLElement {
    const tot = totalsOf(list), dot = el('i', { class: 'wb-dot' }); dot.style.background = color;
    const cell = (s: 'long' | 'short'): HTMLElement => {
      const x = tot[s];
      return x.usd ? el('span', { class: s === 'long' ? 'co-up' : 'co-down', textContent: `${money(x.usd)} · ${priceText(x.average ?? 0)}` }) : el('span', { class: 'wb-none', textContent: '–' });
    };
    return el('div', { class: 'wb-row' }, el('span', { class: 'wb-name', tip: tn(tot.wallets, '{n} wallet', '{n} wallets') }, dot, label, el('small', { textContent: String(tot.wallets) })), cell('long'), cell('short'));
  }

  function paintPanel(): void {
    const v = cohortView();
    title.textContent = t('Wallet bubbles · {coin}', { coin: v?.coin ?? chart.coin() });
    panel.hidden = saved.panelOff; pill.hidden = !saved.panelOff;
    fold.textContent = saved.folded ? '+' : '−'; fold.setAttribute('aria-label', saved.folded ? t('Unfold') : t('Fold'));
    body.hidden = saved.folded;
    if (saved.folded) return;
    if (visitor()) {
      body.replaceChildren(el('p', { class: 'wb-note', textContent: t('Wallet bubbles are for members: every tracked wallet\'s position at its entry price, by profit tier, and a page for each wallet.') }),
        el('a', { class: 'wb-join', href: '/join', textContent: t('Become a member') }));
      return;
    }
    if (!v) { body.replaceChildren(el('p', { class: 'wb-note', textContent: t('Reading the tracked wallets…') })); return; }
    const tiers = profitTiers(v.groups), pick = new Set(saved.tiers);
    const tierChips = el('div', { class: 'wb-chips' }, ...tiers.map((g, k) => chip(v.groups[g]!.name, !saved.favouritesOnly && pick.has(k), v.groups[g]!.rule, () => toggleTier(k), saved.combine ? COMBINED_COLOR : TIER_COLORS[k])));
    const sides: [SideShown, string][] = [['both', t('Both')], ['long', t('Longs')], ['short', t('Shorts')]];
    const controls = el('div', { class: 'wb-chips' },
      chip(t('All'), false, t('Show every profit tier'), () => { saved.tiers = tiers.map((_, k) => k); saved.favouritesOnly = false; changed(); }),
      chip(t('None'), false, t('Hide every profit tier (favourites stay)'), () => { saved.tiers = []; changed(); }),
      chip(t('Favourites only'), saved.favouritesOnly, t('Show only your favourite wallets'), () => { saved.favouritesOnly = !saved.favouritesOnly; changed(); }, FAVOURITE_COLOR),
      chip(t('Liq clusters'), saved.liqs, t('Where losing traders\' liquidations bunch up, and a liquidation profile beside the bubbles'), () => { saved.liqs = !saved.liqs; changed(); }, '#ff5c6c'),
      chip(t('Combine'), saved.combine, t('Combine the chosen tiers into one colour and one total'), () => { saved.combine = !saved.combine; changed(); }),
      el('span', { class: 'wb-seg' }, ...sides.map(([k, w]) => chip(w, saved.side === k, w, () => { saved.side = k; changed(); }))));
    const list = shown(), favs = list.filter(b => b.favourite), rest = list.filter(b => !b.favourite);
    const rows: HTMLElement[] = [];
    if (favs.length) rows.push(sideRow(favs, t('Favourites'), FAVOURITE_COLOR));
    if (saved.combine && rest.length) rows.push(sideRow(rest, t('Combined'), COMBINED_COLOR));
    else if (!saved.combine) for (const k of [...pick].sort()) { const l = rest.filter(b => b.tier === k); if (l.length) rows.push(sideRow(l, v.groups[tiers[k]!]?.name ?? '', TIER_COLORS[k]!)); }
    if (rows.length) rows.unshift(el('div', { class: 'wb-row wb-th' }, el('span', { textContent: t('Wallets') }), el('span', { textContent: t('Longs · avg entry') }), el('span', { textContent: t('Shorts · avg entry') })));
    const empty = list.length ? [] : [el('p', { class: 'wb-note', textContent: v.accountsRead ? t('No tracked wallet holds {coin} in the tiers chosen.', { coin: v.coin }) : t('Reading the tracked wallets…') })];
    const foot = el('p', { class: 'wb-foot', textContent: `${t('Filled: long. Ring: short. Size: position value. Click or right-click a bubble for its details.')} ${left ? `${tn(left, '{n} smaller bubble left out for room.', '{n} smaller bubbles left out for room.')} ` : ''}${v.positionsAt ? `${t('Updated {ago}.', { ago: ago(v.positionsAt) })} ` : ''}${t('Largest 30 wallets per tier, Hyperliquid public data. Not financial advice.')}` });
    const clusterRows = liqsOn() ? clusters.map(cl => el('p', { class: 'wb-liq', textContent: `${clusterWords(cl)} · ${tn(cl.wallets, '{n} wallet', '{n} wallets')} · ${Math.round(cl.share * 100)} %` })) : [];
    body.replaceChildren(tierChips, controls, ...rows, ...clusterRows, ...empty, foot);
  }

  function paintCard(bb: Bubble, at: Placed): void {
    const v = cohortView(), tiers = v ? profitTiers(v.groups) : [];
    const tier = bb.tier >= 0 && v ? v.groups[tiers[bb.tier]!]?.name ?? '' : t('No profit tier');
    const line = (k: string, val: string, cls = ''): HTMLElement => el('div', { class: 'wb-kv' }, el('span', { textContent: k }), el('b', { class: cls, textContent: val }));
    card.replaceChildren(
      el('header', {}, el('b', { textContent: bb.tag || shortAddress(bb.address) }), ...(bb.favourite ? [el('small', { textContent: t('Favourite') })] : [])),
      line(t('Profit tier'), tier),
      line(bb.side === 'long' ? t('Long') : t('Short'), money(bb.usd), bb.side === 'long' ? 'co-up' : 'co-down'),
      line(t('Entry'), priceText(bb.entry)),
      ...(bb.upnl == null ? [] : [line(t('Unrealised PnL'), signed(bb.upnl), bb.upnl >= 0 ? 'co-up' : 'co-down')]),
      ...(bb.liq == null ? [] : [line(t('Liquidation'), priceText(bb.liq))]),
      ...(bb.leverage == null ? [] : [line(t('Leverage'), `${bb.leverage}×`)]),
      same(pinned, bb)
        ? el('div', { class: 'wb-acts' }, el('a', { class: 'wb-go', href: `/wallet?a=${bb.address}`, target: '_blank', rel: 'noopener', textContent: `${t('Open wallet page')} ↗` }), el('button', { type: 'button', class: 'wb-x', textContent: '×', ariaLabel: t('Close'), onclick: () => { unpin(); } }))
        : el('small', { class: 'wb-open', textContent: t('Click for details') }));
    card.classList.toggle('pinned', same(pinned, bb));
    card.hidden = false;
    const W = root.clientWidth, cw = card.offsetWidth || 190, ch = card.offsetHeight || 150;
    const x = at.x - at.r - 10 - cw >= 0 ? at.x - at.r - 10 - cw : Math.min(W - cw, at.x + at.r + 10);
    card.style.left = `${Math.max(0, x)}px`; card.style.top = `${Math.max(0, Math.min(root.clientHeight - ch, at.y - ch / 2))}px`;
  }

  function hover(e: PointerEvent): void {
    if (pinned) return;
    if (root.hidden || !placed.length) { if (hovered) { hovered = null; hot.hidden = true; card.hidden = true; lastKey = ''; } return; }
    const b = chart.plotBox(), x = e.clientX - b.left, y = e.clientY - b.top;
    let best: { b: Bubble; at: Placed } | null = null;
    for (const p of placed) { const d = Math.hypot(p.at.x - x, p.at.y - y); if (d <= p.at.r + 2 && (!best || p.at.r < best.at.r)) best = p; }
    const was = hovered;
    hovered = best?.b ?? null;
    if (best) {
      const { at } = best, s = at.r * 2 + 6;
      hot.hidden = false; hot.href = `/wallet?a=${best.b.address}`; hot.style.left = `${at.x - s / 2}px`; hot.style.top = `${at.y - s / 2}px`; hot.style.width = hot.style.height = `${s}px`;
      hot.setAttribute('aria-label', t('Click for details'));
      paintCard(best.b, at);
    } else { hot.hidden = true; card.hidden = true; }
    if (was !== hovered) lastKey = '';
  }
  // The bubbles are made again every frame: one is the same wallet's same position when its address, side and entry match.
  const same = (a: Bubble | null, b: Bubble | null): boolean => !!a && !!b && a.address === b.address && a.side === b.side && a.entry === b.entry;
  const placedOf = (b: Bubble): Placed | null => placed.find(p => same(p.b, b))?.at ?? null;
  function pin(e: MouseEvent): void {
    // Ctrl/Cmd or the middle button still open the wallet page in a new tab, as a link does.
    if (e.type === 'click' && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
    e.preventDefault();
    if (!hovered) return;
    pinned = hovered; const at = placedOf(pinned); if (at) paintCard(pinned, at);
  }
  function unpin(): void { pinned = null; card.hidden = true; card.classList.remove('pinned'); hot.hidden = true; hovered = null; lastKey = ''; }
  hot.addEventListener('click', pin);
  hot.addEventListener('contextmenu', pin);
  addEventListener('pointerdown', e => { if (pinned && !card.contains(e.target as Node) && e.target !== hot) unpin(); }, true);
  addEventListener('keydown', e => { if (pinned && e.key === 'Escape') unpin(); });
  // The wheel over a bubble still zooms the chart: the hot spot steps aside for it.
  hot.addEventListener('wheel', () => { hot.hidden = true; card.hidden = true; hovered = null; lastKey = ''; }, { passive: true });

  function frame(): void {
    raf = 0;
    if (!live()) { root.hidden = true; return; }
    root.hidden = false;
    setCohortCoin(chart.coin(), chart.mark);
    place();
    const b = chart.plotBox(), ver = cohortVersion(), v = cohortView();
    const key = `${b.left}|${b.top}|${b.width}|${b.height}|${Math.round(chart.yOfPrice(v?.price || 1))}|${Math.round(chart.yOfPrice((v?.price || 1) * 1.01))}|${ver}|${marksVer}|${store.state.theme}|${opts.barsOn()}|${JSON.stringify(saved)}|${hovered?.address ?? ''}${hovered?.entry ?? ''}`;
    if (key !== lastKey) { lastKey = key; paintCanvas(shown()); }
    const pk = `${clusters.map(cl => `${cl.lo}:${cl.usd}`).join()}|${ver}|${marksVer}|${JSON.stringify(saved)}|${left}|${visitor()}|${Math.floor(Date.now() / 30_000)}`;
    if (pk !== panelKey) { panelKey = pk; paintPanel(); }
    raf = requestAnimationFrame(frame);
  }
  const wake = (): void => { if (document.visibilityState === 'visible' && live()) void refreshMarks(); };
  function run(): void {
    if (live()) {
      stopFeed ??= useCohorts(() => { /* painted on the next frame */ });
      stopMarks ??= onMarks(() => { marksVer++; });
      void refreshMarks(true);
      if (!raf) raf = requestAnimationFrame(frame);
      addEventListener('pointermove', hover, { passive: true });
      document.addEventListener('visibilitychange', wake);
    } else {
      if (stopFeed) { stopFeed(); stopFeed = null; }
      if (stopMarks) { stopMarks(); stopMarks = null; }
      removeEventListener('pointermove', hover);
      document.removeEventListener('visibilitychange', wake);
      root.hidden = true; hovered = null; pinned = null; hot.hidden = true; card.hidden = true;
    }
    lastKey = ''; panelKey = '';
  }
  function set(on: boolean): void { saved.on = on; write(); run(); }
  // The owner's switch can arrive after the chart opens: look again now and then.
  setInterval(() => { if (saved.on && live() !== !!stopFeed) run(); }, 3000);
  run();
  return { on: () => saved.on, set };
}

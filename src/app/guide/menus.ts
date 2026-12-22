import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import type { AppKind } from './workspace-tabs.ts';

/**
 * Ryuu Capital (2026-12-06, Directive V4 §2): the terminal's right-hand header in four controls: Chart, News, Apps ▾ and Ryuu ▾.
 * Apps ▾ launches the market-intelligence tools. Ryuu ▾ holds everything else in groups (Workspace, Resources, Settings, Account). The
 * toolbar's own buttons are moved into the menu as they are, so their lights, counts and handlers keep working.
 */

export interface MenuSection { title: string; items: HTMLElement[]; cls?: string }

let openPop: HTMLElement | null = null;
function closeAll(): void { if (openPop) { openPop.hidden = true; openPop.previousElementSibling?.setAttribute('aria-expanded', 'false'); openPop = null; } }
addEventListener('mousedown', e => { if (openPop && !openPop.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.rm-btn')) closeAll(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });
addEventListener('resize', closeAll);

/** A header button with a drop-down of grouped items. */
export function dropMenu(label: string, sections: MenuSection[], cls: string, tip: string): HTMLElement {
  const wrap = el('span', { class: `rm-wrap ${cls}` });
  const btn = el('button', { type: 'button', class: 'rm-btn', textContent: `${label} ▾`, tip, ariaHasPopup: 'menu' } as Partial<HTMLButtonElement> & { tip: string });
  btn.setAttribute('aria-expanded', 'false');
  const pop = el('div', { class: 'rm-pop', role: 'menu', hidden: true });
  const fill = (): void => {
    pop.replaceChildren(...sections.filter(s => s.items.length).map(s => el('div', { class: `rm-sec ${s.cls ?? ''}` }, el('h6', { textContent: s.title }), el('div', { class: 'rm-items' }, ...s.items))));
  };
  fill();
  pop.addEventListener('click', e => {
    const hit = (e.target as HTMLElement).closest('button, a');
    if (hit && !hit.closest('select') && !hit.closest('.rm-keep')) setTimeout(closeAll, 0);
  });
  btn.onclick = () => {
    if (openPop === pop) { closeAll(); return; }
    closeAll();
    fill();
    pop.hidden = false; openPop = pop; btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    pop.style.top = `${Math.round(r.bottom + 4)}px`;
    pop.style.left = `${Math.round(Math.max(6, Math.min(innerWidth - pop.offsetWidth - 6, r.right - pop.offsetWidth)))}px`;
  };
  wrap.append(btn, pop);
  return wrap;
}

// ---- Account links (session.ts fills them once /api/account answers) ----
const account: HTMLElement[] = [];
const accountSection: MenuSection = { title: 'Account', items: account, cls: 'rm-account' };
export function setAccountLinks(links: { text: string; href: string; cls: string }[]): void {
  account.splice(0, account.length, ...links.filter(l => l.cls !== 'rs-badge').map(l => el('a', { class: `rm-item ${l.cls}`, href: l.href, textContent: l.text, role: 'menuitem' })));
}

const soon = (name: string, what: string): HTMLElement => el('button', { type: 'button', class: 'rm-item rm-soon rm-keep', disabled: true }, el('b', { textContent: name }), el('span', { textContent: what }), el('i', { textContent: 'SOON' }));
const app = (name: string, what: string, go: () => void): HTMLElement => el('button', { type: 'button', class: 'rm-item', role: 'menuitem', onclick: go }, el('b', { textContent: name }), el('span', { textContent: what }));

/** A menu item the back office's feature switch hides (announce.ts sets `data-ryuu-off`; styles.css hides `.rm-flag-<id>`). */
const flag = (item: HTMLElement, id: string): HTMLElement => { item.classList.add(`rm-flag-${id}`); return item; };

/** Apps ▾: the intelligence suite. What is built opens; the rest says SOON. */
export function appsMenu(_store: Store): HTMLElement {
  // Directive 15 §2.1: every app opens as a tab inside the terminal (workspace-tabs.ts).
  const open = (kind: AppKind, w?: 'MON' | 'MOV' | 'CAL') => () => { void import('./workspace-tabs.ts').then(m => m.openApp(kind, w)); };
  const desk = (w: 'MON' | 'MOV' | 'CAL') => open('screener', w);
  // /screener (Products ▾ on the site) lands here as ?app=screener: open the screener once the terminal has drawn.
  if (new URLSearchParams(location.search).get('app') === 'screener') setTimeout(desk('MON'), 900);
  return dropMenu('Apps', [
    { title: 'Intelligence', items: [
      app('Screener', 'Every perp: price, change, volume, OI, funding', desk('MON')),
      app('Movers', 'Gainers, losers, most traded, funding extremes', desk('MOV')),
      app('Calendar', 'Funding, expiries, macro dates, US open', desk('CAL')),
      flag(app('Money Flow', 'Live taker flow between stablecoins and coins', open('flows')), 'flows'),
      flag(app('ETF Flows', 'US spot BTC, ETH, SOL ETF flows: latest session and daily history', open('etf')), 'etf'),
      flag(app('Wallet Cohorts', 'How the biggest Hyperliquid traders are positioned', open('cohorts')), 'cohorts'),
      app('Whales', 'Large prints and whale liquidations', open('whales')),
      app('Market Heatmap', 'Markets sized by volume, coloured by change', open('heatmap')),
      app('Asset Compare', 'Overlay coins on one scale', open('compare')),
      app('Returns', 'Monthly and yearly returns matrix', open('returns')),
      app('Chart', 'A chart tab of its own (double-click its tab to rename it)', open('chart')),
      soon('Intelligence', 'Positioning and liquidation pressure'),
    ] },
  ], 'rm-apps', 'Market intelligence tools');
}

/** Ryuu ▾: workspace toggles, resources, settings and the account. */
export function ryuuMenu(workspace: HTMLElement[], resources: HTMLElement[], settings: HTMLElement[]): HTMLElement {
  for (const b of [...workspace, ...resources]) b.classList.add('rm-item');
  return dropMenu('Ryuu', [
    { title: 'Workspace', items: workspace },
    { title: 'Resources', items: resources },
    { title: 'Settings', items: settings, cls: 'rm-settings' },
    accountSection,
  ], 'rm-ryuu', 'Workspace, resources and your account');
}

/**
 * The clean chart as a candle icon at the bar's left (owner, 2026-12-14: "the Chart button as a candle icon on the left"). `label` is its
 * tooltip and spoken name in the page's language.
 */
export function chartIcon(label: string): HTMLElement {
  const b = el('button', { type: 'button', class: 'chart-go chart-icon', ariaLabel: label, tip: label, onclick: () => { void import('./workspace-tabs.ts').then(m => m.openApp('chart')); } } as Partial<HTMLButtonElement> & { tip: string });
  b.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M4.5 1.5v3.5M4.5 11v3.5M11.5 1v3M11.5 10v5"/><rect x="2.5" y="5" width="4" height="6" rx=".5"/><rect x="9.5" y="4" width="4" height="6" rx=".5" fill="currentColor"/></svg>';
  return b;
}

export function chartButton(): HTMLElement {
  return el('button', { type: 'button', class: 'chart-go', textContent: 'Chart', tip: 'Open the clean chart', onclick: () => { void import('./workspace-tabs.ts').then(m => m.openApp('chart')); } } as Partial<HTMLButtonElement> & { tip: string });
}

import { el } from '../dom.ts';
import { themeChange, type Store } from '../store.ts';

/**
 * Ryuu Capital (sprint 4 §2.5): the live terminal preview for visitors who are not members (/terminal/?preview=1, the homepage's "Try Live
 * Preview"). The real terminal on live BTCUSDT data, read-only: BTC only (any other coin goes to /join), Footprint and TPO stay off (they are
 * members' tools), nothing the visitor changes is saved, and a banner at the top offers the full product. Obsidian and Desk can be tried.
 */
export const PREVIEW = typeof location !== 'undefined' && new URLSearchParams(location.search).get('preview') === '1';

const JOIN = '/join?from=preview';

/** In the preview, a coin other than BTC is a members' market: the visitor is sent to join. True when the page is leaving. */
export function previewCoinGate(params: URLSearchParams): boolean {
  if (!PREVIEW) return false;
  const asked = (params.get('coin') ?? 'BTC').trim().toUpperCase();
  if (asked && asked !== 'BTC') { location.replace(`${JOIN}&unlock=${encodeURIComponent(asked)}`); return true; }
  params.set('coin', 'BTC');   // the preview opens on BTC whatever coin this browser last used
  return false;
}

function toast(text: string): void {
  document.querySelector('.rp-toast')?.remove();
  const t = el('div', { class: 'rp-toast', role: 'status' }, text, ' ', el('a', { href: JOIN, textContent: 'Join →' }));
  document.body.append(t);
  setTimeout(() => t.remove(), 5000);
}

/** Starts the preview on the built store: no saving, members' tools off and kept off, the banner. */
export function startPreview(store: Store): void {
  if (!PREVIEW) return;
  store.stopSaving();
  document.documentElement.dataset.preview = '1';
  const lock = (): boolean => {
    const s = store.state, patch: Parameters<Store['set']>[0] = {};
    if (s.show.footprint) patch.show = { ...s.show, footprint: false };
    if (s.tpo.on) patch.tpo = { ...s.tpo, on: false };
    if (!Object.keys(patch).length) return false;
    store.set(patch);
    return true;
  };
  lock();
  store.subscribe((_s, changed) => {
    if ((changed.has('show') || changed.has('tpo')) && lock()) toast('Footprint and TPO are for members.');
  });
  const theme = (id: string, label: string): HTMLElement => {
    const b = el('button', { type: 'button', class: 'rp-theme', textContent: label });
    b.addEventListener('click', () => store.set(themeChange(store.state, id, true)));
    return b;
  };
  const bar = el('div', { class: 'rp-bar', role: 'region', ariaLabel: 'Live preview' },
    el('b', { textContent: 'LIVE PREVIEW (BTCUSDT)' }),
    el('span', { class: 'rp-text', textContent: 'Join Ryuu Capital to unlock 150+ markets, Footprint, TPO, Astraeus AI & Discord' }),
    el('span', { class: 'rp-themes' }, theme('obsidian', 'Obsidian'), theme('desk', 'Desk')),
    el('a', { class: 'rp-join', href: JOIN, textContent: 'Join Ryuu Capital →' }));
  document.body.prepend(bar);
  const css = document.createElement('style');
  css.textContent = `.rp-bar{position:fixed;top:0;left:0;right:0;z-index:9000;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:7px 14px;
    background:color-mix(in srgb,var(--panel,#0b0e15) 92%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--accent,#2bffb0);font:12.5px system-ui,sans-serif;color:var(--text,#e8edf7)}
  .rp-bar b{font:700 11px ui-monospace,monospace;letter-spacing:.14em;color:var(--accent,#2bffb0)}.rp-text{opacity:.85;flex:1 1 280px}
  .rp-theme{font:inherit;font-size:12px;padding:4px 10px;margin-left:4px;border-radius:6px;border:1px solid var(--line,#1c2230);background:transparent;color:inherit;cursor:pointer}
  .rp-theme:hover{border-color:var(--accent,#2bffb0)}.rp-join{padding:6px 12px;border-radius:7px;background:var(--accent,#2bffb0);color:#07090e;font-weight:700;text-decoration:none;white-space:nowrap}
  html[data-preview] body{padding-top:40px}@media(max-width:700px){.rp-text,.rp-themes{display:none}html[data-preview] body{padding-top:38px}}
  .rp-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9001;padding:10px 16px;border-radius:10px;background:var(--panel,#0b0e15);border:1px solid var(--accent,#2bffb0);color:var(--text,#e8edf7);font:13px system-ui,sans-serif}
  .rp-toast a{color:var(--accent,#2bffb0);font-weight:700;margin-left:6px}`;
  document.head.append(css);
}

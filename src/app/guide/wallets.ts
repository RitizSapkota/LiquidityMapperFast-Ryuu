import { el } from '../dom.ts';

/**
 * Ryuu Capital (sprint 4 §2.2): the Tracked Wallets tab, docked on the terminal's right edge. A member's starred Hyperliquid wallets (up to 10,
 * kept in RYUU_DB through /api/me/wallets, starred on /cohorts or pasted here), each with its open positions and its last day of opens,
 * closes and liquidations, read live from Hyperliquid's public API in this browser every minute while the tab is open. Not advice.
 */

const INFO = 'https://api.hyperliquid.xyz/info', OPEN_KEY = 'ryuu-wallets-open', ADDR = /^0x[0-9a-fA-F]{40}$/;

interface Position { coin: string; szi: string; positionValue: string; entryPx: string; liquidationPx: string | null }
interface Fill { coin: string; px: string; sz: string; side: string; time: number; dir: string; startPosition: string; liquidation?: unknown }
interface Item { key: string; value: { label?: string } | null }

const usd = (v: number): string => { const a = Math.abs(v); return `$${a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : a.toFixed(0)}`; };
const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;
const ago = (t: number): string => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m}m` : `${Math.round(m / 60)}h`; };

async function info<T>(body: object): Promise<T | null> {
  try { const r = await fetch(INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() as T : null; } catch { return null; }
}

/** A day's fills as events: consecutive fills of one coin and direction within two minutes make one. */
export function events(fills: readonly Fill[]): { coin: string; what: string; usd: number; time: number; liq: boolean }[] {
  const out: { coin: string; what: string; usd: number; time: number; liq: boolean }[] = [];
  for (const f of [...fills].sort((a, b) => a.time - b.time)) {
    if (/^@|[/:]/.test(f.coin)) continue;
    const liq = !!f.liquidation, what = liq ? `Liquidated (${f.dir})` : f.dir, v = Number(f.px) * Number(f.sz), last = out[out.length - 1];
    if (last && last.coin === f.coin && last.what === what && f.time - last.time < 120_000) { last.usd += v; last.time = f.time; }
    else out.push({ coin: f.coin, what, usd: v, time: f.time, liq });
  }
  return out.reverse();
}

/** Mounts the tab (nothing in the live preview, which has no member). */
export function mountWallets(): void {
  if (document.documentElement.dataset.preview || document.querySelector('.tw-tab')) return;
  const panel = el('aside', { class: 'tw-panel', ariaLabel: 'Tracked wallets' });
  const tab = el('button', { type: 'button', class: 'tw-tab', tip: 'Tracked wallets: the Hyperliquid wallets you starred, live.' }, el('i', { class: 'edge-chev', ariaHidden: 'true' }), el('span', { textContent: 'Wallets' }));
  const body = el('div', { class: 'tw-body' });
  const input = el('input', { class: 'tw-input', placeholder: 'Paste a wallet address (0x…)', spellcheck: false, autocomplete: 'off' });
  const add = el('button', { type: 'button', class: 'tw-add', textContent: 'Track' });
  const note = el('p', { class: 'tw-note', role: 'status' });
  panel.append(
    el('header', { class: 'tw-head' }, el('b', { textContent: 'TRACKED WALLETS' }), el('button', { type: 'button', class: 'tw-x', textContent: '×', ariaLabel: 'Close', onclick: () => toggle(false) })),
    el('div', { class: 'tw-form' }, input, add), note, body,
    el('p', { class: 'tw-foot', textContent: 'Live from Hyperliquid\'s public API, every minute. Star wallets on Smart Money & Cohorts. Not financial advice.' }));
  document.body.append(tab, panel);
  let items: Item[] = [], member: boolean | 'review' | null = null, timer = 0;

  const say = (t: string): void => { note.textContent = t; window.setTimeout(() => { if (note.textContent === t) note.textContent = ''; }, 6000); };
  const load = async (): Promise<void> => {
    const r = await fetch('/api/me/wallets', { credentials: 'same-origin' }).catch(() => null);
    if (!r || !r.ok) { member = false; items = []; return; }
    const j = await r.json().catch(() => ({ items: [] })) as { items: Item[]; readOnly?: boolean };
    member = j.readOnly ? 'review' : true; items = j.items ?? [];
  };
  const save = async (address: string, remove: boolean): Promise<void> => {
    const r = await fetch(remove ? `/api/me/wallets?key=${address}` : '/api/me/wallets', remove ? { method: 'DELETE' }
      : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: address, value: { label: '' } }) }).catch(() => null);
    if (!r || !r.ok) { const e = r ? await r.json().catch(() => ({})) as { error?: string } : {}; say(e.error ?? 'Could not save. Try again.'); return; }
    await load(); void draw();
  };
  add.onclick = () => {
    const a = input.value.trim();
    if (!ADDR.test(a)) { say('That is not a wallet address (0x and 40 hex characters).'); return; }
    if (items.length >= 10) { say('You track 10 wallets already. Remove one first.'); return; }
    input.value = ''; void save(a.toLowerCase(), false);
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') add.click(); };

  const draw = async (): Promise<void> => {
    if (member === null) await load();
    if (member === false) { body.replaceChildren(el('p', { class: 'tw-empty' }, 'Members can track up to 10 Hyperliquid wallets here. ', el('a', { href: '/join?from=wallets', textContent: 'Join Ryuu Capital →' }))); panel.classList.add('tw-locked'); return; }
    panel.classList.toggle('tw-locked', member === 'review');
    if (!items.length) { body.replaceChildren(el('p', { class: 'tw-empty' }, 'No tracked wallets yet. Paste an address above, or star wallets on ', el('a', { href: '/cohorts', target: '_blank', textContent: 'Smart Money & Cohorts' }), '.')); return; }
    const since = Date.now() - 24 * 3600_000;
    const cards = await Promise.all(items.map(async ({ key }) => {
      const [state, fills] = await Promise.all([
        info<{ assetPositions?: { position: Position }[]; marginSummary?: { accountValue: string } }>({ type: 'clearinghouseState', user: key }),
        info<Fill[]>({ type: 'userFillsByTime', user: key, startTime: since, aggregateByTime: true }),
      ]);
      const card = el('section', { class: 'tw-card' });
      const head = el('div', { class: 'tw-addr' }, el('code', { textContent: short(key), title: key }),
        el('small', { textContent: state?.marginSummary ? `acct ${usd(Number(state.marginSummary.accountValue))}` : '' }),
        el('button', { type: 'button', class: 'tw-rm', textContent: '✕', ariaLabel: `Stop tracking ${key}`, disabled: member === 'review', onclick: () => void save(key, true) }));
      card.append(head);
      const pos = (state?.assetPositions ?? []).map(p => p.position).filter(p => Number(p.szi));
      if (pos.length) for (const p of pos.sort((a, b) => Math.abs(Number(b.positionValue)) - Math.abs(Number(a.positionValue))).slice(0, 6)) {
        const long = Number(p.szi) > 0;
        card.append(el('div', { class: `tw-pos ${long ? 'up' : 'down'}` }, el('b', { textContent: `${p.coin} ${long ? 'Long' : 'Short'}` }), ` ${usd(Number(p.positionValue))} · entry ${Number(p.entryPx).toPrecision(5)}${p.liquidationPx ? ` · liq ${Number(p.liquidationPx).toPrecision(5)}` : ''}`));
      } else card.append(el('div', { class: 'tw-pos' }, state ? 'No open positions.' : 'Could not read this wallet.'));
      const ev = events(fills ?? []).slice(0, 6);
      for (const e of ev) card.append(el('div', { class: `tw-ev${e.liq ? ' liq' : ''}` }, el('span', { textContent: ago(e.time) }), ` ${e.coin} ${e.what} ${usd(e.usd)}`));
      return card;
    }));
    body.replaceChildren(...cards);
  };

  const toggle = (open: boolean): void => {
    panel.classList.toggle('open', open); tab.classList.toggle('on', open);
    try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* private mode */ }
    window.clearInterval(timer);
    if (open) { void draw(); timer = window.setInterval(() => { if (document.visibilityState === 'visible') void draw(); }, 60_000); }
  };
  tab.onclick = () => toggle(!panel.classList.contains('open'));
  let wasOpen = false;
  try { wasOpen = localStorage.getItem(OPEN_KEY) === '1'; } catch { /* private mode */ }
  if (wasOpen) toggle(true);
}

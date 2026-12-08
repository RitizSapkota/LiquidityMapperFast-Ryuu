import { el } from '../dom.ts';
import { flowAlignment, readFlow } from './flow-align.ts';
import { readChart, readSource } from './read-chart.ts';
import type { Micro } from './micro.ts';

/**
 * Ryuu Capital (sprint 4 §2.4): Log Setup. One click on the camera-and-plus button captures a Setup Snapshot: the chart as a picture, the
 * symbol and timeframe, the time, price, funding, the change in open interest, the Flow Alignment reading and a Market Stress score. A drawer
 * opens beside the chart (the chart stays usable) to tag the setup, note entry, stop and target, and save it to the member's Trade Journal in
 * the Ryuu Academy (RYUU_DB, /api/me/journal). A record of the member's own plan, not a recommendation.
 */

export const TAGS = ['SFP', 'FVG', 'Absorption', 'TPO Reclaim', 'VWAP Mean Rev', 'BOS/POI'] as const;
const MAX_B64 = 420_000;

/** Market Stress, 0–100: how lopsided the flow is (VPIN), how little liquidity absorbs it (Kyle's lambda) and how hard one side presses (OFI). */
export function stressScore(m: Pick<Micro, 'vpin' | 'impact' | 'ofi'>): number | null {
  if (m.vpin === null && m.impact === null) return null;
  const v = Math.min(1, (m.vpin ?? 0.25) / 0.6), k = Math.min(1, m.impact ?? 0.35), o = Math.min(1, Math.abs(m.ofi ?? 0));
  return Math.round(100 * (0.45 * v + 0.35 * k + 0.2 * o));
}

export interface Setup {
  type: 'setup'; at: number; coin: string; timeframe: string; price: number | null; fundingApr: number | null; oiPct1h: number | null;
  flow: string; stress: number | null; tags: string[]; entry: string; sl: string; tp: string; notes: string; image: string | null;
}

async function picture(): Promise<string | null> {
  const hide = [...document.querySelectorAll<HTMLElement>('.ls-drawer, .ask-panel, .nw-panel, .tw-panel, .tw-tab, .rp-bar')].filter(n => !n.hidden);
  const was = hide.map(n => n.style.visibility); hide.forEach(n => { n.style.visibility = 'hidden'; });
  try {
    const { capturePageReady } = await import('../screenshot/capture.ts');
    const snap = await capturePageReady();
    for (const [side, q] of [[1100, 0.7], [900, 0.6], [720, 0.5]] as const) {
      const k = Math.min(1, side / Math.max(snap.canvas.width, snap.canvas.height)), c = document.createElement('canvas');
      c.width = Math.round(snap.canvas.width * k); c.height = Math.round(snap.canvas.height * k);
      c.getContext('2d')!.drawImage(snap.canvas, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', q);
      if (url.length <= MAX_B64) return url;
    }
    return null;
  } catch (error) { console.warn('Log Setup: the chart picture failed:', error); return null; }
  finally { hide.forEach((n, i) => { n.style.visibility = was[i]!; }); }
}

const fmt = (v: number | null, d = 2, suffix = ''): string => v === null ? 'n/a' : `${v >= 0 && suffix === '%' ? '+' : ''}${v.toFixed(d)}${suffix}`;

/** Takes the snapshot and opens the drawer. */
export async function logSetup(): Promise<void> {
  document.querySelector('.ls-drawer')?.remove();
  const [image, data] = await Promise.all([picture(), readChart()]);
  const src = readSource(), flowBook = src?.flow();
  const flow = src && flowBook ? flowAlignment(readFlow(src.store, flowBook)).text : 'n/a';
  const setup: Setup = {
    type: 'setup', at: Date.now(), coin: data?.coin ?? '', timeframe: data?.timeframe ?? '', price: data?.price ?? null,
    fundingApr: data?.funding?.aprPct ?? null, oiPct1h: data?.oi.pct1h ?? null, flow, stress: data ? stressScore(data.micro) : null,
    tags: [], entry: '', sl: '', tp: '', notes: '', image,
  };
  const status = el('p', { class: 'ls-status', role: 'status' });
  const field = (label: string, key: 'entry' | 'sl' | 'tp'): HTMLElement => {
    const i = el('input', { class: 'ls-in', placeholder: label, maxLength: 40, ariaLabel: label });
    i.oninput = () => { setup[key] = i.value.trim(); };
    i.onkeydown = e => e.stopPropagation();
    return el('label', { class: 'ls-field' }, el('span', { textContent: label }), i);
  };
  const notes = el('textarea', { class: 'ls-notes', rows: 3, maxLength: 1500, placeholder: 'Notes: what you see, what would invalidate it…', ariaLabel: 'Notes' });
  notes.oninput = () => { setup.notes = notes.value; };
  notes.onkeydown = e => e.stopPropagation();
  const chips = TAGS.map(tag => {
    const b = el('button', { type: 'button', class: 'ls-tag', textContent: tag });
    b.onclick = () => { const i = setup.tags.indexOf(tag); if (i >= 0) setup.tags.splice(i, 1); else setup.tags.push(tag); b.classList.toggle('on', i < 0); };
    return b;
  });
  const save = el('button', { type: 'button', class: 'ls-save', textContent: 'Save to Trade Journal' });
  const drawer = el('aside', { class: 'ls-drawer', ariaLabel: 'Log setup' },
    el('header', { class: 'ls-head' }, el('b', { textContent: 'LOG SETUP' }), el('button', { type: 'button', class: 'ls-x', textContent: '×', ariaLabel: 'Close', onclick: () => drawer.remove() })),
    image ? el('img', { class: 'ls-img', src: image, alt: `Chart snapshot of ${setup.coin}` }) : el('p', { class: 'ls-status', textContent: 'The chart picture could not be taken; the numbers are saved.' }),
    el('dl', { class: 'ls-meta' },
      ...([['Symbol', `${setup.coin} · ${setup.timeframe}`], ['Time', `${new Date(setup.at).toISOString().slice(0, 16).replace('T', ' ')} UTC`], ['Price', setup.price === null ? 'n/a' : String(setup.price)],
        ['Funding APR', fmt(setup.fundingApr, 1, '%')], ['OI Δ 1h', fmt(setup.oiPct1h, 2, '%')], ['Flow', setup.flow], ['Market Stress', setup.stress === null ? 'n/a' : `${setup.stress}/100`]] as [string, string][])
        .flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])),
    el('div', { class: 'ls-tags' }, ...chips),
    el('div', { class: 'ls-row' }, field('Entry', 'entry'), field('SL', 'sl'), field('TP', 'tp')),
    notes, save, status,
    el('p', { class: 'ls-foot', textContent: 'Your own plan, kept in your Ryuu Academy Trade Journal. Data synthesis only · Not financial advice.' }));
  save.onclick = async () => {
    save.disabled = true; status.textContent = 'Saving…';
    const id = `s${setup.at.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const r = await fetch('/api/me/journal', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: id, value: setup }) }).catch(() => null);
    if (r?.ok) { status.replaceChildren('Saved. ', el('a', { href: '/academy#journal', target: '_blank', textContent: 'Open the Trade Journal →' })); save.textContent = 'Saved'; return; }
    save.disabled = false;
    const e = r ? await r.json().catch(() => ({})) as { error?: string } : {};
    status.textContent = r?.status === 401 ? 'Sign in as a member to save setups to your Trade Journal.' : e.error ?? 'Could not save. Try again.';
  };
  document.body.append(drawer);
}

/** The toolbar's button: its name and tooltip (the toolbar holds no English of Ryuu's own; the translated packs cover the original tool). */
export function dressLogSetup(b: HTMLElement): void {
  b.setAttribute('aria-label', 'Log Setup');
  b.dataset.tip = 'Log Setup: snapshot the chart with price, funding, OI, flow and stress, tag it and save it to your Trade Journal.';
}

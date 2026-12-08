import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import type { AstraeusWatch, FeedItem } from '../astraeus/watch.ts';
import { TYPE_WORDS, STATE_PARAMS, CASCADE_PARAMS } from '../astraeus/state.ts';

/**
 * Ryuu Capital (2026-12-06): the Astraeus Alerts panel. It is docked at the side like Astraeus and the news, and holds the on/off switch and
 * the feed, newest first. Each alert can be handed to Astraeus to explain. The watching itself is astraeus/watch.ts.
 */

let panel: HTMLElement | null = null;
let open = false;

/** Hides the panel (Astraeus opened in its place). */
export function closeAlerts(): void { if (open && panel) { open = false; panel.hidden = true; } }

export function toggleAlerts(w: AstraeusWatch, store: Store, force?: boolean): void {
  open = force ?? !open;
  if (open) {
    (panel ??= build(w, store)).hidden = false;
    const bar = [...document.querySelectorAll<HTMLElement>('#app > .cc-bar, #app > .toolbar')].filter(b => b.offsetHeight > 0).pop();
    panel.style.top = `${bar ? Math.round(bar.getBoundingClientRect().bottom) : 0}px`;
    // One side panel at a time.
    void import('./ai.ts').then(m => m.toggleAsk(store, false));
    void import('./news.ts').then(m => { if (document.querySelector('.nw-panel:not([hidden])')) m.toggleNews(false); });
    w.markRead();
  } else if (panel) panel.hidden = true;
}

const hhmm = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const LABEL: Record<FeedItem['type'], string> = { ...TYPE_WORDS, state: 'MARKET STATE' };

function build(w: AstraeusWatch, store: Store): HTMLElement {
  const close = el('button', { type: 'button', class: 'nw-btn', textContent: '✕', ariaLabel: 'Close alerts', tip: 'Close' });
  const clear = el('button', { type: 'button', class: 'nw-btn', textContent: 'Clear', tip: 'Clear the list.' });
  const status = el('span', { class: 'ask-tag' });
  const toggle = el('button', { type: 'button', class: 'ask-send al-toggle' });
  const body = el('div', { class: 'ask-log al-log', role: 'log', ariaLive: 'polite', ariaLabel: 'Alerts' });
  const p = el('aside', { class: 'ask-panel al-panel', ariaLabel: 'Astraeus Alerts' },
    el('div', { class: 'nw-head' }, el('b', { textContent: 'ASTRAEUS' }), el('span', { class: 'ask-tag', textContent: 'ALERTS' }), status, el('span', { class: 'nw-sp' }), clear, close),
    el('div', { class: 'al-top' },
      el('p', { textContent: `Watches this coin for walls appearing or pulled near price, bursts of taker flow, heavy candle delta, open interest jumps (with Highlights on) and liquidation cascades ($${CASCADE_PARAMS.usd / 1e6}M in ${CASCADE_PARAMS.windowMs / 1000} s, BTC-sized and scaled for other coins). When ${STATE_PARAMS.need} different kinds hit within ${STATE_PARAMS.windowMs / 60_000} minutes it flags an abnormal market state, at most once an hour.` }),
      el('div', { class: 'ask-row' }, toggle, el('span', { class: 'nw-sp' }), el('span', { class: 'al-hint', textContent: 'Sounds and Notify (phone, desktop) send the market-state alert too.' }))),
    body,
    el('div', { class: 'nw-foot' }, 'Astraeus Alerts describe what the market is doing. They are not trade calls. Runs in this browser while the terminal is open. Data synthesis only · Not financial advice.'));
  document.body.append(p);

  const gate = (): HTMLElement => el('div', { class: 'ask-gate' },
    el('div', { class: 'ask-gate-mark', textContent: '✦' }),
    el('h3', { textContent: 'Astraeus Alerts are for members' }),
    el('p', { textContent: 'Live alerts on walls, flow, open interest and liquidation cascades, and a flag when the market turns abnormal. Part of the Ryuu membership.' }),
    el('a', { class: 'ask-send ask-cta', href: `/signin?next=${encodeURIComponent(location.pathname + location.search)}`, textContent: 'Sign in' }),
    el('a', { class: 'ask-link', href: '/join.html', textContent: 'Not a member? Join Ryuu Capital →' }));

  const item = (f: FeedItem): HTMLElement => {
    const explain = el('button', { type: 'button', class: 'nw-toggle al-ask', textContent: 'Ask Astraeus', tip: 'Ask Astraeus to explain this alert on your chart.',
      onclick: () => { void import('./ai.ts').then(m => m.askAstraeus(store, `Explain this alert on my ${f.coin} chart and what it shows about the market right now: "${f.text}"`)); toggleAlerts(w, store, false); } });
    return el('div', { class: `al-item ${f.type === 'state' ? 'state' : ''} ${f.side ?? ''}` },
      el('div', { class: 'al-meta' }, el('span', { textContent: hhmm(f.at) }), el('b', { textContent: f.coin }), el('span', { class: 'al-kind', textContent: LABEL[f.type].toUpperCase() }), el('span', { class: 'nw-sp' }), explain),
      el('div', { class: 'al-text', textContent: f.text }));
  };

  const paint = (): void => {
    const on = w.on();
    status.textContent = on ? 'WATCHING' : w.wanted && w.access === 'checking' ? 'CHECKING' : 'OFF';
    status.classList.toggle('al-live', on);
    toggle.textContent = w.wanted ? 'Stop watching' : 'Start watching';
    if (w.wanted && w.access === 'members') { body.replaceChildren(gate()); return; }
    if (!w.feed.length) {
      body.replaceChildren(el('div', { class: 'ask-hello' }, el('p', { textContent: on ? 'Watching. Alerts appear here as they happen; quiet markets can go a long while without one.' : 'Switch it on to start watching the coin on your chart.' })));
      return;
    }
    body.replaceChildren(...[...w.feed].reverse().map(item));
  };

  toggle.onclick = () => {
    const v = !w.wanted;
    w.setWanted(v);
    if (v && w.access !== 'ok') void w.check();
  };
  clear.onclick = () => w.clear();
  close.onclick = () => toggleAlerts(w, store, false);
  w.listen(() => { if (open) w.markRead(); paint(); });
  addEventListener('resize', () => { if (open && panel) { const bar = document.querySelector<HTMLElement>('#app > .cc-bar, #app > .toolbar'); panel.style.top = `${bar ? Math.round(bar.getBoundingClientRect().bottom) : 0}px`; } });
  paint();
  return p;
}

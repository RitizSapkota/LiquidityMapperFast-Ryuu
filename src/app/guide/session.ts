import { takeContinuity } from '../heatmap/stitch.ts';
import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import { currentCoin } from '../coin.ts';

/**
 * Ryuu Capital (2026-12-06): who is signed in, shown beside the terminal's name. A member gets "← Member" (back to the member area, same tab)
 * and Sign out; the owner also gets Back Office. A visitor who is not signed in, on a terminal the owner left free, sees PREVIEW with Sign in
 * and Join. The links go beside the Ryuu Terminal title, and into the clean chart's bar where it shows.
 */

export interface Session { signedIn: boolean; owner: boolean; name?: string; session?: string }

/** The links for a session (exported for the tests). */
export function sessionLinks(s: Session, here: string): { text: string; href: string; cls: string }[] {
  if (!s.signedIn) return [
    { text: 'PREVIEW', href: '/join.html', cls: 'rs-badge' },
    { text: 'Sign in', href: `/signin?next=${encodeURIComponent(here)}`, cls: 'rs-link' },
  ];
  return [
    { text: '← Member', href: '/members', cls: 'rs-link' },
    ...(s.owner ? [{ text: 'Back Office', href: '/office', cls: 'rs-link rs-owner' }] : []),
    { text: 'Sign out', href: '/api/signout', cls: 'rs-link rs-out' },
  ];
}

/** The panels switched on, and the side panels open (for the back office's "most used panels"; exported for the tests). */
export function panelsInUse(show: Record<string, boolean>, open: { news: boolean; ai: boolean; alerts: boolean; desk: boolean }): string[] {
  return [...Object.entries(show).filter(([, on]) => on).map(([k]) => k), ...Object.entries(open).filter(([, on]) => on).map(([k]) => k)].sort();
}

/** Usage pings (functions/api/ping.js): one when the terminal opens, then one every ten minutes while it is on screen. */
function heartbeat(store: Store): void {
  const send = (): void => {
    if (document.hidden) return;
    let id = '';
    // Directive 16 §2.2 (PECR): a visitor's random id is optional storage, kept only after they accept optional cookies on the site's banner.
    try {
      if (localStorage.getItem('ryuu-consent') === 'all') { id = localStorage.getItem('ryuu-vid') ?? ''; if (!id) { id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem('ryuu-vid', id); } }
    } catch { /* private mode */ }
    const device = matchMedia('(max-width: 640px)').matches ? 'phone' : matchMedia('(max-width: 1024px)').matches ? 'tablet' : 'desktop';
    const panels = panelsInUse(store.state.show as unknown as Record<string, boolean>, {
      news: !!document.querySelector('.nw-panel:not([hidden]):not(.ask-panel)'), ai: !!document.querySelector('.ask-panel:not(.al-panel):not([hidden])'),
      alerts: !!document.querySelector('.al-panel:not([hidden])'), desk: document.documentElement.dataset.palette === 'desk',
    });
    void fetch('/api/ping', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, device, page: location.pathname.startsWith('/chart') ? 'chart' : 'terminal', coin: currentCoin().coin, panels, heat: takeContinuity() || undefined }) }).catch(() => {});
  };
  setTimeout(send, 20_000);   // after the first look around, so the panels opened count
  setInterval(send, 10 * 60_000);
}

/** The welcome wave (site/assets/welcome-wave.js), once per sign-in. */
function welcome(s: Session): void {
  const w = window as unknown as { ryuuWelcome?: (a: Session) => boolean };
  if (w.ryuuWelcome) { w.ryuuWelcome(s); return; }
  const tag = document.createElement('script');
  tag.src = '/assets/welcome-wave.js';
  tag.onload = () => w.ryuuWelcome?.(s);
  document.head.append(tag);
}

export function showSession(store?: Store): void {
  if (store) heartbeat(store);
  void fetch('/api/account', { credentials: 'same-origin' }).then(r => r.ok ? r.json() as Promise<Session> : null).then(s => {
    if (!s) return;
    if (s.signedIn && s.session) welcome(s);
    const links = sessionLinks(s, location.pathname + location.search);
    // The terminal's account links live in the Ryuu ▾ menu (menus.ts); only a visitor's PREVIEW badge stays beside the name.
    void import('./menus.ts').then(m => m.setAccountLinks(links));
    if (s.signedIn) { document.querySelector('.cc-bar .cc-back')?.before(el('span', { class: 'ryuu-session' }, ...links.map(l => el('a', { class: l.cls, href: l.href, textContent: l.text })))); return; }
    const make = (): HTMLElement => el('span', { class: 'ryuu-session' }, ...links.map(l => el('a', { class: l.cls, href: l.href, textContent: l.text,
      title: l.cls === 'rs-badge' ? 'You are using the free preview. Members get Astraeus, Astraeus Alerts and the Academy.' : '' })));
    document.querySelector('.ryuu-legend')?.append(make());
    const back = document.querySelector('.cc-bar .cc-back');
    back?.before(make());
  }).catch(() => { /* a page served without the site's functions */ });
}

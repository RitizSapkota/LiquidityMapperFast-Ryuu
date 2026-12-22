import { siteAnswer } from './shared-calls.ts';
import { el } from '../dom.ts';

/**
 * Ryuu Capital (2026-12-06): the owner's floor broadcast and feature switches, from the back office (Site tab), via /api/site.
 * - Broadcast: shown over the terminal until it is closed; a closed message stays closed, a new message shows again. Checked every
 *   minute while the tab is visible, so a new broadcast reaches members who already have the terminal open.
 * - Feature switches: each module is for everyone, members, the owner (testing) or nobody. The modules a person may not see are listed
 *   on the root (`data-ryuu-off`), and styles.css hides their buttons.
 */
interface SiteAnswer { announce: { text: string; level: string; link: string } | null; flags?: Record<string, string> }
type Role = 'visitor' | 'member' | 'owner';

const KEY = 'hlm-ryuu-announce';
let bar: HTMLElement | null = null;
let shownId = '';
let role: Role = 'visitor';

/** Whether a switch value lets this person see the module. */
export function allowed(value: string | undefined, who: Role): boolean {
  if (value === 'off') return false;
  if (value === 'owner') return who === 'owner';
  if (value === 'members') return who !== 'visitor';
  return true;
}

/** Whether the back office switched module `id` off for this person: the terminal's root, or the page that frames this one (the Clean Chart). */
export function switchedOff(id: string): boolean {
  if (typeof document === 'undefined') return false; // a worker or a test: nothing is switched off there
  const has = (d: Document): boolean => (d.documentElement.dataset.ryuuOff ?? '').split(' ').includes(id);
  if (has(document)) return true;
  try { return window.parent !== window && has(window.parent.document); } catch { return false; }
}

function applyFlags(flags: Record<string, string> | undefined): void {
  const off = Object.entries(flags ?? {}).filter(([, v]) => !allowed(v, role)).map(([k]) => k);
  if (off.length) document.documentElement.dataset.ryuuOff = off.join(' ');
  else delete document.documentElement.dataset.ryuuOff;
}

function show(a: SiteAnswer['announce']): void {
  if (!a) { bar?.remove(); bar = null; shownId = ''; return; }
  const id = `${a.level}|${a.text}|${a.link}`;
  if (id === shownId) return;
  try { if (localStorage.getItem(KEY) === id) return; } catch { /* shown */ }
  bar?.remove();
  shownId = id;
  const close = el('button', { type: 'button', textContent: '✕', ariaLabel: 'Close the announcement' });
  bar = el('div', { class: `ry-announce ${a.level}`, role: 'status' }, el('span', { textContent: a.text }),
    ...(/^(https:\/\/|\/)/.test(a.link) ? [el('a', { href: a.link, target: a.link.startsWith('/') ? '_self' : '_blank', rel: 'noopener noreferrer', textContent: 'More →' })] : []), close);
  close.onclick = () => { bar?.remove(); bar = null; try { localStorage.setItem(KEY, id); } catch { /* closed for this view */ } };
  document.body.append(bar);
}

async function check(): Promise<void> {
  const site = await siteAnswer<SiteAnswer>().catch(() => null);
  if (!site) return;
  applyFlags(site.flags);
  show(site.announce);
}

export function showAnnouncement(): void {
  void fetch('/api/account', { credentials: 'same-origin' }).then(r => r.ok ? r.json() as Promise<{ signedIn?: boolean; owner?: boolean }> : null)
    .then(s => { role = s?.owner ? 'owner' : s?.signedIn ? 'member' : 'visitor'; }).catch(() => {})
    .finally(() => { void check(); });
  setInterval(() => { if (document.visibilityState === 'visible') void check(); }, 60_000);
}

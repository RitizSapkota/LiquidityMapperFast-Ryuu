import type { Store } from '../store.ts';
import { themeChange } from '../store.ts';
import { readCandleColors } from '../candle-colours.ts';
import { resolveThemeId } from '../theme.ts';
import { laterTheme, readThemeChoice } from '../theme-choice.ts';

/**
 * Ryuu Capital (sprint 4 §3): the saved workspace. A member's open terminal tabs, theme and candle colours are kept in their account
 * (RYUU_DB, /api/me/workspace) so the same desk opens in any browser. This browser's own copy (localStorage) still opens the page instantly;
 * the account's copy is put back when it is newer, and every change is saved a few seconds after it is made. Not in the live preview.
 */

const STAMP = 'ryuu-ws-sync-at';
/**
 * `named` (2026-12-20): the member's named workspaces (workspace-menu.ts). `before` (2026-12-21): the newest copy of what was open before a
 * workspace or the default took its place, packed, so the smaller set saved here is never all the account has of it.
 * `themeAt` (2026-12-22): when the theme was chosen (theme-choice.ts). The theme goes by it alone, not by `at`: a device that only opened a tab
 * later has not chosen a theme later. A copy without it is from before everyone's start in Wall St, and its theme is ignored.
 */
interface Saved { at: number; tabs: unknown; theme: string; themeAt?: number; candleColors: unknown; named?: unknown; before?: string }
/** The account refuses more than 330,000 characters: the copy goes only where all else leaves room for it. */
const SIZE_LIMIT = 320_000;

export async function syncWorkspace(store: Store): Promise<void> {
  if (document.documentElement.dataset.preview) return;
  const ws = await import('./workspace-tabs.ts');
  let member = false, applying = false, timer = 0, account: Saved | null = null;
  // What another tab chose counts too, and a later one in the account that this browser cannot show (a theme of one's own made elsewhere) is kept.
  const themeNow = (): Pick<Saved, 'theme' | 'themeAt'> => {
    const here = readThemeChoice(), ours = here && here.themeAt > store.state.themeAt ? here : store.state;
    return laterTheme(account, ours.themeAt, Date.now()) ?? { theme: ours.theme, themeAt: ours.themeAt };
  };
  const localAt = (): number => { try { return Number(localStorage.getItem(STAMP)) || 0; } catch { return 0; } };
  const push = (): void => {
    if (!member || applying) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      const before = await ws.keptPacked().catch(() => null), tabs = ws.wsNow();
      if (!tabs) return;   // the tab bar is not up: nothing whole to save
      const value: Saved = { at: Date.now(), tabs, ...themeNow(), candleColors: store.state.candleColors, named: ws.namedNow() };
      if (before && JSON.stringify(value).length + before.length < SIZE_LIMIT) value.before = before;
      try { localStorage.setItem(STAMP, String(value.at)); } catch { /* storage off */ }
      void fetch('/api/me/workspace', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'main', value }) }).catch(() => {});
    }, 3000);
  };
  store.subscribe((_s, changed) => { if (changed.has('themeAt') || changed.has('candleColors')) push(); });
  ws.onWsChange(push);
  const r = await fetch('/api/me/workspace', { credentials: 'same-origin' }).catch(() => null);
  if (!r || !r.ok) return;
  const j = await r.json().catch(() => null) as { items?: { value: Saved | null }[]; readOnly?: boolean } | null;
  if (!j || j.readOnly) return;
  member = true;
  const saved = account = j.items?.[0]?.value ?? null;
  const later = laterTheme(saved, store.state.themeAt, Date.now());
  if (later && resolveThemeId(later.theme) === later.theme)   // a theme of one's own not on this device is skipped
    store.set({ ...themeChange(store.state, later.theme, true), themeAt: later.themeAt });
  // Nothing in the account yet, or a theme chosen here that it lacks (a device from before the reset wrote its copy whole): saved again.
  if (!saved || !(saved.at > localAt())) { if (!saved || (!later && store.state.themeAt > (saved.themeAt ?? 0))) push(); return; }
  applying = true;
  const since = localAt();
  try {
    const tabs = (saved.tabs as { tabs?: unknown[] } | null)?.tabs;
    if (Array.isArray(tabs) && tabs.length) ws.restoreWs(saved.tabs);   // never an empty copy over the member's tabs
    if (Array.isArray(saved.named)) ws.restoreNamed(saved.named, since);
    await ws.restoreKept(saved.before);
    const patch: Parameters<Store['set']>[0] = {};
    if (saved.candleColors) patch.candleColors = readCandleColors(saved.candleColors);
    if (Object.keys(patch).length) store.set(patch);
    try { localStorage.setItem(STAMP, String(saved.at)); } catch { /* storage off */ }
  } finally { applying = false; }
  if (!later && store.state.themeAt > (saved.themeAt ?? 0)) push();
}

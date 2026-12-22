import type { Store } from '../store.ts';
import { currentCoin, switchCoin } from '../coin.ts';
import { themeMessage } from './workspace-tabs.ts';

/**
 * Directive 22 §3.3 (2026-12-09): cross-window sync for multi-monitor desks. Every Ryuu window of this browser that is a window of its own
 * (the terminal, a chart or a page popped out of a tab, not the frames inside the tab bar) shares one BroadcastChannel: a theme picked in one
 * restyles them all, and a coin opened in one opens it in the terminal windows (pages such as /whales take the theme only). LINK in the
 * command bar unlinks this browser's windows, and links them again.
 */
const CHANNEL = 'ryuu-link', OFF = 'ryuu-link-off';
type Msg = { type: 'theme'; theme: string; at?: number; frame: ReturnType<typeof themeMessage> } | { type: 'coin'; coin: string };

export const linked = (): boolean => { try { return !localStorage.getItem(OFF); } catch { return true; } };
export function setLinked(on: boolean): void { try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, '1'); } catch { /* storage off */ } }

export function linkWindows(store: Store): void {
  if (window.top !== window.self || typeof BroadcastChannel !== 'function') return;
  const ch = new BroadcastChannel(CHANNEL);
  let theme = store.state.theme, quiet = false;
  ch.onmessage = (e: MessageEvent<Msg>) => {
    const m = e.data;
    if (!m || !linked()) return;
    if (m.type === 'theme' && typeof m.theme === 'string' && m.theme !== store.state.theme) { quiet = true; theme = m.theme; store.set({ theme: m.theme, themePicked: true, ...(typeof m.at === 'number' ? { themeAt: m.at } : {}) }); quiet = false; }
    if (m.type === 'coin' && typeof m.coin === 'string' && /^[A-Z0-9]{1,15}$/.test(m.coin) && m.coin !== currentCoin().coin) switchCoin(m.coin);
  };
  store.subscribe(() => {
    if (store.state.theme === theme) return;
    theme = store.state.theme;
    if (quiet || !linked()) return;
    // Sent once the page has restyled, so the colours carried for the site's pages are the new ones.
    requestAnimationFrame(() => ch.postMessage({ type: 'theme', theme, at: store.state.themeAt, frame: themeMessage() } satisfies Msg));
  });
  addEventListener('ryuu-coin', e => { const coin = (e as CustomEvent<string>).detail; if (linked() && typeof coin === 'string') ch.postMessage({ type: 'coin', coin } satisfies Msg); });
}

// Ryuu Capital: the Order Book's Liquidity choice (All / Persistent only), kept per browser.
// It lives in src/app because src/shared stays free of browser globals (tests/layer-boundaries).
const KEY = 'ryuu-committed';
/** Liquidity: All (false) or Persistent only (true), kept per browser. */
export function persistentOnly(): boolean { try { return globalThis.localStorage?.getItem(KEY) === '1'; } catch { return false; } }
export function setPersistentOnly(on: boolean): void { try { globalThis.localStorage?.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ } }

/**
 * Ryuu (2026-12-16, owner: "my indicators and drawings don't auto save"): a member's charts follow them to any browser. The Desk's and the
 * Chart tabs' settings, indicators (scripts), drawings and pen strokes are saved to their account (/api/me/charts) a few seconds after any
 * change, and on opening the account's copy is put back when it is newer than this browser's (the page reloads once to take it in). This
 * browser's own copy still opens the page at once. Members only; never on the free chart.
 */
const KEYS = ['hlm-app-v2', 'hlm-scripts-v1', 'hlm-drawings-v1', 'ryuu-pen-v1', 'ryuu-c2:hlm-app-v2', 'ryuu-c2:hlm-scripts-v1', 'ryuu-c2:hlm-drawings-v1', 'ryuu-chartnews-v1', 'ryuu-keystrip'];
const STAMP = 'ryuu-charts-sync-at', APPLIED = 'ryuu-charts-applied', LIMIT = 440_000;
interface Saved { at: number; data: Record<string, string> }

/** This browser's values of the synced keys (exported for the tests). */
export function snapshot(get: (k: string) => string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of KEYS) { const v = get(k); if (v !== null) out[k] = v; }
  return out;
}
/** Whether the account's copy should replace this browser's: newer, and different in a key (exported for the tests). */
export function takeSaved(saved: Saved | null | undefined, localAt: number, local: Record<string, string>): boolean {
  if (!saved || !(saved.at > localAt) || !saved.data || typeof saved.data !== 'object') return false;
  return Object.entries(saved.data).some(([k, v]) => KEYS.includes(k) && typeof v === 'string' && local[k] !== v);
}

export async function syncCharts(): Promise<void> {
  const ls = window.localStorage, get = (k: string): string | null => { try { return ls.getItem(k); } catch { return null; } };
  const r = await fetch('/api/me/charts', { credentials: 'same-origin' }).catch(() => null);
  if (!r || !r.ok) return;
  const j = await r.json().catch(() => null) as { items?: { value: Saved | null }[]; readOnly?: boolean } | null;
  if (!j || j.readOnly) return;
  const saved = j.items?.[0]?.value, localAt = Number(get(STAMP)) || 0;
  if (takeSaved(saved, localAt, snapshot(get)) && !sessionStorage.getItem(APPLIED)) {
    try { for (const [k, v] of Object.entries(saved!.data)) if (KEYS.includes(k)) ls.setItem(k, v); ls.setItem(STAMP, String(saved!.at)); } catch { return; }
    sessionStorage.setItem(APPLIED, '1');
    location.reload();
    return;
  }
  let last = JSON.stringify(snapshot(get));
  if (!saved) last = '';   // nothing in the account yet: the first round saves this browser's
  const push = (): void => {
    const data = snapshot(get), text = JSON.stringify(data);
    if (text === last || text.length > LIMIT) return;
    last = text;
    const value: Saved = { at: Date.now(), data };
    try { ls.setItem(STAMP, String(value.at)); } catch { /* storage off */ }
    void fetch('/api/me/charts', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'main', value }), keepalive: text.length < 60_000 }).catch(() => { last = ''; });
  };
  setInterval(push, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) push(); });
  addEventListener('pagehide', push);
}

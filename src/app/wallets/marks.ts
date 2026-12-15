import type { WalletMark } from './model.ts';

/**
 * Ryuu (2026-12-15): a member's favourite wallets with their labels, tags and colours: the same saved list as the Cohorts page's tracked
 * wallets (GET /api/me/wallets, RYUU_DB member_data, up to 10), so a star or a tag set on the wallet page shows on the chart. Read once
 * when the bubbles come on and again whenever the tab comes back into view (the wallet page is edited in another tab). A visitor (401) has none.
 */

let marks = new Map<string, WalletMark>(), member: boolean | null = null, at = 0, busy: Promise<void> | null = null;
const listeners = new Set<() => void>();

const clean = (v: unknown): WalletMark => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const tags = Array.isArray(o.tags) ? o.tags.filter((x): x is string => typeof x === 'string').map(x => x.slice(0, 24)).slice(0, 6) : undefined;
  return { ...(typeof o.label === 'string' ? { label: o.label.slice(0, 40) } : {}), ...(tags ? { tags } : {}), ...(typeof o.color === 'string' ? { color: o.color } : {}) };
};

/** Reads the list again (at most once in 20 s unless `force`). */
export function refreshMarks(force = false): Promise<void> {
  if (busy) return busy;
  if (!force && Date.now() - at < 20_000) return Promise.resolve();
  busy = fetch('/api/me/wallets', { credentials: 'same-origin' }).then(async r => {
    // Only a refusal (401/403) says "not a member"; a missing API (local development) leaves it unknown.
    member = r.ok ? true : r.status === 401 || r.status === 403 ? false : null;
    const j = r.ok ? await r.json() as { items?: { key: string; value: unknown }[] } : { items: [] };
    marks = new Map((j.items ?? []).filter(x => /^0x[0-9a-f]{40}$/i.test(x.key)).map(x => [x.key.toLowerCase(), clean(x.value)]));
  }).catch(() => { /* offline: keep what we had */ }).finally(() => { at = Date.now(); busy = null; for (const l of listeners) l(); });
  return busy;
}

export const walletMarks = (): ReadonlyMap<string, WalletMark> => marks;
/** Whether the page belongs to a member (null until asked). */
export const marksMember = (): boolean | null => member;
export function onMarks(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }

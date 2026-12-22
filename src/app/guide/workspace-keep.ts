import { isSlotKey, packText, unpackText, cleanSlot, slotPrefix } from './workspace-grid.ts';

/**
 * Ryuu Capital (review 2026-12-21: opening a workspace, or "Back to the default", took Chart tabs away with their drawings and alerts, and
 * nothing asked): the copies kept of what was open before such a change (workspace-tabs.ts makes and puts them back). A copy holds the tabs,
 * the layout and everything each chart keeps in this browser, key by key, so putting it back gives the same tabs, drawings and bells.
 * The newest `MAX_KEPT` are kept, less when they are large. This file is the plain part, so the tests can run it.
 */

export const KEPT_KEY = 'ryuu-ws-before-v1', MAX_KEPT = 3;
/** All copies together at most this many characters (a browser gives the site about 5 million); the newest is kept whatever its size. */
export const KEPT_LIMIT = 1_200_000;
/** What was about to happen: a workspace opened (`name`), the default, a copy put back, or the account's tabs put here. */
export type KeptWhy = 'open' | 'default' | 'back' | 'account';
const WHYS: readonly KeptWhy[] = ['open', 'default', 'back', 'account'];
export interface Kept<W = unknown> {
  id: string; at: number; why: KeptWhy; name?: string; ws: W;
  /** Each chart's keys by its slot ('' for the shared ones): the key without the slot's prefix → its value. */
  charts: Record<string, Record<string, string>>;
}

/** Every key a chart keeps under `slot`, without its prefix. */
export function slotValues(storage: Pick<Storage, 'length' | 'key' | 'getItem'>, slot: string): Record<string, string> {
  const pre = slotPrefix(slot || null), out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k?.startsWith(pre)) { const v = storage.getItem(k); if (v !== null) out[k.slice(pre.length)] = v; } }
  return out;
}
/** Make `slot`'s keys exactly `values`. */
export function putSlot(storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>, slot: string, values: Readonly<Record<string, string>>): void {
  const pre = slotPrefix(slot || null);
  for (const k of Object.keys(slotValues(storage, slot))) if (!Object.hasOwn(values, k)) storage.removeItem(pre + k);
  for (const [k, v] of Object.entries(values)) storage.setItem(pre + k, v);
}

/** The copies as saved, cleaned: newest first, each once. */
export function readKept<W>(saved: unknown, readWs: (v: unknown) => W): Kept<W>[] {
  const out: Kept<W>[] = [];
  for (const x of Array.isArray(saved) ? saved as Partial<Kept>[] : []) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !WHYS.includes(x.why as KeptWhy) || out.some(k => k.id === x.id)) continue;
    const charts: Kept['charts'] = {};
    for (const [slot, v] of Object.entries(x.charts ?? {})) if ((slot === '' || cleanSlot(slot)) && v && typeof v === 'object') charts[slot] = Object.fromEntries(Object.entries(v).filter(([, s]) => typeof s === 'string'));
    out.push({ id: x.id, at: Number(x.at) || 0, why: x.why as KeptWhy, ...(typeof x.name === 'string' ? { name: x.name.slice(0, 32) } : {}), ws: readWs(x.ws), charts });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, MAX_KEPT);
}
/** `list` with `item` first, the oldest let go past the count or the size; of those made as the account's tabs came in, only the newest. */
export function addKept<W>(list: readonly Kept<W>[], item: Kept<W>, max = MAX_KEPT, limit = KEPT_LIMIT): Kept<W>[] {
  const out = [item, ...list.filter(k => k.id !== item.id && !(item.why === 'account' && k.why === 'account'))].sort((a, b) => b.at - a.at).slice(0, max);
  while (out.length > 1 && JSON.stringify(out).length > limit) out.pop();
  return out;
}

/** A copy packed for the account: the settings, indicators and drawings that follow a member anyway (`isSlotKey`), none of a chart's other keys. */
export async function packKept(k: Kept): Promise<string | null> {
  const charts = Object.fromEntries(Object.entries(k.charts).map(([slot, v]) => [slot, Object.fromEntries(Object.entries(v).filter(([key]) => isSlotKey(`ryuu-c2@x:${key}`)))]));
  return packText(JSON.stringify({ ...k, charts }));
}
export async function unpackKept(z: unknown): Promise<unknown> {
  if (typeof z !== 'string') return null;
  try { return JSON.parse(await unpackText(z) ?? 'null'); } catch { return null; }
}

/**
 * The GEX levels' choices (gex/layer.ts), kept in this browser: on or off, which expiries count, and which lines are drawn. Shared by the
 * desktop's Indicators menu, the phone's Tools sheet and the layer itself, each told when they change.
 */
import type { GexScope } from './data.ts';

export interface GexSettings { on: boolean; scope: GexScope; walls: boolean; flip: boolean }
const KEY = 'ryuu-gex-v1';
const DEFAULT: GexSettings = { on: false, scope: { kind: 'd30' }, walls: true, flip: true };

function read(): GexSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<GexSettings> | null;
    if (!s || typeof s !== 'object') return { ...DEFAULT };
    const sc = s.scope as GexScope | undefined;
    const scope: GexScope = sc && (sc.kind === 'all' || sc.kind === 'd30' || sc.kind === 'd7' || sc.kind === 'next') ? { kind: sc.kind }
      : sc && (sc.kind === 'only' || sc.kind === 'upTo') && Number.isFinite(sc.expiry) ? { kind: sc.kind, expiry: sc.expiry } : DEFAULT.scope;
    return { on: s.on === true, scope, walls: s.walls !== false, flip: s.flip !== false };
  } catch { return { ...DEFAULT }; }
}

let current: GexSettings | null = null;
const listeners = new Set<() => void>();
export const gexSettings = (): GexSettings => (current ??= read());
export function setGex(patch: Partial<GexSettings>): void {
  current = { ...gexSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* storage off */ }
  for (const l of listeners) l();
}
export function onGex(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); }

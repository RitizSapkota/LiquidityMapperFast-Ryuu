import { siteAnswer } from './guide/shared-calls.ts';
import type { HeatRampChoice } from './heatmap/lut.ts';
import type { HeatScale } from './heatmap/scales.ts';
import type { AppState } from './store.ts';

/**
 * Ryuu Capital (2026-12-14): the heatmap's look for a browser that has not chosen one, set in the back office (Site tab, "Heatmap default look",
 * /api/site `heatDefault`). Members found the full colour map busy; Thermal with only the walls lit reads more easily, so it is the default.
 *
 * A look is applied once per browser: on the first visit (the built-in default, before the site answers), and again only when the owner picks
 * a different look in the back office. Whatever a person picks afterwards in the Palette list or the colour scale stays theirs.
 */
export type HeatLook = 'thermal-walls' | 'thermal' | 'ryuu' | 'classic';
export const HEAT_LOOKS: Readonly<Record<HeatLook, { ramp: HeatRampChoice; scale: HeatScale }>> = {
  'thermal-walls': { ramp: 'thermal', scale: 'walls' },
  thermal: { ramp: 'thermal', scale: 'apart' },
  ryuu: { ramp: 'ryuu', scale: 'apart' },
  classic: { ramp: 'classic', scale: 'apart' },
};
export const DEFAULT_HEAT_LOOK: HeatLook = 'thermal-walls';
const KEY = 'ryuu-heat-default';

interface Holder { readonly state: AppState; set(patch: Partial<AppState>): void }
interface Memory { getItem(k: string): string | null; setItem(k: string, v: string): void }
const memory = (): Memory | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export const readHeatLook = (raw: unknown): HeatLook | null => typeof raw === 'string' && raw in HEAT_LOOKS ? raw as HeatLook : null;

/**
 * Apply `look` unless this browser already had it applied. `firstOnly`: only when no look was ever applied here (the built-in default at
 * start, so a browser whose owner's look differs is not flipped back to the built-in one on every load). Says whether it changed anything.
 */
export function applyHeatLook(store: Holder, look: HeatLook, firstOnly = false, mem: Memory | null = memory()): boolean {
  let had: string | null = null;
  try { had = mem?.getItem(KEY) ?? null; } catch { /* private mode: applied every time, which is the default anyway */ }
  if (had === look || (firstOnly && had !== null)) return false;
  try { mem?.setItem(KEY, look); } catch { /* private mode */ }
  store.set({ heat: { ...store.state.heat, ...HEAT_LOOKS[look] } });
  return true;
}

/** At start: the built-in look on a first visit, then the back office's look once the site answers (nothing when it does not). */
export function startHeatDefault(store: Holder): void {
  applyHeatLook(store, DEFAULT_HEAT_LOOK, true);
  if (typeof fetch === 'undefined') return;
  void siteAnswer<{ heatDefault?: unknown }>().then(site => {
    const look = readHeatLook(site?.heatDefault);
    if (look) applyHeatLook(store, look);
  }).catch(() => { /* no back office (a page served from this computer): the built-in look stands */ });
}

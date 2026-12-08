/**
 * Ryuu Capital (directive 15 §3.1, 2026-12-08): the chart's look beyond its colours: how strong the gridlines are, how the crosshair is
 * drawn, and a tint of the theme's own colour behind the plot. Kept in this browser; read by the chart's painter (panes/heat-pane.ts) and
 * set from the clean chart's Chart settings (guide/clean-chart.ts).
 */
export type CrossStyle = 'dashed' | 'dotted' | 'solid' | 'off';
export const CROSS_STYLES: readonly CrossStyle[] = ['dashed', 'dotted', 'solid', 'off'];
export interface ChartLook { grid: number; cross: CrossStyle; tint: number }
export const LOOK_DEFAULT: Readonly<ChartLook> = { grid: 0.6, cross: 'dashed', tint: 0 };
const KEY = 'ryuu-chart-look-v1';

const clamp = (v: unknown, lo: number, hi: number, d: number): number => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
/** A saved look, cleaned: gridlines 0 to 1, a tint up to 0.3, a known crosshair. */
export function readLook(saved: unknown): ChartLook {
  const s = saved && typeof saved === 'object' ? saved as Partial<ChartLook> : {};
  return { grid: clamp(s.grid, 0, 1, LOOK_DEFAULT.grid), cross: CROSS_STYLES.includes(s.cross as CrossStyle) ? s.cross as CrossStyle : LOOK_DEFAULT.cross, tint: clamp(s.tint, 0, 0.3, LOOK_DEFAULT.tint) };
}
/** The crosshair's dash pattern (none drawn when off). */
export const crossDash = (c: CrossStyle): number[] => c === 'dotted' ? [1, 3] : c === 'solid' ? [] : [3, 3];

let look: ChartLook = (() => { try { return readLook(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return { ...LOOK_DEFAULT }; } })();
const listeners = new Set<() => void>();
export const chartLook = (): ChartLook => look;
export function setChartLook(patch: Partial<ChartLook>): void {
  look = readLook({ ...look, ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* storage off */ }
  listeners.forEach(f => f());
}
export function onChartLook(f: () => void): void { listeners.add(f); }

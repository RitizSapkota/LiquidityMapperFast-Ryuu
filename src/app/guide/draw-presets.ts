import { el } from '../dom.ts';
import type { Drawing, FibSet } from '../draw/model.ts';

/**
 * Ryuu Capital (directive 15 §3.4, 2026-12-08): one-click presets on a selected drawing. A Fibonacci: every level, the 0.5 equilibrium
 * (order blocks, POIs) or the 0.618 to 0.718 golden pocket (pullbacks after a break of structure). A zone: its 0.5 midpoint, and a label of
 * the usual names (POI, FVG, SFP, BOS, OB). In English, like Ryuu's other controls under guide/ (the names are the traders' own).
 */
export function drawPresets(first: Drawing, get: () => Drawing | null | undefined, set: (patch: Partial<Drawing>) => void, sync: ((x: Drawing) => void)[]): HTMLElement[] {
  const chip = (text: string, tip: string, on: (x: Drawing) => boolean, patch: (x: Drawing) => Partial<Drawing>): HTMLButtonElement => {
    const b = el('button', { type: 'button', class: 'draw-preset', textContent: text, tip });
    b.onclick = () => { const cur = get(); if (cur && !cur.locked) set(patch(cur)); };
    sync.push(x => { b.classList.toggle('on', on(x)); b.setAttribute('aria-pressed', String(on(x))); b.disabled = x.locked; });
    return b;
  };
  if (first.kind === 'fib') {
    const set3 = (k: FibSet, text: string, tip: string): HTMLButtonElement => chip(text, tip, x => (x.fibSet ?? 'all') === k, () => ({ fibSet: k === 'all' ? undefined : k }));
    return [el('span', { class: 'draw-presets', role: 'group', ariaLabel: 'Fibonacci levels' },
      set3('all', 'All', 'Every level: 0, 0.236, 0.382, 0.5, 0.618, 0.786, 1'),
      set3('eq', '0.5 EQ', 'The equilibrium alone: the middle of an order block or a POI'),
      set3('gp', 'Golden pocket', 'The 0.618 to 0.718 pocket shaded, with the 0.5: pullbacks after a break of structure'))];
  }
  if (first.kind === 'zone') {
    const name = (n: string, tip: string): HTMLButtonElement => chip(n, tip, x => x.text === n, x => ({ text: x.text === n ? '' : n }));
    return [el('span', { class: 'draw-presets', role: 'group', ariaLabel: 'Zone presets' },
      chip('0.5', 'Draw the midpoint (0.5) across the zone', x => !!x.mid, x => ({ mid: !x.mid })),
      name('POI', 'Point of interest'), name('FVG', 'Fair value gap'), name('OB', 'Order block'), name('SFP', 'Swing failure pattern'), name('BOS', 'Break of structure'))];
  }
  return [];
}

import { switchRow } from '../ui.ts';
import { switchedOff } from './announce.ts';

/**
 * Ryuu Capital (sprint 5, directive 19 §2): Visual Market Tape. A switch on the Live Tape panel that draws each executed order as a bar
 * proportional to its size across the row, with no price or size text, so a $250K+ sweep stands out at a glance; sweeps of that size keep
 * their amount, in bold. Kept in this browser (not in a layout), like the clock.
 */
const KEY = 'hlm-ryuu-visual-tape';
/** The size from which an order is a sweep that keeps its label and its bright bar. */
export const SWEEP_USD = 250_000;
let on: boolean | null = null;

export function visualTape(): boolean {
  if (on === null) { try { on = localStorage.getItem(KEY) === '1'; } catch { on = false; } }
  return on && !switchedOff('vtape');   // the back office's Visual Tape switch
}

/** The panel's switch; `changed` repaints the tape. */
export function visualTapeRow(changed: () => void): HTMLElement {
  const row = switchRow('Visual tape', 'Each trade as a bar sized by its dollars, without the text: $250K+ sweeps stand out, with their amount.', visualTape(), v => {
    on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* storage unavailable */ }
    changed();
  });
  row.classList.add('ryuu-flag-vtape'); row.hidden = switchedOff('vtape');
  return row;
}

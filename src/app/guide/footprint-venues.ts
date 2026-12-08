import { selectRow } from '../ui.ts';
import { switchedOff } from './announce.ts';

/**
 * Ryuu Capital (sprint 5, directive 19 §2): the footprint's Aggregate / Per-Venue switch (Pro Clean Chart, Footprint settings). Per-Venue,
 * the default, splits each row's bar into the exchanges that traded it, with their marks; Aggregate draws one bar for all of them. What is
 * counted is the same either way (the Markets setting above it). Kept in this browser.
 */
const KEY = 'hlm-ryuu-fp-venues';
let split: boolean | null = null;

export function footprintPerVenue(): boolean {
  if (switchedOff('fpvenues')) return true;   // the back office's switch off: the footprint as it always was, Per-Venue
  if (split === null) { try { split = localStorage.getItem(KEY) !== 'aggregate'; } catch { split = true; } }
  return split;
}

/** The Footprint panel's row; `changed` redraws. */
export function footprintVenuesRow(changed: () => void): HTMLElement {
  const row = selectRow('Breakdown', 'Per-Venue splits each row\'s bar into the exchanges that traded it (Binance, Bybit, OKX…), with their marks; Aggregate draws one bar for all of them.',
    [['venue', 'Per-Venue'], ['aggregate', 'Aggregate']], footprintPerVenue() ? 'venue' : 'aggregate', v => {
      split = v !== 'aggregate'; try { localStorage.setItem(KEY, split ? 'venue' : 'aggregate'); } catch { /* storage unavailable */ }
      changed();
    });
  row.classList.add('ryuu-flag-fpvenues'); row.hidden = switchedOff('fpvenues');
  return row;
}

/**
 * Ryuu Capital (sprint 4 §2.3): the natural-language screener. Plain English in, the Confluence screener's filters out, worked out in the
 * browser (no AI call, nothing guessed): "Perps with OI up >5% in 1h, negative funding, near session low" → OI Δ ≥ 5, funding APR ≤ 0,
 * in the bottom 15% of the 24 h range. What it understood is said back, and what it did not is named, so nothing is applied silently.
 */

export interface ScreenFilters {
  chgMin?: number; chgMax?: number; spikeMin?: number; oiMin?: number; oiMax?: number; aprMin?: number; aprMax?: number; volMinM?: number;
  rangeMin?: number; rangeMax?: number;
}
export interface ScreenParse { filters: ScreenFilters; understood: string[]; unknown: string[] }

const NUM = String.raw`(-?\d+(?:\.\d+)?)`;
const num = (s: string | undefined, fallback: number): number => { const n = s === undefined ? NaN : Number(s); return Number.isFinite(n) ? n : fallback; };

/** Does the text read like a request for a screen (for Astraeus, which otherwise answers it as a question)? */
export function looksLikeScreen(text: string): boolean {
  const t = text.toLowerCase();
  return /\b(perps?|markets?|coins?|tokens?|pairs?|alts?)\b.*\b(with|where|that|having)\b/.test(t) || /^(screen|scan|filter|find|show( me)?|list)\b/.test(t.trim());
}

export function parseScreen(text: string): ScreenParse {
  const filters: ScreenFilters = {}, understood: string[] = [];
  const clauses = text.toLowerCase().replace(/[≥]/g, '>=').replace(/[≤]/g, '<=').split(/,|;|\band\b|\bplus\b|\bwith\b|\bwhere\b|\bthat\b/).map(s => s.trim()).filter(Boolean);
  const unknown: string[] = [];
  for (const c of clauses) {
    let hit = false;
    const pct = new RegExp(`${NUM}\\s*%`).exec(c)?.[1];
    // Open interest.
    if (/\b(oi|open interest)\b/.test(c)) {
      if (/\b(down|fall|falling|drop|dropping|declin|less|lower|shrink|unwind)/.test(c)) { const v = -Math.abs(num(pct, 2)); filters.oiMax = v; understood.push(`OI Δ ≤ ${v}% (last hour)`); }
      else { const v = Math.abs(num(pct, 2)); filters.oiMin = v; understood.push(`OI Δ ≥ ${v}% (last hour)`); }
      hit = true;
    } else if (/\bfunding\b|longs pay|shorts pay/.test(c)) {
      // Funding: the screener's filter is the yearly rate (APR %).
      if (/negative|shorts pay|below zero|< ?0|under zero/.test(c)) { filters.aprMax = 0; understood.push('Funding APR ≤ 0 (shorts pay)'); }
      else if (/positive|longs pay|above zero|> ?0/.test(c) && !pct) { filters.aprMin = 0; understood.push('Funding APR ≥ 0 (longs pay)'); }
      else if (/extreme|high|hot/.test(c) && !pct) { filters.aprMin = 50; understood.push('Funding APR ≥ 50%'); }
      else if (pct) {
        const v = num(pct, 0);
        if (/<|below|under|less|at most/.test(c)) { filters.aprMax = v; understood.push(`Funding APR ≤ ${v}%`); } else { filters.aprMin = v; understood.push(`Funding APR ≥ ${v}%`); }
      }
      hit = /negative|shorts pay|below zero|< ?0|under zero|positive|longs pay|above zero|> ?0|extreme|high|hot/.test(c) || !!pct;
    } else if (/(near|at|close to|by|around)\s+(the\s+)?(session|day'?s?|daily|24 ?h(our)?|today'?s?)?\s*lows?\b|bottom of (the )?range/.test(c)) {
      filters.rangeMax = 15; understood.push('Near the 24 h low (bottom 15% of the range)'); hit = true;
    } else if (/(near|at|close to|by|around)\s+(the\s+)?(session|day'?s?|daily|24 ?h(our)?|today'?s?)?\s*highs?\b|top of (the )?range|breaking out/.test(c)) {
      filters.rangeMin = 85; understood.push('Near the 24 h high (top 15% of the range)'); hit = true;
    } else if (/volume spike|vol ?\/ ?oi|busy|unusual volume/.test(c)) {
      const x = new RegExp(`${NUM}\\s*(x|×|times)`).exec(c)?.[1]; const v = num(x, 2); filters.spikeMin = v; understood.push(`Volume ÷ OI ≥ ${v}×`); hit = true;
    } else if (/volume|vol\b|traded|liquid/.test(c)) {
      const m = new RegExp(`\\$?\\s*${NUM}\\s*(m|mm|million|b|bn|billion|k)?`).exec(c);
      if (m) { const unit = m[2] ?? 'm', v = num(m[1], 1) * (/^b/.test(unit) ? 1000 : unit === 'k' ? 0.001 : 1); filters.volMinM = v; understood.push(`24 h volume ≥ $${v}M`); hit = true; }
    } else if (/\b(up|green|gain|gainers|pump|pumping|rally|rallying|rising)\b|\+\s*\d/.test(c) && !/\boi\b/.test(c)) {
      const v = Math.abs(num(pct, 3)); filters.chgMin = v; understood.push(`24 h change ≥ +${v}%`); hit = true;
    } else if (/\b(down|red|loss|losers|dump|dumping|drop|dropping|falling|bleeding)\b/.test(c)) {
      const v = -Math.abs(num(pct, 3)); filters.chgMax = v; understood.push(`24 h change ≤ ${v}%`); hit = true;
    } else if (/^(perps?|markets?|coins?|tokens?|show( me)?|find|list|screen|scan|all|in \d+ ?h|in the last (hour|1h)|1h)$/.test(c)) hit = true;   // filler words
    if (!hit) unknown.push(c);
  }
  return { filters, understood, unknown };
}

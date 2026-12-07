// Ryuu Capital (2026-12-07): reads a Farside Investors ETF flow table pasted by the owner in the back office (farside.co.uk/btc/, /eth/,
// /sol/). Farside agreed to the use of its data with a small credit ("Data: Farside Investors"), so every place that shows it keeps that
// credit. Nothing here fetches Farside: the owner copies the table in a browser and pastes it.
//
// A pasted table reads as: the column headers (fund tickers, then "Total"), a "Fee" row, then one row per trading day:
//   "04 Dec 2026  (528.4)  0.0  (10.5) ...  (535.7)"   (US$ millions; brackets are outflows; "-" is no figure yet)
// followed by Total / Average / Maximum / Minimum rows, which are skipped.

const MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const NUM = /^\(?-?[\d,]*\.?\d+\)?$/;
const TICKER = /^[A-Z][A-Z0-9]{1,5}$/;

/** A figure as a number (brackets are negative), null for "-", undefined when the token is not a figure. */
export function figure(t) {
  if (t === '-' || t === '–' || t === '—') return null;
  if (!NUM.test(t)) return undefined;
  const neg = t.startsWith('(') || t.startsWith('-');
  const v = Number(t.replace(/[(),\-]/g, ''));
  return Number.isFinite(v) ? (neg ? -v : v) : undefined;
}

/** The pasted text as { tickers, rows: [{ d: 'YYYY-MM-DD', total, funds: { TICKER: number|null } }] }, or { error }. */
export function parseFarside(text) {
  const tok = String(text || '').replace(/ /g, ' ').split(/\s+/).filter(Boolean);
  const isDate = (i) => /^\d{1,2}$/.test(tok[i]) && MONTHS[tok[i + 1]] && /^\d{4}$/.test(tok[i + 2]);
  const first = tok.findIndex((_, i) => isDate(i));
  if (first < 0) return { error: 'No dated rows found. Copy the whole table from the Farside page, from the fund names down to the last day.' };
  const tickers = [...new Set(tok.slice(0, first).filter((t) => TICKER.test(t) && t !== 'ETF' && t !== 'US'))];
  if (tickers.length < 2 || tickers.length > 40) return { error: 'The fund tickers (IBIT, FBTC, ...) were not found above the rows. Copy from the header row down.' };
  const n = tickers.length, rows = [];
  for (let i = first; i < tok.length; i++) {
    if (!isDate(i)) continue;
    const vals = [];
    let j = i + 3;
    // Stop at the next row's date: a day with fewer figures (a fund not yet launched) must not eat the next row's "24".
    while (vals.length < n + 1 && j < tok.length && !isDate(j)) { const v = figure(tok[j]); if (v === undefined) break; vals.push(v); j++; }
    if (vals.length !== n + 1) { i = j - 1; continue; }
    const d = `${tok[i + 2]}-${MONTHS[tok[i + 1]]}-${tok[i].padStart(2, '0')}`;
    const funds = Object.fromEntries(tickers.map((t, k) => [t, vals[k]]));
    rows.push({ d, total: vals[n], funds });
    i = j - 1;
  }
  if (!rows.length) return { error: `Found the funds (${tickers.join(', ')}) but no complete day rows. Copy the whole table.` };
  // The Total row under the days: Farside's all-time cumulative flow per fund and in all (US$ millions).
  let cumulative = null;
  const ti = tok.indexOf('Total', first);
  if (ti > 0) {
    const vals = [];
    for (let j = ti + 1; j < tok.length && vals.length < n + 1; j++) { const v = figure(tok[j]); if (v === undefined) break; vals.push(v); }
    if (vals.length === n + 1) cumulative = { total: vals[n], funds: Object.fromEntries(tickers.map((t, k) => [t, vals[k]])) };
  }
  return { tickers, rows, cumulative };
}

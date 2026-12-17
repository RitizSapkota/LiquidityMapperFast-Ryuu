/**
 * Ryuu Capital (Epic 4, 2026-12-15): a desk chat message as pieces to draw: plain text, @mentions and `[BTC · 15m]` chart chips. Everything a
 * member wrote stays text (drawn with textContent), so nothing in a message can become markup. Shared by the terminal's Chat tab and its tests.
 */
export type Piece = { kind: 'text'; text: string } | { kind: 'mention'; text: string; me: boolean } | { kind: 'chip'; coin: string; tf: string }
  | { kind: 'card'; coin: string; tf: string };

/** Timeframes a live chart card can show (the exchange's own candle sizes). */
export const CARD_TFS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w'] as const;

// 2026-12-17: `re BTC 5m` (re, then a ticker and a timeframe, any case; `rc` too, as first built) is a live chart card: a small chart of that coin and timeframe inside
// the message, the text around it kept.
const RE = /(@[\p{L}\p{N}._-]+(?: [0-9a-f]{4}\b)?)|\[([A-Z0-9]{2,12})(?: · ([0-9]{1,2}[smhdwM]))?\]|(?<![\p{L}\p{N}])[Rr][EeCc]\s+([A-Za-z0-9]{2,12})\s+([0-9]{1,2}[mhdwMH])(?![\p{L}\p{N}])/gu;

export function pieces(body: string, myName = ''): Piece[] {
  const out: Piece[] = [];
  let i = 0;
  for (const m of body.matchAll(RE)) {
    const at = m.index ?? 0;
    if (at > i) out.push({ kind: 'text', text: body.slice(i, at) });
    if (m[1]) out.push({ kind: 'mention', text: m[1], me: !!myName && m[1].toLowerCase() === `@${myName.toLowerCase()}` });
    else if (m[2]) out.push({ kind: 'chip', coin: m[2], tf: m[3] ?? '' });
    else {
      const tf = m[5]!.replace(/H$/, 'h').replace(/M$/, 'm'), card = (CARD_TFS as readonly string[]).includes(tf);
      out.push(card ? { kind: 'card', coin: m[4]!.toUpperCase(), tf } : { kind: 'text', text: m[0] });
    }
    i = at + m[0].length;
  }
  if (i < body.length) out.push({ kind: 'text', text: body.slice(i) });
  return out;
}

/** The live chart card for the chart in front of a member: `re BTC 15m` (1h when the timeframe has no card). */
export const cardFor = (coin: string, timeframe: string): string => `re ${coin.toUpperCase()} ${(CARD_TFS as readonly string[]).includes(timeframe) ? timeframe : '1h'}`;

/** The chip a member shares for the chart in front of them: `[BTC · 15m]`. */
export const chipFor = (coin: string, timeframe: string): string => `[${coin.toUpperCase()}${/^[0-9]{1,2}[smhdwM]$/.test(timeframe) ? ` · ${timeframe}` : ''}]`;

/** Whether a channel has messages this person has not read: its newest id against the last one they saw there. */
export const unread = (heads: Record<string, number>, read: Record<string, number>, ch: string): boolean => (heads[ch] ?? 0) > (read[ch] ?? 0);

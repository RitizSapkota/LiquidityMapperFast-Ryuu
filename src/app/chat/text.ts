/**
 * Ryuu Capital (Epic 4, 2026-12-15): a desk chat message as pieces to draw: plain text, @mentions and `[BTC · 15m]` chart chips. Everything a
 * member wrote stays text (drawn with textContent), so nothing in a message can become markup. Shared by the terminal's Chat tab and its tests.
 */
export type Piece = { kind: 'text'; text: string } | { kind: 'mention'; text: string; me: boolean } | { kind: 'chip'; coin: string; tf: string };

const RE = /(@[\p{L}\p{N}._-]+(?: [0-9a-f]{4}\b)?)|\[([A-Z0-9]{2,12})(?: · ([0-9]{1,2}[smhdwM]))?\]/gu;

export function pieces(body: string, myName = ''): Piece[] {
  const out: Piece[] = [];
  let i = 0;
  for (const m of body.matchAll(RE)) {
    const at = m.index ?? 0;
    if (at > i) out.push({ kind: 'text', text: body.slice(i, at) });
    if (m[1]) out.push({ kind: 'mention', text: m[1], me: !!myName && m[1].toLowerCase() === `@${myName.toLowerCase()}` });
    else out.push({ kind: 'chip', coin: m[2]!, tf: m[3] ?? '' });
    i = at + m[0].length;
  }
  if (i < body.length) out.push({ kind: 'text', text: body.slice(i) });
  return out;
}

/** The chip a member shares for the chart in front of them: `[BTC · 15m]`. */
export const chipFor = (coin: string, timeframe: string): string => `[${coin.toUpperCase()}${/^[0-9]{1,2}[smhdwM]$/.test(timeframe) ? ` · ${timeframe}` : ''}]`;

/** Whether a channel has messages this person has not read: its newest id against the last one they saw there. */
export const unread = (heads: Record<string, number>, read: Record<string, number>, ch: string): boolean => (heads[ch] ?? 0) > (read[ch] ?? 0);

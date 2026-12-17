/**
 * Ryuu Capital (2026-12-17): desk chat notifications, the rules shared by the terminal's Chat tab and its tests. The member area's /chat page
 * keeps the same keys in localStorage, so a channel muted or an alert shown in one is muted or shown in both.
 *   ryuu-chat-prefs    { muted: channel ids, sound: false by default, desktop: false until the member turns browser alerts on }
 *   ryuu-chat-alerted  the newest message id already shown as a pop-up (so two open tabs never alert twice)
 */
export interface Prefs { muted: string[]; sound: boolean; desktop: boolean }
export interface Alert { id: number; ch: string; name: string; body: string; kind: 'mention' | 'reply' }

export const PREFS_KEY = 'ryuu-chat-prefs', ALERTED_KEY = 'ryuu-chat-alerted';

/** Stored preferences, defaults filled in: nothing muted, no sound, no browser alerts. */
export function readPrefs(raw: string | null): Prefs {
  try {
    const o = JSON.parse(raw ?? '{}') as Partial<Prefs>;
    return { muted: Array.isArray(o.muted) ? o.muted.filter((x): x is string => typeof x === 'string').slice(0, 20) : [], sound: o.sound === true, desktop: o.desktop === true };
  } catch { return { muted: [], sound: false, desktop: false }; }
}

/** The `read=` query: the last message read in each channel. */
export const readQuery = (read: Record<string, number>): string => Object.entries(read).filter(([, id]) => id > 0).map(([ch, id]) => `${ch}:${id}`).join(',');

/** The number on the Chat button: unread in channels that are not muted, leaving out the channel already on screen. */
export function totalUnread(counts: Record<string, number>, prefs: Prefs, onScreen = ''): number {
  return Object.entries(counts).reduce((n, [ch, c]) => (ch === onScreen || prefs.muted.includes(ch) ? n : n + c), 0);
}

/** How a count shows on a badge: nothing for none, 99+ past 99. */
export const badgeText = (n: number): string => (n <= 0 ? '' : n > 99 ? '99+' : String(n));

/** The alerts still to show: newer than the last one shown, and not in the channel the member is reading now (it is on screen). */
export function freshAlerts(alerts: readonly Alert[], alerted: number, onScreen = ''): Alert[] {
  return alerts.filter(a => a.id > alerted && a.ch !== onScreen);
}

/** First visit: every channel's newest message counts as read, so a new member does not open on hundreds of old messages. */
export function baseline(read: Record<string, number>, heads: Record<string, number>): Record<string, number> {
  return Object.keys(read).length ? read : { ...heads };
}

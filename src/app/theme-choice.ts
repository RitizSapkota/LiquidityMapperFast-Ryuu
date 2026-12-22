/**
 * Ryuu (2026-12-22, owner: Wall St for everyone once, then each person's own next choice): the theme, whether it was picked, the light-or-dark
 * key's two themes and when it was last chosen, under a key of its own.
 *
 * No key means a browser from before that day, or a new one: it opens in Wall St, and the key is written with `themeAt` 0 (nothing chosen since),
 * so the reset happens once. The settings (`hlm-app-v2`) still write the theme down, but it is not read back from there: a page left open from
 * before, a chart copy from the account and an older browser all write the settings whole, the old theme with them, and none of them knows this
 * key. Of two choices, on two devices or in two tabs, the later one counts (`themeAt`). A change of the default later must leave a choice with
 * `themeAt` above 0 as it is.
 */
export const THEME_CHOICE_KEY = 'hlm-theme-choice';
export interface ThemeChoice { theme: string; themePicked: boolean; themeSlots: { light: string; dark: string }; themeAt: number }

const time = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

/** What this browser keeps (or `text`, the key's value read elsewhere), or null before its reset. The names are checked where they are used (store.ts, plus/page.ts). */
export function readThemeChoice(text?: string | null): (Omit<ThemeChoice, 'themeSlots'> & { themeSlots: Partial<ThemeChoice['themeSlots']> }) | null {
  try {
    const v = JSON.parse((text === undefined ? window.localStorage.getItem(THEME_CHOICE_KEY) : text) ?? 'null') as Partial<ThemeChoice> | null;
    if (!v || typeof v !== 'object' || typeof v.theme !== 'string') return null;
    const themeAt = time(v.themeAt), slots = v.themeSlots as { light?: unknown; dark?: unknown } | null | undefined, name = (x: unknown): string | undefined => typeof x === 'string' ? x : undefined;
    if (themeAt === null) return null;
    return { theme: v.theme, themePicked: v.themePicked === true, themeSlots: { light: name(slots?.light), dark: name(slots?.dark) }, themeAt };
  } catch { return null; }
}
export function saveThemeChoice({ theme, themePicked, themeSlots, themeAt }: ThemeChoice): void {
  try { window.localStorage.setItem(THEME_CHOICE_KEY, JSON.stringify({ theme, themePicked, themeSlots, themeAt })); } catch { /* storage unavailable */ }
}

/** A theme as the account keeps it. `themeAt` is missing in a copy written before the reset: such a theme is never taken. */
export interface SavedTheme { theme?: unknown; themeAt?: unknown }
/** The account's theme where it was chosen later than this browser's (`ours`), or null. A clock ahead of this one counts as now. */
export function laterTheme(saved: SavedTheme | null | undefined, ours: number, now: number): { theme: string; themeAt: number } | null {
  const at = time(saved?.themeAt);
  if (at === null || typeof saved?.theme !== 'string' || !(at > ours)) return null;
  return { theme: saved.theme, themeAt: Math.min(at, Math.max(now, ours + 1)) };
}

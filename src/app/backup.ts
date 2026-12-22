import { SEEN_KEY } from './news/news.ts';
import { notifyKey } from './notify/settings.ts';
import { BAR_USAGE_KEY } from './bar/usage.ts';
import { wholeStorage } from './ryuu-extras.ts';
import { THEME_CHOICE_KEY, readThemeChoice } from './theme-choice.ts';

/**
 * A backup: everything this page keeps in this browser's storage, in one file a person can keep or carry to another browser or computer:
 * the settings, the saved layouts, the scripts, the drawings, their own themes, the coin and the venues, the Chart tabs, the workspaces, the
 * watchlist and the pen (every key `ownKey` lets through: the page's own `hlm-…` and `lmf.…` keys and the `ryuu-…` ones on a list, never the
 * cached coin list, a Plus key (`lmf.plus*`) or the page's own marks). Not the recorded
 * market history, which lives in IndexedDB and is rebuilt as the page runs, and never the Plus database (`plus/plus-db.ts`: the seed, the
 * membership and the payments belong to this browser).
 *
 * Restoring replaces what the page keeps, all or none, and never mixes a backup into a running page: the backup is left in `sessionStorage`
 * and the page reloads; `takeRestore`, the first thing boot.ts runs, writes it before anything reads storage, so no part of the page that is
 * still open can write its own state back over it. Each key's own reader checks what it reads as it always does, so a backup from anywhere
 * is read like a saved page.
 */

/**
 * A Plus key (`lmf.plus` and every `lmf.plus.…`: the membership, its generation, the marker of the Plus database, payment records): it belongs
 * to this browser and never travels in a backup (the checkout recovery, 2026-11-20).
 */
export const plusKey = (key: string): boolean => key === 'lmf.plus' || key.startsWith('lmf.plus.');
/**
 * The `ryuu-…` keys a backup holds (review 2026-12-21: it said everything and left these out). Each was read before it was put here: choices and
 * drawings only. A new key travels only once it is added. Left out on purpose: the chat's (`ryuu-chat-*`), the visit's consent and id
 * (`ryuu-consent`, `ryuu-vid`), the account copies' marks (`ryuu-ws-sync-at`, `ryuu-charts-sync-at`), the account size typed in the risk
 * calculator, the hidden-numbers switch, the open interest readings (`ryuu-oi-snaps-*`, market data), what was seen or dismissed here, and the copies kept before a change (`ryuu-ws-before-v1`: a restore
 * leaves this browser's as they are).
 */
export const RYUU_KEYS: readonly string[] = [
  'ryuu-ws-tabs-v1', 'ryuu-ws-named-v1',                                                             // the open tabs and layout; the named workspaces
  'ryuu-watchlist', 'ryuu-watchlist-view', 'ryuu-watchlist-open', 'ryuu-watchlist-pin',              // the starred coins, how the list is shown
  'ryuu-pen-v1', 'ryuu-draw-favs-v1',                                                                // pen strokes; a phone's favourite drawing tools
  'ryuu-chart-look-v1', 'ryuu-keystrip', 'ryuu-heat-default', 'ryuu-xstrip-open', 'ryuu-price-align', 'ryuu-committed', 'ryuu-link-off',   // how the chart is shown
  'ryuu-gex-v1', 'ryuu-signals-v1', 'ryuu-chartnews-v1', 'ryuu-wbubbles-v1', 'ryuu-cc-cohorts-v1',   // layers on or off
  'ryuu-desk-venue', 'ryuu-screener-v1',                                                             // the Screener's exchange and rules
  'ryuu-phone-clean-v1',                                                                             // the phone's first-visit clean-up was done: not done again over a restore
];
/** The mark that a Chart tab's older settings were cleared once: with it, a restored tab is not cleared as it opens (ryuu-extras.ts). */
const CHART_MARK = 'ryuu-reset-2026-12-15';
/** One of a Chart tab's own keys (`ryuu-c2:…`, `ryuu-c2@<tab>:…`): the page's `hlm-…` settings and drawings, its coin, or the mark above. */
function chartKey(key: string): boolean {
  const rest = /^ryuu-c2(?:@[A-Za-z0-9-]{1,40})?:(.+)$/.exec(key)?.[1];
  return rest !== undefined && (rest === CHART_MARK || rest === 'lmf.coin' || rest === 'lmf.coin.saved' || (rest.startsWith('hlm-') && backedKey(rest)));
}
/** One of Ryuu's keys above: what a backup from before 2026-12-21 does not hold, and so leaves as it is. */
const ryuuKey = (key: string): boolean => RYUU_KEYS.includes(key) || chartKey(key);
/**
 * One of the page's own keys (`hlm-…`, `lmf.…`, Ryuu's), never the cached coin list, a Plus key, Notify's (notify/settings.ts: a bot's token, a
 * webhook's address and an ntfy topic, which let whoever holds a backup file send messages to that phone), the stale-build marks or the mark
 * the old address's hand-over left in the browsers that took one (`hlm-handover-v1`; the hand-over ended with that address on 2026-11-21).
 */
export function ownKey(key: string): boolean {
  if (ryuuKey(key)) return true;
  if (!/^(?:hlm-[a-z0-9][a-z0-9:._-]{0,79}|lmf\.[a-z0-9][a-z0-9._-]{0,79})$/.test(key)) return false;
  return key !== 'lmf.coins' && !plusKey(key) && !notifyKey(key) && key !== 'hlm-stale' && key !== 'hlm-stale-reload' && key !== 'hlm-handover-v1';
}

export const BACKUP_FORMAT = 'ryuu-backup', BACKUP_VERSION = 1;
/** The marker of the backups made before 2026-12-21, still read: they hold none of Ryuu's keys, so a restore of one leaves those as they are. */
export const OLD_BACKUP_FORMAT = 'liquiditymapperfast-backup';
/** The tab and layout a window shows (this window's sessionStorage, guide/workspace-tabs.ts): let go at a restore, which brings its own. */
export const WS_VIEW_KEY = 'ryuu-ws-view';
/** When this browser and the account were last the same (guide/workspace-sync.ts, guide/chart-sync.ts). */
const SYNC_MARKS = ['ryuu-ws-sync-at', 'ryuu-charts-sync-at'] as const;
/** Where a restore waits for the reload (this tab only), and where the reloaded page finds how it went. */
export const PENDING_KEY = 'hlm-restore-pending', RESULT_KEY = 'hlm-restore-result';
/** A browser lets a site keep about 5 MB; a file far larger is something else. */
export const MAX_BACKUP_CHARS = 6_000_000;
/** Set when a restore was written (its time): another tab of the page holds the setup from before and must not write it back (main.ts). */
export const RESTORED_KEY = 'hlm-restored-at';
/**
 * Keys that belong to this browser and never travel: when this browser opened each coin's recordings, by which it deletes the old ones
 * (coin.ts `keepCoinRecordings`; another browser's dates would delete recordings made here), whether the person's AI
 * may use the membership of this one (ai-connect/member.ts), which entries of What's new were seen in it (news/seen.ts), and the restore's
 * own mark.
 */
const LOCAL_ONLY: readonly string[] = ['lmf.coins.opened', 'lmf.ai.member', 'lmf.heal', 'hlm-boot-surface', BAR_USAGE_KEY, SEEN_KEY, RESTORED_KEY];
/** A key a backup holds and a restore replaces: one of the page's own (`ownKey`) that is not this browser's alone. */
export const backedKey = (key: string): boolean => ownKey(key) && !LOCAL_ONLY.includes(key);

type Readable = Pick<Storage, 'length' | 'key' | 'getItem'>;
type Writable = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

/** The page's own keys in `storage`, with their values. */
export function collectItems(storage: Readable): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === null || !backedKey(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) out[key] = value;
  }
  return out;
}

/** The backup file: a marker, a version, when it was made and the items. */
export function backupFile(items: Readonly<Record<string, string>>, now: number): string {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, savedAt: now, items }, null, 1);
}

/** The other files the page writes, by their marker: told apart from a backup so the person can be sent to where they are read. */
const OTHER_FILES: Readonly<Record<string, 'layouts' | 'themes' | 'scripts'>> = {
  'ryuu-layouts': 'layouts', 'ryuu-themes': 'themes', 'ryuu-scripts': 'scripts',
  // Files from before 2026-12-21.
  'liquiditymapperfast-layouts': 'layouts', 'liquiditymapperfast-themes': 'themes', 'liquiditymapperfast-scripts': 'scripts',
};

export type BackupRead =
  | { items: Record<string, string>; savedAt: number; old?: true }
  | { error: 'not-backup' | 'newer' | 'empty' | 'too-large' }
  | { error: 'other'; kind: 'layouts' | 'themes' | 'scripts' };

/** The items in a backup file, or why it is not one. Every key must be one of the page's own and every value text, or nothing is read. */
export function readBackup(text: string): BackupRead {
  if (text.length > MAX_BACKUP_CHARS) return { error: 'too-large' };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: 'not-backup' }; }
  if (!raw || typeof raw !== 'object') return { error: 'not-backup' };
  const r = raw as { format?: unknown; version?: unknown; savedAt?: unknown; items?: unknown };
  if (typeof r.format === 'string' && Object.hasOwn(OTHER_FILES, r.format)) return { error: 'other', kind: OTHER_FILES[r.format]! };
  const old = r.format === OLD_BACKUP_FORMAT;
  if (r.format !== BACKUP_FORMAT && !old) return { error: 'not-backup' };
  if (typeof r.version !== 'number' || r.version > BACKUP_VERSION) return { error: 'newer' };
  if (!r.items || typeof r.items !== 'object' || Array.isArray(r.items)) return { error: 'not-backup' };
  const items: Record<string, string> = {};
  for (const [key, value] of Object.entries(r.items)) {
    // A Plus key never travels; a backup made before 2026-11-20 may hold `lmf.plus.gen`, and is read without it rather than refused.
    if (plusKey(key) && typeof value === 'string') continue;
    // Nor does Notify's (a file made by hand may hold it): read without it, and this browser's own stays as it is.
    if (notifyKey(key) && typeof value === 'string') continue;
    if (!ownKey(key) || typeof value !== 'string') return { error: 'not-backup' };
    // This browser's own bookkeeping in a file from another one is left out, never written.
    if (!backedKey(key)) continue;
    items[key] = value;
  }
  if (!Object.keys(items).length) return { error: 'empty' };
  const savedAt = typeof r.savedAt === 'number' && r.savedAt > 0 && r.savedAt < 32_503_680_000_000 ? r.savedAt : 0;
  return old ? { items, savedAt, old } : { items, savedAt };
}

/**
 * The page's keys in `storage` made exactly `items`: those it does not name are removed. All or none: when the browser refuses a write (full),
 * every key is put back as it was and false comes back. `old`: a backup that could not hold Ryuu's keys (`RYUU_KEYS`, the Chart tabs'), so the
 * ones here stay.
 */
export function replaceAll(storage: Writable, items: Readonly<Record<string, string>>, old = false): boolean {
  const mine = (): Record<string, string> => Object.fromEntries(Object.entries(collectItems(storage)).filter(([key]) => !old || !ryuuKey(key)));
  const before = mine();
  try {
    for (const key of Object.keys(before)) storage.removeItem(key);
    for (const [key, value] of Object.entries(items)) storage.setItem(key, value);
    return true;
  } catch {
    try {
      for (const key of Object.keys(mine())) storage.removeItem(key);
      for (const [key, value] of Object.entries(before)) storage.setItem(key, value);
    } catch { /* storage unavailable: nothing more to put back */ }
    return false;
  }
}

/**
 * Leave a restore for the reload; false when this tab's storage would not hold it (then `replaceAll` is the way, written now). The items are
 * read again from the file's text by `takeRestore`, so what waits is checked twice.
 */
export function queueRestore(session: Pick<Storage, 'setItem'>, text: string): boolean {
  try { session.setItem(PENDING_KEY, text); return true; } catch { return false; }
}

/**
 * At the page's start: a restore left for this load is written (`replaceAll`) and taken away, and how it went is left for the page to say
 * (`restoreResult`). Whether one was written.
 */
export function takeRestore(local: Writable | null = whole(), session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = safe('sessionStorage')): boolean {
  if (!local || !session) return false;
  let text: string | null = null;
  try { text = session.getItem(PENDING_KEY); session.removeItem(PENDING_KEY); } catch { return false; }
  if (text === null) return false;
  const read = readBackup(text);
  if (!('items' in read)) { try { session.setItem(RESULT_KEY, 'failed'); } catch { /* the page then says nothing */ } return false; }
  // Other tabs of the page hear of it first (`storage` events come in the order of the writes): they stop writing before they see any key change,
  // or one reacting to a key the restore removed (a theme of one's own gone) would write its settings back over the restore (main.ts).
  try { local.setItem(RESTORED_KEY, String(Date.now())); } catch { /* storage full: the replacement below says so */ }
  const theme = local.getItem(THEME_CHOICE_KEY), ok = replaceAll(local, read.items, read.old);
  if (ok) {
    // The theme (theme-choice.ts): a backup's counts as chosen now, or the account's would replace it; one from before the key leaves the theme here.
    try { const t = readThemeChoice(local.getItem(THEME_CHOICE_KEY)); if (t?.themeAt) local.setItem(THEME_CHOICE_KEY, JSON.stringify({ ...t, themeAt: Date.now() })); else if (!t && theme !== null) local.setItem(THEME_CHOICE_KEY, theme); } catch { /* storage full */ }
    // The restore is newer than the account's copy: without this, a browser new to the account put the account's over it as the page opened.
    for (const key of SYNC_MARKS) if (!read.old || key !== 'ryuu-ws-sync-at') try { local.setItem(key, String(Date.now())); } catch { /* storage full */ }
    try { session.removeItem(WS_VIEW_KEY); } catch { /* storage off */ }
  }
  try { session.setItem(RESULT_KEY, ok ? 'ok' : 'failed'); } catch { /* the page then says nothing */ }
  return ok;
}
/** How a restore at this page's start went, once (null: there was none). */
export function restoreResult(session: Pick<Storage, 'getItem' | 'removeItem'> | null = safe('sessionStorage')): 'ok' | 'failed' | null {
  try { const v = session?.getItem(RESULT_KEY) ?? null; session?.removeItem(RESULT_KEY); return v === 'ok' || v === 'failed' ? v : null; } catch { return null; }
}

/** This browser's storage by its real key names, on a Chart tab too. */
function whole(): Writable | null { try { return typeof window === 'undefined' ? null : wholeStorage(); } catch { return null; } }
function safe(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try { return typeof window === 'undefined' ? null : window[name]; } catch { return null; }
}

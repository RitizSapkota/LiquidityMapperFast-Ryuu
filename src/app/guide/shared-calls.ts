import { EMBEDDED } from '../ryuu-extras.ts';

/**
 * One reader for each of the site's own answers that several parts of the terminal ask for (2026-12-21). The news panel, the breaking bar, the
 * chart's headlines and the Pulse each polled `/api/news` on a clock of their own, and every Chart tab, a page inside this one, did it all
 * again. Now each part still asks when it likes, and an answer younger than `maxAgeMs`, or one on its way, is handed out again. A Chart tab
 * reads through the page it stands in, so a second and a third chart add no calls.
 */
export type Shared = (path: string, maxAgeMs: number) => Promise<unknown>;

/** A reader that keeps each path's last good answer (exported for the tests). A failed call is told to whoever waits for it and not kept. */
export function sharedReader(get: (path: string) => Promise<unknown>, now: () => number = Date.now): Shared {
  const held = new Map<string, { at: number; answer: Promise<unknown> }>();
  return (path, maxAgeMs) => {
    const h = held.get(path);
    if (h && now() - h.at < maxAgeMs) return h.answer;
    const next = { at: now(), answer: get(path) };
    held.set(path, next);
    next.answer.catch(() => { if (held.get(path) === next) held.delete(path); });
    return next.answer;
  };
}

type Host = Window & { ryuuShared?: Shared };
const own = sharedReader(async path => {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
});
if (typeof window !== 'undefined') (window as Host).ryuuShared = own;

function reader(): Shared {
  if (EMBEDDED) { try { const up = (window.parent as Host).ryuuShared; if (up) return up; } catch { /* another site's page: this one's own */ } }
  return own;
}

/** The news feed, at most one call every 50 seconds however many parts read it. */
export const newsFeed = <T>(): Promise<T> => reader()('/api/news', 50_000) as Promise<T>;
/** The site's switches and announcement, at most one call every 50 seconds. */
export const siteAnswer = <T>(): Promise<T> => reader()('/api/site', 50_000) as Promise<T>;

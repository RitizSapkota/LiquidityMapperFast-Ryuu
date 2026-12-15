/**
 * Breaking news (Ryuu, 2026-12-15, owner): the newest high-impact story of the live news feed (/api/news: publishers' own feeds, the
 * Fed, the SEC, exchanges' announcements), in a slim strip over the foot of the chart for 20 minutes after it was published. Its link
 * opens the story; × puts that story away (remembered in this browser). Members only; Office switch `breaking`.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { switchedOff } from './announce.ts';
import type { NewsItem } from './news.ts';

const SEEN = 'ryuu-breaking-seen', FRESH_MS = 20 * 60_000, POLL_MS = 60_000;

/** The story to show: the newest high-impact one published within `fresh` ms of `now` that was not put away (exported for the tests). */
export function breakingStory(items: readonly NewsItem[], now: number, seen: ReadonlySet<string>, fresh = FRESH_MS): NewsItem | null {
  let best: NewsItem | null = null, bestT = -Infinity;
  for (const i of items) {
    const at = Date.parse(i.publishedAt);
    if (i.impact !== 'HIGH' || seen.has(i.id) || !(at <= now + 60_000) || now - at > fresh) continue;
    if (at > bestT) { best = i; bestT = at; }
  }
  return best;
}

function readSeen(): string[] { try { const v = JSON.parse(localStorage.getItem(SEEN) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } }

export function mountBreaking(): void {
  if (document.querySelector('.brk-bar')) return;
  const title = el('a', { class: 'brk-title', target: '_blank', rel: 'noopener noreferrer' });
  const meta = el('span', { class: 'brk-meta' });
  const close = el('button', { type: 'button', class: 'brk-close', textContent: '×', ariaLabel: t('Put this story away') });
  const bar = el('div', { class: 'brk-bar', role: 'status' }, el('b', { class: 'brk-tag', textContent: t('Breaking') }), title, meta, close);
  bar.hidden = true;
  document.body.append(bar);
  let items: NewsItem[] = [], shown: NewsItem | null = null;
  const paint = (): void => {
    const story = switchedOff('breaking') ? null : breakingStory(items, Date.now(), new Set(readSeen()));
    shown = story; bar.hidden = !story;
    if (!story) return;
    if (title.textContent !== story.title) { title.textContent = story.title; title.href = story.url; }
    meta.textContent = `${story.source} · ${t('{n} min ago', { n: Math.max(0, Math.round((Date.now() - Date.parse(story.publishedAt)) / 60_000)) })}`;
  };
  close.onclick = () => { if (!shown) return; try { localStorage.setItem(SEEN, JSON.stringify([shown.id, ...readSeen()].slice(0, 200))); } catch { /* storage off */ } paint(); };
  const poll = async (): Promise<void> => {
    if (document.hidden) return;
    try { const feed = await (await fetch('/api/news', { cache: 'no-store' })).json() as { items?: NewsItem[] }; if (Array.isArray(feed.items)) items = feed.items; } catch { /* the feed is down: what is shown stays */ }
    paint();
  };
  void poll();
  setInterval(() => void poll(), POLL_MS);
  setInterval(paint, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });
}

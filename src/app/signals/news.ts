/**
 * News on the chart (Ryuu, 2026-12-15, owner): the stories of the live news feed (/api/news: publishers' own feeds, the Fed, the SEC,
 * exchanges' announcements) that concern the coin on the chart, or are macro, regulation or high impact, marked at the time they were
 * published, the latest few written at the chart's top right as they come. Read while it is on (one feed for every part, guide/shared-calls.ts); per browser.
 */
import type { NewsItem } from '../guide/news.ts';
import { newsFeed } from '../guide/shared-calls.ts';

const KEY = 'ryuu-chartnews-v1', POLL_MS = 30_000;
export interface ChartNews { t: number; title: string; source: string; impact: NewsItem['impact']; category: NewsItem['category']; symbols: string[]; url: string }

// Ryuu (2026-12-15, owner): on unless the member turned it off.
let on = ((): boolean => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
let items: ChartNews[] = [];
let timer = 0;

export const chartNewsOn = (): boolean => on;
export function setChartNews(next: boolean): void {
  on = next;
  try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* storage off */ }
  start();
  dispatchEvent(new Event('ryuu-heat'));
}

async function poll(): Promise<void> {
  if (!on || document.hidden) return;
  try {
    const feed = await newsFeed<{ items?: NewsItem[] }>();
    if (!Array.isArray(feed.items)) return;
    items = feed.items.map(i => ({ t: Date.parse(i.publishedAt), title: i.title, source: i.source, impact: i.impact, category: i.category, symbols: i.symbols ?? [], url: i.url }))
      .filter(i => Number.isFinite(i.t)).sort((a, b) => a.t - b.t);
    dispatchEvent(new Event('ryuu-heat'));
  } catch { /* the feed is down: the marks already drawn stay */ }
}

function start(): void {
  if (on && !timer) { void poll(); timer = window.setInterval(() => void poll(), POLL_MS); }
  if (!on && timer) { clearInterval(timer); timer = 0; }
}
if (typeof window !== 'undefined') { start(); document.addEventListener('visibilitychange', () => { if (!document.hidden && on) void poll(); }); }

/** The stories that concern `coin`: about it, or macro, regulation, or high impact. */
export function newsFor(coin: string, list: readonly ChartNews[] = items): ChartNews[] {
  return list.filter(i => i.symbols.includes(coin) || i.category === 'MACRO' || i.category === 'REGULATION' || i.impact === 'HIGH');
}

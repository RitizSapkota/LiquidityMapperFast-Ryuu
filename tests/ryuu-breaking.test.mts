import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakingStory } from '../src/app/guide/breaking.ts';

const at = (min: number, now: number): string => new Date(now - min * 60_000).toISOString();
const story = (id: string, min: number, impact: 'HIGH' | 'MEDIUM', now: number) => ({ id, title: id, summary: '', source: 's', sourceId: 's', url: 'https://example.com', publishedAt: at(min, now), ingestedAt: at(min, now), symbols: [], category: 'MACRO' as const, impact });

test('breaking news: the newest high-impact story of the last 20 minutes, not one put away', () => {
  const now = Date.parse('2026-12-15T18:00:00Z');
  const list = [story('old', 30, 'HIGH', now), story('mid', 10, 'MEDIUM', now), story('a', 12, 'HIGH', now), story('b', 4, 'HIGH', now)];
  assert.equal(breakingStory(list, now, new Set())?.id, 'b');
  assert.equal(breakingStory(list, now, new Set(['b']))?.id, 'a');
  assert.equal(breakingStory(list, now, new Set(['a', 'b'])), null);
  assert.equal(breakingStory([story('old', 30, 'HIGH', now)], now, new Set()), null);
});

// Ryuu (2026-12-10): the volume profile's Yearly period (traded/sessions.ts `yearWindows`, traded/levels.ts, traded/settings.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearWindows } from '../src/app/traded/sessions.ts';
import { candleBarMs, periodWindows, windowKind, windowLabel } from '../src/app/traded/levels.ts';
import { linesSource, mostCount, recordedCount } from '../src/app/traded/settings.ts';

test('years start at midnight on 1 January in the zone', () => {
  const w = yearWindows('UTC', Date.UTC(2025, 5, 1), Date.UTC(2026, 11, 10));
  assert.deepEqual(w.map(x => [x.from, x.to]), [[Date.UTC(2025, 0, 1), Date.UTC(2026, 0, 1)], [Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)]]);
  const ny = yearWindows('America/New_York', Date.UTC(2026, 5, 1), Date.UTC(2026, 6, 1));
  assert.equal(ny[0]!.from, Date.UTC(2026, 0, 1, 5));                         // EST is UTC-5 on 1 January
  const tokyo = yearWindows('Asia/Tokyo', Date.UTC(2026, 5, 1), Date.UTC(2026, 6, 1));
  assert.equal(windowLabel(tokyo[0]!, String, 'Week'), '2026');               // starts on 31 Dec UTC, still labelled 2026
});

test('a year is a kind of its own, from hourly candles, never from the recording', () => {
  const [w] = periodWindows({ period: 'year', zone: 'utc', sessions: [] }, 'utc', Date.UTC(2026, 3, 1), Date.UTC(2026, 3, 2));
  assert.equal(windowKind(w!), 'year');
  assert.equal(candleBarMs({ period: 'year', sessions: [] }), 3_600_000);
  assert.equal(linesSource({ period: 'year', source: 'recorded' }), 'candles');
  assert.equal(recordedCount('year', 30 * 86_400_000), 0);
  assert.equal(mostCount({ period: 'year' }), 2);
});

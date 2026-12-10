// Ryuu (2026-12-10): 3-day and weekly candles start where the exchanges start them (Binance: 3-day on 2026-12-07 and 12-10, weeks on Mondays).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIMEFRAMES, aggregateCandles, barCeil, barStart, tfPhase } from '../src/shared/series.ts';

const DAY = 86_400_000, W = 7 * DAY, D3 = 3 * DAY;

test('existing timeframes keep the plain grid', () => {
  for (const tf of ['1m', '5m', '15m', '30m', '1h', '4h', '1d']) {
    const ms = TIMEFRAMES[tf]!;
    assert.equal(tfPhase(ms), 0);
    for (const t of [0, 1, 1_796_892_097_893, 1_796_860_800_000]) {
      assert.equal(barStart(t, ms), Math.floor(t / ms) * ms);
      assert.equal(barCeil(t, ms), Math.ceil(t / ms) * ms);
    }
  }
});

test('3-day and weekly candles match Binance starts', () => {
  assert.equal(TIMEFRAMES['3d'], D3); assert.equal(TIMEFRAMES['1w'], W);
  // Binance BTCUSDT 3d opens 2026-12-07 and 2026-12-10 00:00 UTC; 1w opens Mondays 2026-11-30 and 12-07.
  assert.equal(barStart(1_796_860_800_000 + 5 * 3_600_000, D3), 1_796_860_800_000);
  assert.equal(barStart(1_796_860_800_000 - 1, D3), 1_796_601_600_000);
  assert.equal(barStart(1_796_601_600_000 + 6 * DAY + 1, W), 1_796_601_600_000);
  assert.equal(new Date(barStart(Date.UTC(2026, 11, 10, 9), W)).getUTCDay(), 1);
  assert.equal(barCeil(1_796_601_600_000 + 1, W), 1_796_601_600_000 + W);
  assert.equal(barCeil(1_796_601_600_000, W), 1_796_601_600_000);
});

test('daily rows aggregate into Monday weeks', () => {
  const mon = Date.UTC(2026, 10, 30);
  const rows = Array.from({ length: 14 }, (_, i) => ({ start: mon + i * DAY, open: 100 + i, high: 110 + i, low: 90 + i, close: 101 + i, volume: 1 }));
  const weeks = aggregateCandles(rows, W);
  assert.equal(weeks.length, 2);
  assert.deepEqual(weeks.map(c => [c[0], c[1], c[4], c[5]]), [[mon, 100, 107, 7], [mon + W, 107, 114, 7]]);
});

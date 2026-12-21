import test from 'node:test';
import assert from 'node:assert/strict';
import { readCandle, readCached, readLines } from '../src/app/footprint/read.ts';
import { FOOTPRINT_DEFAULTS, FOOTPRINT_STYLES, readFootprint } from '../src/app/footprint/settings.ts';
import { CHART_TYPES, chartTypeName } from '../src/app/chart-type.ts';
import type { Bar, Row } from '../src/app/footprint/types.ts';

const T = Date.UTC(2026, 11, 18, 12);
const barOf = (rows: Row[], stats?: Bar['stats']): Bar => ({ t: T, rows, buyUsd: rows.reduce((s, r) => s + r[1], 0), sellUsd: rows.reduce((s, r) => s + r[2], 0), ...(stats ? { stats } : {}) });
const sides = (r: ReturnType<typeof readCandle>): string[] => r.reads.map(x => `${x.side}:${x.tag ?? ''}`);

test('absorption at the low: heavy selling in the bottom rows, close in the upper half', () => {
  // Rows 100..108 step 1: the bottom two rows hold most of the selling, yet the candle closes at 107.5 of 100..109.
  const rows: Row[] = [[100, 10, 300], [101, 20, 200], [102, 60, 40], [103, 70, 50], [104, 80, 60], [105, 90, 60], [106, 80, 50], [107, 60, 40], [108, 30, 20]];
  const read = readCandle(barOf(rows), 1, [], { open: 103, high: 109, low: 100, close: 107.5 });
  assert.ok(sides(read).includes('buy:Absorption'), sides(read).join());
});

test('absorption at the high is the mirror', () => {
  const rows: Row[] = [[100, 20, 30], [101, 40, 60], [102, 50, 80], [103, 50, 90], [104, 60, 80], [105, 60, 70], [106, 50, 60], [107, 200, 20], [108, 300, 10]];
  const read = readCandle(barOf(rows), 1, [], { open: 106, high: 109, low: 100, close: 101.5 });
  assert.ok(sides(read).includes('sell:Absorption'), sides(read).join());
});

test('stacked zones are named on their side; divergence reads against the candle', () => {
  const rows: Row[] = [[100, 50, 50], [101, 50, 50], [102, 50, 50], [103, 50, 50]];
  const stacked = readCandle(barOf(rows), 1, [{ side: 'buy', low: 101, high: 104 }]);
  assert.deepEqual(stacked.reads.filter(r => r.tag === 'Stacked').map(r => r.side), ['buy']);
  // A rise (open 100.5, close 103.5) on 30% net selling.
  const div = readCandle(barOf([[100, 40, 50], [101, 30, 60], [102, 30, 60], [103, 30, 60]]), 1, [], { open: 100.5, high: 104, low: 100, close: 103.5 });
  assert.ok(sides(div).includes('sell:Divergence'), sides(div).join());
});

test('large orders: the biggest size buckets mostly one side', () => {
  const rows: Row[] = [[100, 400, 100], [101, 400, 100]];
  const big = readCandle(barOf(rows, { buyN: 10, sellN: 10, buy: [10, 10, 10, 10, 10, 200, 200, 300], sell: [10, 10, 10, 10, 10, 50, 50, 50] }), 1, []);
  assert.ok(sides(big).includes('buy:Large buys'), sides(big).join());
});

test('nothing to read in an empty or one-row candle; each read keeps its own side, with no total', () => {
  assert.deepEqual(readCandle(barOf([]), 1, []), { reads: [] });
  assert.deepEqual(readCandle(barOf([[100, 5, 5]]), 1, []), { reads: [] });
  assert.deepEqual(readLines({ reads: [] }), []);
  const lines = readLines(readCandle(barOf([[100, 0, 0], [100.5, 50, 50], [101, 50, 50], [101.5, 50, 50]]), 0.5, [{ side: 'sell', low: 100.5, high: 102 }]));
  assert.ok(lines.some(l => l.color === 'sell' && l.text.startsWith('▼ Stacked')));
  assert.ok(!lines.some(l => /leans|mixed/.test(l.text)), 'the reads are not added up into a side');
  assert.match(lines[lines.length - 1]!.text, /Not financial advice/);
});

test('the read is held per bar until its inputs change', () => {
  const bar = barOf([[100, 10, 20], [101, 30, 40]]);
  const a = readCached(bar, 1, []), b = readCached(bar, 1, []);
  assert.equal(a, b);
  assert.notEqual(readCached(bar, 1, [{ side: 'buy', low: 100, high: 102 }]), a);
});

test('the footprint chart type and its cell styles', () => {
  assert.ok(CHART_TYPES.includes('footprint'));
  assert.equal(chartTypeName('footprint'), 'Footprint');
  assert.deepEqual(FOOTPRINT_STYLES, ['cluster', 'delta', 'bars', 'heat']);
  assert.equal(FOOTPRINT_DEFAULTS.style, 'cluster');
  assert.equal(FOOTPRINT_DEFAULTS.labels, true);
  assert.equal(readFootprint({ labels: false }).labels, false);
  assert.equal(readFootprint({ labels: 'no' }).labels, true);
});

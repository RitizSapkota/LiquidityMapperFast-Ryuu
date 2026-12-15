import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSignals } from '../src/app/signals/detect.ts';
import { HEAT_BANDS, readHeatBands } from '../src/app/heatmap/scales.ts';

const H = 3_600_000;
// Candles [t, open, high, low, close] from a list of highs and lows.
const candles = (hl: [number, number][]) => hl.map(([h, l], i) => [i * H, (h + l) / 2, h, l, (h + l) / 2]);

test('a higher high with weaker buying behind it is a bearish delta divergence', () => {
  const hl: [number, number][] = [[100, 95], [101, 96], [102, 97], [105, 99], [102, 97], [101, 96], [100, 95], [101, 96], [103, 98], [107, 101], [103, 98], [102, 97], [101, 96], [100, 95]];
  const flow = (t: number) => { const i = t / H; return i <= 3 ? { buy: 300, sell: 100 } : { buy: 120, sell: 100 }; };
  const out = detectSignals(candles(hl), flow);
  assert.ok(out.some(s => s.kind === 'div-bear' && s.price === 107));
  assert.ok(!out.some(s => s.kind === 'div-bull'));
});

test('a higher high with stronger buying is no divergence, and no flow means no signal', () => {
  const hl: [number, number][] = [[100, 95], [101, 96], [102, 97], [105, 99], [102, 97], [101, 96], [100, 95], [101, 96], [103, 98], [107, 101], [103, 98], [102, 97], [101, 96], [100, 95]];
  assert.ok(!detectSignals(candles(hl), t => ({ buy: 100 + t / H * 20, sell: 100 })).some(s => s.kind === 'div-bear'));
  assert.deepEqual(detectSignals(candles(hl), () => null), []);
});

test('a climax low whose selling turns to buying on the next bar is exhaustion', () => {
  const hl: [number, number][] = [];
  for (let i = 0; i < 12; i++) hl.push([110 - i, 105 - i]);
  hl.push([99, 90]); for (let i = 0; i < 4; i++) hl.push([100 + i, 95 + i]);
  const flow = (t: number) => { const i = t / H; return i === 12 ? { buy: 100, sell: 900 } : i === 13 ? { buy: 200, sell: 50 } : { buy: 50, sell: 60 }; };
  assert.ok(detectSignals(candles(hl), flow).some(s => s.kind === 'exh-bottom' && s.price === 90));
});

test('the band threshold reads 0 as off and clamps the rest', () => {
  assert.equal(readHeatBands(undefined), 0);
  assert.equal(readHeatBands(0), 0);
  assert.equal(readHeatBands(5), HEAT_BANDS.max);
  assert.equal(readHeatBands(0.01), HEAT_BANDS.min);
  assert.equal(readHeatBands(0.75), 0.75);
});

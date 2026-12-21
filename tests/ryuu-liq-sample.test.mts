import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLiqLevels } from '../src/app/liq-levels.ts';
import { SAMPLE_ATTRIBUTION as PAGE_ATTRIBUTION, liqOtherWhy, noteSampleRefused, resetSampleRefusals } from '../src/app/liq-url.ts';

/**
 * Ryuu (2026-12-21, owner: liquidation levels beyond BTC): another coin's levels from the tracked wallets' positions, in the levels file's
 * format, so the chart reads them as it reads BTC's, and said as a sample.
 */
const { sampleLevels, stepFor, SAMPLE_ATTRIBUTION } = await import(pathToFileURL(path.resolve('functions/_lib/liq-sample.js')).href);

const snap = {
  at: 1_797_870_000_000, positionsAt: 1_797_869_000_000, read: 465, total: 465,
  pos: {
    '0xa': [['ETH', 10, 30_000, 2_700, 3_000, 0, 10], ['BTC', 1, 45_000, 40_000, 45_000, 0, 10]],
    '0xb': [['ETH', -5, 15_000, 3_310, 3_000, 0, 10]],
    '0xc': [['ETH', 2, 6_000, 2_701, 3_000, 0, 20]],
    '0xd': [['ETH', 1, 3_000, null, 3_000, 0, 1]],
    '0xe': [['SOL', 3, 500, 100, 160, 0, 5]],
  },
};

test('a coin of the tracked wallets: binned in the levels file format, the page reads it, and it says it is a sample', () => {
  const file = sampleLevels(snap, 'ETH', snap.at);
  assert.ok(file);
  assert.equal(file.attribution, SAMPLE_ATTRIBUTION);
  assert.equal(PAGE_ATTRIBUTION, SAMPLE_ATTRIBUTION, 'the page knows the file by the same words');
  assert.deepEqual(file.sample, { wallets: 465, read: 465, holding: 4 });
  assert.equal(file.positions, 3, 'positions without a liquidation price are not drawn');
  assert.equal(file.mark, 3000, 'value over size of the positions held');
  assert.equal(file.step, stepFor(3000));
  const levels = parseLiqLevels(file, 'ETH')!;
  assert.ok(levels, 'the chart reads it as it reads BTC\'s');
  const long = [...levels.longCross].reduce((a, b) => a + b, 0), short = [...levels.shortCross].reduce((a, b) => a + b, 0);
  assert.equal(long, 36_000); assert.equal(short, 15_000);
  const both = levels.k.findIndex(k => k === Math.floor(2_700 / file.step));
  assert.equal(levels.longWallets[both], 1, 'one position in the $2,700 bin (the $2,701 one is the next)');
  assert.equal(parseLiqLevels(file, 'BTC'), null, 'never read as another coin\'s');
  assert.equal(sampleLevels(snap, 'DOGE'), null, 'no tracked position: no file');
});

test('the step is a round number near a 4,000th of the price', () => {
  assert.equal(stepFor(45_000), 10);
  assert.equal(stepFor(3_000), 1);
  assert.equal(stepFor(160), 0.05);
  assert.equal(stepFor(0.2), 0.00005);
});

test('a coin Hyperliquid lists in thousands (kPEPE) is read under that name, at one coin\'s price and size', () => {
  // kPEPE at $0.0123 a thousand: a long of 2,000 (thousands) worth $24.6, liquidated at $0.0100 a thousand.
  const snap = { pos: { a: [['kPEPE', 2000, 24.6, 0.01]], b: [['kPEPE', -1000, 12.3, 0.015]] }, positionsAt: 1000, total: 2, read: 2 };
  const file = sampleLevels(snap, 'PEPE', 2000);
  assert.ok(file);
  assert.equal(file.coin, 'PEPE');
  assert.equal(file.mark, Number((36.9 / 3_000_000).toPrecision(8)), 'value over size in coins: $0.0000123');
  const step = file.step;
  assert.deepEqual(file.bins.map((b: number[]) => [b[0], b[2], b[4]]), [[Math.floor(0.01 / 1000 / step), 25, 0], [Math.floor(0.015 / 1000 / step), 0, 12]]);
  assert.equal(sampleLevels(snap, 'SHIB', 2000), null);
});

test('the cheapest coins read on the page (BONK, a step under 1e-9), and a liquidation price far past the mark is left out (Tester, 2026-12-21)', () => {
  // kBONK at $0.00191 a thousand (0.00000191 a coin): a long liquidated at 0.0015 a thousand, and a short at 44,520 a thousand, 23 million times the mark.
  const snap = { pos: { a: [['kBONK', 100_000, 191, 0.0015]], b: [['kBONK', -50_000, 95.5, 44_520]] }, at: 1_797_870_000_000, positionsAt: 1_797_869_000_000, total: 2, read: 2 };
  const file = sampleLevels(snap, 'BONK', 1_797_870_100_000);
  assert.ok(file);
  assert.ok(file.step < 1e-9, `BONK's step is under 1e-9: ${file.step}`);
  assert.equal(file.bins.length, 1, 'the short 23 million times the mark is not binned');
  assert.equal(file.bins[0][2], 191);
  const read = parseLiqLevels(file, 'BONK');
  assert.ok(read, 'the page reads a step under 1e-9');
  assert.equal(read.k[0], file.bins[0][0], 'its bin as written, not wrapped round');
  // A bin past the page's 32-bit bins is refused whole, never read at another price.
  assert.equal(parseLiqLevels({ ...file, bins: [[2_147_483_648, 0, 1, 0, 0, 0, 1, 0, 0]] }, 'BONK'), null);
});

test('why another coin has no levels: stocks, not on Hyperliquid, members only (for the visit), none held (that coin)', () => {
  resetSampleRefusals();
  const hl = { hyperliquid: { symbol: 'X', unit: 1 } };
  assert.equal(liqOtherWhy({ coin: 'BTC', markets: {} }), null);
  assert.equal(liqOtherWhy({ coin: 'ETH', markets: hl }), null);
  assert.equal(liqOtherWhy({ coin: 'NVDA', markets: hl }), 'tradfi');
  assert.equal(liqOtherWhy({ coin: 'XYZ', markets: {} }), 'market');
  noteSampleRefused('ZEC', 404, 'none');
  assert.equal(liqOtherWhy({ coin: 'ZEC', markets: hl }), 'none');
  assert.equal(liqOtherWhy({ coin: 'ETH', markets: hl }), null, 'none is for that coin only');
  noteSampleRefused('ETH', 404, 'off');
  assert.equal(liqOtherWhy({ coin: 'ETH', markets: hl }), null, 'a 404 for another reason is not a refusal');
  noteSampleRefused('ETH', 403, 'members');
  assert.equal(liqOtherWhy({ coin: 'SOL', markets: hl }), 'members', 'members only holds for every coin');
  assert.equal(liqOtherWhy({ coin: 'BTC', markets: {} }), null);
  resetSampleRefusals();
});

test('the file stands as of the oldest read among the wallets that hold the coin, and the page keeps whose sample it is (review 2026-12-21)', () => {
  const posTimes = { '0xa': 1_797_868_400_000, '0xb': 1_797_868_900_000, '0xc': 1_797_868_800_000, '0xd': 1_797_868_700_000, '0xe': 1_797_860_000_000 };
  const file = sampleLevels({ ...snap, posTimes }, 'ETH', snap.at);
  assert.equal(file.snapshot.asOf, posTimes['0xa'], 'the oldest of the four that hold ETH, not SOL\'s older one, not the newest');
  assert.equal(file.snapshot.fetchedAt, snap.at);
  assert.deepEqual(parseLiqLevels(file, 'ETH')!.sample, { read: 465, holding: 4 });
  assert.equal(parseLiqLevels({ ...file, sample: undefined }, 'ETH')!.sample, undefined, 'a whole file carries none');
});

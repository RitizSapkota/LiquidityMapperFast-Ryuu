import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLiqLevels } from '../src/app/liq-levels.ts';
import { SAMPLE_ATTRIBUTION as PAGE_ATTRIBUTION } from '../src/app/liq-url.ts';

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

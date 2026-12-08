import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScreen, looksLikeScreen } from '../src/app/guide/screen-words.ts';

test('the directive example becomes three filters, nothing left over', () => {
  const r = parseScreen('Perps with OI up >5% in 1h, negative funding, near session low');
  assert.deepEqual(r.filters, { oiMin: 5, aprMax: 0, rangeMax: 15 });
  assert.deepEqual(r.unknown, []);
  assert.ok(looksLikeScreen('Perps with OI up >5% in 1h, negative funding, near session low'));
});

test('price, volume, spike and funding levels', () => {
  assert.deepEqual(parseScreen('coins down 8%, volume over $20m, funding above 30%').filters, { chgMax: -8, volMinM: 20, aprMin: 30 });
  assert.deepEqual(parseScreen('volume spike 3x and pumping').filters, { spikeMin: 3, chgMin: 3 });
  assert.deepEqual(parseScreen('OI falling, near the 24h high').filters, { oiMax: -2, rangeMin: 85 });
});

test('what it cannot read is named, and plain questions are not screens', () => {
  assert.deepEqual(parseScreen('perps with a nice chart').unknown, ['a nice chart']);
  assert.equal(looksLikeScreen('What is funding?'), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ofiStep, ofiRatio } from '../src/app/guide/micro.ts';

const t = (bidPx: number, bidUsd: number, askPx: number, askUsd: number) => ({ bidPx, bidUsd, askPx, askUsd });

test('OFI: bids added and asks taken push positive; the reverse negative', () => {
  assert.equal(ofiStep(t(100, 10, 101, 10), t(100, 15, 101, 10)), 5);          // bid grew
  assert.equal(ofiStep(t(100, 10, 101, 10), t(100, 10, 101, 4)), 6);           // ask eaten
  assert.equal(ofiStep(t(100, 10, 101, 10), t(99, 8, 101, 10)), -10);          // bid level gone
  assert.equal(ofiRatio([5, 6, -1]), 10 / 12);
  assert.equal(ofiRatio([]), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowAlignment } from '../src/app/guide/flow-align.ts';

const base = { spot: 0, perp: 0, gross: 100e6, pricePct: 0.2, oiPct: 0, bookShare: 0.5 };

test('flow alignment: all four leaning one way is 4/4 aligned, each side its own word', () => {
  assert.equal(flowAlignment({ ...base, spot: 6e6, perp: 9e6, oiPct: 0.4, bookShare: 0.6, pricePct: 0.3 }).text, 'FLOW 4/4 BULLISH ALIGNED');
  const bear = flowAlignment({ ...base, spot: -6e6, perp: -9e6, oiPct: 0.4, bookShare: 0.4, pricePct: -0.3 });
  assert.equal(bear.text, 'FLOW 4/4 BEARISH ALIGNED');
  assert.equal(bear.state, 'bear');
  // Three of four still aligned: open interest falling (positions closing) leaves 3.
  assert.equal(flowAlignment({ ...base, spot: 6e6, perp: 9e6, oiPct: -0.4, bookShare: 0.6, pricePct: 0.3 }).text, 'FLOW 3/4 BULLISH ALIGNED');
});

test('flow alignment: spot against perp, or a flat net, reads mixed / chop', () => {
  assert.equal(flowAlignment({ ...base, spot: -5e6, perp: 9e6, oiPct: 0, bookShare: 0.4, pricePct: 0.05 }).text, 'FLOW 1/4 MIXED / CHOP');
  assert.equal(flowAlignment({ ...base, spot: 1e6, perp: -1e6 }).text, 'FLOW 0/4 MIXED / CHOP');
});

test('flow alignment: heavy taker flow one way that left the price flat or moved it the other way is absorption', () => {
  const r = flowAlignment({ ...base, spot: 10e6, perp: 15e6, pricePct: -0.01 });
  assert.equal(r.text, 'ABSORPTION DETECTED');
  assert.match(r.detail, /Heavy taker buying/);
  assert.equal(flowAlignment({ ...base, spot: -10e6, perp: -15e6, pricePct: 0.02 }).state, 'absorb');
  // The same flow with the price moving its way is not absorption.
  assert.notEqual(flowAlignment({ ...base, spot: -10e6, perp: -15e6, pricePct: -0.2 }).state, 'absorb');
});

test('flow alignment: no trades yet says so; unknown OI or book only count as not aligned', () => {
  assert.equal(flowAlignment({ ...base, gross: 0 }).state, 'none');
  assert.equal(flowAlignment({ ...base, spot: 6e6, perp: 9e6, oiPct: null, bookShare: null, pricePct: 0.3 }).text, 'FLOW 2/4 MIXED / CHOP');
});

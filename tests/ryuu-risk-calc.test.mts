import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riskCalc } from '../src/app/guide/risk-calc.ts';

test('risk calc: a long with 1% of $10,000 at risk and a 2% stop', () => {
  const r = riskCalc({ entry: 100_000, stop: 98_000, target: 104_000, account: 10_000, riskPct: 1, leverage: 10 })!;
  assert.equal(r.side, 'long');
  assert.equal(r.riskUsd, 100);
  assert.equal(r.size, 0.05);           // $100 / $2,000 a coin
  assert.equal(r.notional, 5_000);
  assert.equal(r.margin, 500);
  assert.equal(r.rewardUsd, 200);
  assert.equal(r.rr, 2);
  assert.ok(Math.abs(r.liq - 90_500) < 1e-6); // 100,000 × (1 − 0.1 + 0.005)
  assert.equal(r.liqBeforeStop, false);
  assert.equal(r.overMargin, false);
});

test('risk calc: a short mirrors it; a stop past the liquidation price is flagged', () => {
  const r = riskCalc({ entry: 100_000, stop: 101_000, target: 97_000, account: 10_000, riskPct: 1, leverage: 50 })!;
  assert.equal(r.side, 'short');
  assert.equal(r.size, 0.1);
  assert.equal(r.rr, 3);
  assert.ok(Math.abs(r.liq - 101_500) < 1e-6); // 100,000 × (1 + 0.02 − 0.005)
  assert.equal(r.liqBeforeStop, false);
  const tight = riskCalc({ entry: 100_000, stop: 102_000, target: 97_000, account: 10_000, riskPct: 1, leverage: 50 })!;
  assert.equal(tight.liqBeforeStop, true);
});

test('risk calc: a target on the wrong side gives no reward; nonsense inputs give nothing; big size flags margin', () => {
  assert.equal(riskCalc({ entry: 100, stop: 99, target: 98, account: 1000, riskPct: 1, leverage: 5 })!.rewardUsd, 0);
  assert.equal(riskCalc({ entry: 100, stop: 100, target: 110, account: 1000, riskPct: 1, leverage: 5 }), null);
  assert.equal(riskCalc({ entry: 100, stop: 99, target: 110, account: 0, riskPct: 1, leverage: 5 }), null);
  assert.equal(riskCalc({ entry: 100_000, stop: 99_990, target: 0, account: 1_000, riskPct: 2, leverage: 1 })!.overMargin, true);
});

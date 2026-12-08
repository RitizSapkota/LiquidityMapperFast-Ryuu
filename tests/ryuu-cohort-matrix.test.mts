import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrixRows } from '../src/app/guide/cohort-layers.ts';
import { mostly, type CohortView, type Group } from '../src/app/guide/cohort-feed.ts';

const groups: Group[] = [
  { id: 'printer', name: 'Money Printer', kind: 'profit', rule: '', count: 1, pos: [], ord: [], flow: [] },
  { id: 'giga', name: 'Giga-Rekt', kind: 'profit', rule: '', count: 1, pos: [], ord: [], flow: [] },
  { id: 'whale', name: 'Whale', kind: 'size', rule: '', count: 1, pos: [], ord: [], flow: [] },
];

test('cohorts: If Price Gets Here sums everything between the price and each level, on its side only', () => {
  const rows = matrixRows({
    price: 100,
    liqs: [{ price: 101.5, usd: 1e6, side: 'short', groups: [0] }, { price: 104, usd: 2e6, side: 'short', groups: [1] }, { price: 97, usd: 5e6, side: 'long', groups: [1] }],
    triggers: [{ price: 102.5, usd: 0.5e6, kind: 'stop', groups: [0] }, { price: 103, usd: 1e6, kind: 'tp', groups: [0] }, { price: 99.5, usd: 0.2e6, kind: 'tp', groups: [1] }],
  }, [5, 2, 1, -1, -5]);
  const at = (s: number) => rows.find(r => r.step === s)!;
  assert.equal(at(1).liq, 0);
  assert.equal(at(2).liq, 1e6);
  assert.equal(at(5).liq, 3e6, 'running total up to +5%');
  assert.equal(at(5).stops, 0.5e6);
  assert.equal(at(5).tp, 1e6);
  assert.equal(at(5).ratio, 3.5, '(liquidations + stops) / take-profits');
  assert.equal(at(-1).liq, 0, 'a long liquidation 3% below is not set off by −1%');
  assert.equal(at(-1).tp, 0.2e6);
  assert.equal(at(-5).liq, 5e6);
  assert.equal(at(-5).ratio, 25);
  assert.equal(at(-5).coin, 5e6 / 95, 'coins at the level price');
  assert.equal(at(1).ratio, null, 'no take-profits: no ratio');
});

test('cohorts: the badge marks where the dollars bunch up against the side\'s average', () => {
  const rows = matrixRows({
    price: 100,
    liqs: [{ price: 100.5, usd: 0.3e6, side: 'short', groups: [] }, { price: 101.5, usd: 0.3e6, side: 'short', groups: [] }, { price: 102.5, usd: 0.3e6, side: 'short', groups: [] }, { price: 104, usd: 8e6, side: 'short', groups: [] }],
    triggers: [],
  }, [1, 2, 3, 5]);
  assert.equal(rows.find(r => r.step === 5)!.badge, 'Overweight');
  assert.equal(rows.find(r => r.step === 1)!.badge, '');
});

test('cohorts: "mostly" names the largest group within one family (profit tiers or size tiers)', () => {
  const view = { groups } as unknown as CohortView;
  const m = mostly(view, [{ usd: 3, groups: [0, 2] }, { usd: 1, groups: [1, 2] }]);
  assert.deepEqual(m, { name: 'Whale', pct: 100 }, 'all four dollars are Whale accounts; Money Printer is 75% of its family');
  assert.deepEqual(mostly(view, [{ usd: 3, groups: [0] }, { usd: 1, groups: [1] }]), { name: 'Money Printer', pct: 75 });
  assert.equal(mostly(view, []), null);
});

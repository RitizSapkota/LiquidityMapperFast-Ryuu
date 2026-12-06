import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Cascades, MarketState, stateText, type Signal } from '../src/app/astraeus/state.ts';

const M = 60_000;
const sig = (at: number, type: Signal['type'], side: Signal['side'] = null): Signal => ({ at, type, side, text: type });

test('astraeus alerts: three different kinds within 15 minutes flag an abnormal market state, once an hour', () => {
  const s = new MarketState();
  assert.equal(s.add(sig(0, 'wall', 'sell')), null);
  assert.equal(s.add(sig(1 * M, 'wall', 'sell')), null, 'the same kind twice is still one kind');
  assert.equal(s.add(sig(2 * M, 'flow', 'sell')), null);
  const a = s.add(sig(3 * M, 'liq', 'sell'));
  assert.ok(a);
  assert.deepEqual(a.types, ['wall', 'flow', 'liq']);
  assert.equal(a.count, 4);
  assert.equal(a.lean, 'sell');
  assert.equal(s.add(sig(10 * M, 'oi')), null, 'cooling down');
  assert.ok(s.add(sig(70 * M, 'oi')) === null, 'the old signals have left the window');
  s.add(sig(71 * M, 'bars', 'buy'));
  const b = s.add(sig(72 * M, 'flow', 'sell'));
  assert.ok(b);
  assert.equal(b.lean, 'mixed');
});

test('astraeus alerts: signals further apart than the window never add up', () => {
  const s = new MarketState();
  assert.equal(s.add(sig(0, 'wall')), null);
  assert.equal(s.add(sig(16 * M, 'flow')), null);
  assert.equal(s.add(sig(32 * M, 'liq')), null);
});

test('astraeus alerts: the market-state sentence describes and makes no call', () => {
  const text = stateText('BTC', { at: 0, types: ['wall', 'liq', 'flow'], count: 5, lean: 'buy' });
  assert.match(text, /^Abnormal market state on BTC: 5 unusual signals in 15 min \(order-book wall, liquidation cascade, taker flow burst\)\./);
  assert.match(text, /Not a trade call\.$/);
  assert.doesNotMatch(text, /\b(buy now|sell now|go long|go short|entry|target|stop)\b/i);
});

test('astraeus alerts: liquidations of one side add up to a cascade within ten seconds', () => {
  const c = new Cascades();
  assert.equal(c.add(0, 'long', 2e6, 5e6), null);
  assert.equal(c.add(3_000, 'short', 4e6, 5e6), null, 'the other side is counted apart');
  const hit = c.add(6_000, 'long', 3.5e6, 5e6);
  assert.deepEqual(hit, { side: 'long', usd: 5.5e6, n: 2 });
  assert.equal(c.add(8_000, 'long', 9e6, 5e6), null, 'a side that cascaded cools down');
  assert.equal(c.add(20_000, 'short', 2e6, 5e6), null, 'the earlier short fell out of the window');
  assert.ok(c.add(200_000, 'long', 6e6, 5e6));
});

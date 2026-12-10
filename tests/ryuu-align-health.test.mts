// Ryuu (2026-12-10): the stablecoin alignment's rate guard and factors (shared/quote-align.ts), and the exchange health states (guide/venue-mixer.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchRates, guardedMedian, priceFactor, setAlign, setRates, usdPer, RATE_STALE_MS } from '../src/shared/quote-align.ts';
import { exchangeHealth } from '../src/app/guide/venue-mixer.ts';
import type { VenueEntry } from '../src/app/source.ts';

test('median of three drops a glitch and needs two good sources', () => {
  assert.equal(guardedMedian([0.9994, 0.9995, 0.9996]), 0.9995);
  assert.ok(Math.abs(guardedMedian([0.9994, 0.9996, 1.08])! - 0.9995) < 1e-12); // 8% glitch dropped
  assert.equal(guardedMedian([0.9994, NaN, NaN]), null);              // one source is not enough
  assert.equal(guardedMedian([0.99, 0.0, 7]), null);                  // nonsense values never count
});

test('factors: off, aligned, stale, and the chart market never moves', () => {
  const now = Date.now(), rates = { USDT: 0.999, USDC: 1.0001, at: now };
  setRates(rates); setAlign(false, 'USDT');
  assert.equal(priceFactor('USD', now), 1);
  setAlign(true, 'USDT');
  assert.equal(priceFactor('USDT', now), 1);
  assert.ok(Math.abs(priceFactor('USD', now) - 1 / 0.999) < 1e-12);  // a Coinbase USD price in USDT terms
  assert.ok(Math.abs(priceFactor('USDC', now) - 1.0001 / 0.999) < 1e-12);
  assert.equal(priceFactor('USD', now + RATE_STALE_MS + 1), 1);      // stale: raw
  setRates({ USDT: 0.5, USDC: 1, at: now });
  assert.equal(priceFactor('USD', now), 1);                           // an absurd factor is refused
  assert.equal(usdPer('FDUSD', rates), 1);
  setAlign(false, 'USDT'); setRates(null);
});

test('rates are read from three independent exchanges, and one down still leaves two independent ones', async () => {
  const answers: Record<string, unknown> = {
    'https://api.exchange.coinbase.com/products/USDT-USD/ticker': { price: '0.9994' },
    'https://api.exchange.coinbase.com/products/USDT-USDC/ticker': { price: '0.9995' },
    'https://api.kraken.com/0/public/Ticker?pair=USDTUSD,USDCUSD': { result: { USDTZUSD: { c: ['0.9995'] }, USDCUSD: { c: ['0.9999'] } } },
    'https://api.gemini.com/v1/pubticker/usdtusd': { bid: '0.9993', ask: '0.9997' },
    'https://api.gemini.com/v1/pubticker/usdcusd': { bid: '0.9998', ask: '1.0000' },
  };
  const r = await fetchRates(async (u) => answers[u]);
  assert.ok(r && Math.abs(r.USDT - 0.9995) < 0.0002 && Math.abs(r.USDC - 0.9999) < 0.0002);
  for (const down of ['coinbase', 'kraken', 'gemini']) {
    const seen = new Set<string>();
    const one = await fetchRates(async (u) => { if (u.includes(down)) throw new Error('unreachable'); seen.add(new URL(u).hostname); return answers[u]; });
    assert.ok(one && one.USDT > 0.99 && one.USDC > 0.99, `${down} down`);
    assert.equal(new Set([...seen].map(h => h.split('.').slice(-2)[0])).size, 2);   // two different exchanges answered
  }
  // Two down: one exchange alone is never enough, prices stay raw.
  assert.equal(await fetchRates(async (u) => { if (!u.includes('kraken')) throw new Error('down'); return answers[u]; }), null);
  // One exchange glitching 8% is outvoted by the other two.
  const glitch = await fetchRates(async (u) => u.includes('gemini') ? { bid: '1.08', ask: '1.08' } : answers[u]);
  assert.ok(glitch && Math.abs(glitch.USDT - 0.99945) < 0.0002);
  assert.equal(await fetchRates(async () => { throw new Error('offline'); }), null);
});

test('exchange health: live wins, then catching up, stale, blocked', () => {
  const e = (id: string, state: VenueEntry['state'], selected = true): VenueEntry => ({ id, name: id, supported: true, recommended: true, selected, status: '', state });
  const h = exchangeHealth([e('binance', 'live'), e('binancespot', 'error'), e('bybit', 'connecting'), e('okx', 'error'), e('coinbase', 'blocked'), e('kraken', 'live', false)]);
  assert.equal(h.get('binance'), 'live');
  assert.equal(h.get('bybit'), 'catching');
  assert.equal(h.get('okx'), 'stale');
  assert.equal(h.get('coinbase'), 'blocked');
  assert.equal(h.has('kraken'), false);                               // not chosen: no dot
  // A geo-blocked exchange settles red, even while its other market is still retrying (amber) or failing (orange).
  const geo = exchangeHealth([e('binance:BTCUSDT', 'blocked'), e('binancespot:BTCUSDT', 'connecting'), e('bybit:BTCUSDT', 'blocked'), e('bybitspot:BTCUSDT', 'error'), e('okx:BTC-USDT-SWAP', 'blocked'), e('okxspot:BTC-USDT', 'live')]);
  assert.equal(geo.get('binance'), 'blocked');
  assert.equal(geo.get('bybit'), 'blocked');
  assert.equal(geo.get('okx'), 'live');                              // any live market keeps it green
});

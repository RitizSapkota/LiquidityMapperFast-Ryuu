import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, runScript } from '../src/app/script/lang/engine.ts';
import { INDICATORS, withIndicator, indicatorId } from '../src/app/guide/indicators.ts';
import type { BarInputs } from '../src/app/script/inputs.ts';

const N = 400, HOUR = 3_600_000;
function inputs(): BarInputs {
  let seed = 11; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const close: number[] = []; let p = 80_000;
  for (let i = 0; i < N; i++) { p *= 1 + (rnd() - 0.5) * 0.01; close.push(p); }
  const time = Float64Array.from({ length: N }, (_, i) => i * HOUR);
  return {
    tf: HOUR, time, forming: true, sources: {},
    open: Float64Array.from(close, (c, i) => i ? close[i - 1]! : c), high: Float64Array.from(close, c => c * 1.003), low: Float64Array.from(close, c => c * 0.997),
    close: Float64Array.from(close), volume: Float64Array.from(close, () => 1 + rnd() * 10),
  } as unknown as BarInputs;
}
const last = (r: { plots: { title: string; fields: Record<string, number[]> }[] }, title: string): number => {
  const p = r.plots.find(x => x.title === title)!; const f = Object.values(p.fields).find(v => v.some(Number.isFinite))!; return f.filter(Number.isFinite).at(-1)!;
};

test('Ryuu indicators: each reads, runs without a warning and draws sensible values', () => {
  const inp = inputs(), close = inp.close.at(-1)!;
  for (const ind of INDICATORS) {
    assert.deepEqual([...analyze(ind.source).read], [], `${ind.name}: options declared`);
    const r = runScript('x', ind.source, {}, inp);
    assert.ok(r.ok, `${ind.name}: ${r.ok ? '' : JSON.stringify(r.error)}`);
    assert.deepEqual(r.warnings, [], ind.name);
    if (!r.ok) continue;
    if (ind.key === 'ema' || ind.key === 'sma' || ind.key === 'vwap') { const v = last(r as never, ind.key.toUpperCase()); assert.ok(Math.abs(v / close - 1) < 0.1, `${ind.name} near price: ${v}`); }
    if (ind.key === 'bb') assert.ok(last(r as never, 'Upper') > last(r as never, 'Basis') && last(r as never, 'Basis') > last(r as never, 'Lower'));
    if (ind.key === 'rsi') { const v = last(r as never, 'RSI'); assert.ok(v > 0 && v < 100, `RSI ${v}`); }
    if (ind.key === 'macd') assert.ok(Number.isFinite(last(r as never, 'MACD')) && Number.isFinite(last(r as never, 'Signal')));
    if (ind.key === 'amtvwap') { const v = last(r as never, 'POC (VWAP)'); assert.ok(Math.abs(v / close - 1) < 0.1, `AMT VWAP near price: ${v}`); }
    if (ind.key === 'rvwap') { const v = last(r as never, 'Rolling VWAP'); assert.ok(Math.abs(v / close - 1) < 0.1, `Rolling VWAP near price: ${v}`); }
    if (ind.key === 'hull') { const v = last(r as never, 'MHULL'); assert.ok(Math.abs(v / close - 1) < 0.1, `Hull near price: ${v}`); }
    if (ind.key === 'leledc') assert.ok(r.plots.some(p => p.title === 'Major top'), 'Leledc marks');
    if (ind.key === 'stochrsi') { const k = last(r as never, '%K'); assert.ok(k >= 0 && k <= 100, `Stoch RSI %K ${k}`); }
  }
});

test('Ryuu indicators: switched on once, off again', () => {
  const on = withIndicator(withIndicator([], 'ema', true), 'ema', true);
  assert.equal(on.length, 1); assert.equal(on[0]!.id, indicatorId('ema'));
  assert.equal(withIndicator(on, 'ema', false).length, 0);
});

test('Hull Suite: the HMA and THMA are the weighted averages they are defined as', () => {
  const inp = inputs(), c = [...inp.close], n = c.length - 1, ind = INDICATORS.find(i => i.key === 'hull')!;
  const wma = (a: number[], k: number, i: number): number => { k = Math.max(1, Math.round(k)); let s = 0, d = 0; for (let j = 0; j < k && i - j >= 0; j++) { s += (k - j) * a[i - j]!; d += k - j; } return s / d; };
  const L = 55, P = L / 2, raw = c.map((_, i) => 2 * wma(c, L / 2, i) - wma(c, L, i)), rawT = c.map((_, i) => 3 * wma(c, P / 3, i) - wma(c, P / 2, i) - wma(c, P, i));
  const hma = runScript('x', ind.source, {}, inp), thma = runScript('x', ind.source, { mode: 'THMA' }, inp);
  assert.ok(Math.abs(last(hma as never, 'MHULL') - wma(raw, Math.sqrt(L), n)) < 1e-6);
  assert.ok(Math.abs(last(thma as never, 'MHULL') - wma(rawT, P, n)) < 1e-6);
});

test('order-flow signals are drawn on closed candles only', () => {
  const src = INDICATORS.find(i => i.key === 'ofsig')!.source, n = 30, col = (f: (i: number) => number): Float64Array => Float64Array.from({ length: n }, (_, i) => f(i));
  // Heavy selling into a last candle that holds: absorption, once it has closed.
  const inp = (forming: boolean): BarInputs => ({ tf: HOUR, time: col(i => i * HOUR), forming, open: col(() => 100), high: col(() => 101), low: col(() => 90), close: col(() => 100), volume: col(i => i === n - 1 ? 100 : 10),
    sources: { '': { buy: col(i => i === n - 1 ? 10 : 5), sell: col(i => i === n - 1 ? 90 : 5) } } }) as unknown as BarInputs;
  const marks = (forming: boolean): number => { const r = runScript('x', src, {}, inp(forming)); assert.ok(r.ok, JSON.stringify(r)); return JSON.stringify(r).split('buyers absorbed it').length - 1; };
  assert.ok(marks(true) <= marks(false));
  const shown = (forming: boolean): number => { const r = runScript('x', src, {}, inp(forming)); return r.ok ? r.plots.flatMap(p => Object.values(p.fields as unknown as Record<string, ArrayLike<number>>)).filter(v => v[n - 1] === 90).length : -1; };
  assert.equal(shown(true), 0, 'nothing on the candle under way');
});

test('with the heatmap switched off its Key bands and their touch marks go too', () => {
  const src = readFileSync(new URL('../../../src/app/panes/heat-pane.ts', import.meta.url), 'utf8');
  assert.match(src, /#keyBandsOn\(state: AppState\): boolean \{ return !heatOff\(\) &&/);
});

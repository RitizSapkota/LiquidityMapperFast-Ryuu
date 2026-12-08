import { SCRIPT_API, ROW_DEFAULT, type ScriptRecord } from '../script/records.ts';

/**
 * Ryuu Capital (2026-12-06): the standard indicators of the clean chart, written in the scripts' language so they run where every script runs
 * (the scripts' worker), are drawn as scripts are, and can be tuned from their line in the map legend like any script. Each is a script
 * record with an id of its own (`ryuu-ind-*`): switching one on adds the record, switching it off takes it away.
 */
export interface Indicator { key: string; name: string; about: string; place: 'map' | 'pane'; source: string }

export const INDICATORS: readonly Indicator[] = [
  { key: 'ema', name: 'EMA', about: 'Exponential moving average of the closes (21). Reacts faster than the SMA.', place: 'map', source: `// EMA: exponential moving average of the closes.
len = option(type=number, default=21, min=1, step=1, label="Length")
line(ema($price.close, len), title="EMA", color="#F5A623", lineWidth=2)
` },
  { key: 'sma', name: 'SMA', about: 'Simple moving average of the closes (50).', place: 'map', source: `// SMA: simple moving average of the closes.
len = option(type=number, default=50, min=1, step=1, label="Length")
line(sma($price.close, len), title="SMA", color="#B07CFF", lineWidth=2)
` },
  { key: 'vwap', name: 'VWAP', about: 'Volume-weighted average price of the day (resets at 00:00 UTC), from this market\'s own volume.', place: 'map', source: `// VWAP: the volume-weighted average of the typical price (high + low + close) / 3, from 00:00 UTC.
day = Math.floor($price.time / 86400)
var tp = ($price.high + $price.low + $price.close) / 3
var v = $price.volume
if (day != vDay) {
  pv = 0
  vv = 0
  vDay = day
}
pv = pv + tp * v
vv = vv + v
line(vv > 0 ? pv / vv : NaN, title="VWAP", color="#3B9EFF", lineWidth=2)
` },
  { key: 'bb', name: 'Bollinger Bands', about: 'A 20-candle SMA with bands 2 standard deviations above and below it.', place: 'map', source: `// Bollinger Bands: an SMA with bands a number of standard deviations of the closes above and below it.
len = option(type=number, default=20, min=2, step=1, label="Length")
mult = option(type=number, default=2, min=0.5, step=0.1, label="Width (standard deviations)")
c = $price.close
basis = sma(c, len)
dev = Math.sqrt(Math.max(sma(c * c, len) - basis * basis, 0))
line(basis + mult * dev, title="Upper", color="rgba(59,158,255,0.9)")
line(basis, title="Basis", color="rgba(150,150,150,0.9)", lineStyle=2)
line(basis - mult * dev, title="Lower", color="rgba(59,158,255,0.9)")
` },
  { key: 'rsi', name: 'RSI', about: 'Relative strength index (14, Wilder), with 70 and 30 marked. Drawn in a row under the chart.', place: 'pane', source: `// RSI: Wilder's relative strength index of the closes.
len = option(type=number, default=14, min=2, step=1, label="Length")
ob = option(type=number, default=70, min=50, max=100, step=1, label="Overbought")
os = option(type=number, default=30, min=0, max=50, step=1, label="Oversold")
c = $price.close
var change = renderer.length > 1 ? c - c[1] : 0
var gain = rma(Math.max(change, 0), len)
var loss = rma(Math.max(-change, 0), len)
r = loss == 0 ? (gain == 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss)
line(r, title="RSI", color="#F5A623", lineWidth=2)
line(ob, title="Overbought", color="rgba(128,128,128,0.6)", lineStyle=2)
line(os, title="Oversold", color="rgba(128,128,128,0.6)", lineStyle=2)
` },
  { key: 'macd', name: 'MACD', about: 'MACD (12, 26, 9): the gap between two EMAs, its signal line and their difference as bars. Drawn in a row under the chart.', place: 'pane', source: `// MACD: the fast EMA less the slow EMA, its own EMA (the signal) and the difference of the two as bars.
fast = option(type=number, default=12, min=1, step=1, label="Fast length")
slow = option(type=number, default=26, min=2, step=1, label="Slow length")
sig = option(type=number, default=9, min=1, step=1, label="Signal length")
c = $price.close
m = ema(c, fast) - ema(c, slow)
s = ema(m, sig)
h = m - s
histogram({ time: time, value: h, color: h >= 0 ? theme.up : theme.down }, title="Histogram")
line(m, title="MACD", color="#3B9EFF", lineWidth=2)
line(s, title="Signal", color="#F5A623", lineWidth=2)
` },
  // Directive 15 §3.4 (2026-12-08): the AMT VWAP, a rolling VWAP and the Stochastic RSI.
  { key: 'amtvwap', name: 'AMT VWAP', about: 'The VWAP of the day read through Auction Market Theory: the VWAP as the point of control, one standard deviation either side as the high and low of the value area (VAH, VAL), the value area shaded.', place: 'map', source: `// AMT VWAP: the VWAP as POC, its volume-weighted standard deviation bands as VAH and VAL, the value area shaded.
mult = option(type=number, default=1, min=0.25, step=0.25, label="Value area (standard deviations)")
day = Math.floor($price.time / 86400)
var tp = ($price.high + $price.low + $price.close) / 3
var v = $price.volume
if (day != vDay) {
  pv = 0
  pv2 = 0
  vv = 0
  vDay = day
}
pv = pv + tp * v
pv2 = pv2 + tp * tp * v
vv = vv + v
mid = vv > 0 ? pv / vv : NaN
sd = vv > 0 ? Math.sqrt(Math.max(pv2 / vv - mid * mid, 0)) : NaN
cloudarea(mid - mult * sd, mid + mult * sd, positiveColor="rgba(59,158,255,0.10)", negativeColor="rgba(59,158,255,0.10)", higherLineColor="rgba(59,158,255,0.85)", lowerLineColor="rgba(59,158,255,0.85)", higherLineWidth=1, lowerLineWidth=1, title="Value area (VAH / VAL)")
line(mid, title="POC (VWAP)", color="#FF9900", lineWidth=2)
` },
  { key: 'rvwap', name: 'Rolling VWAP', about: 'The volume-weighted average price of the last 50 candles, moving with the chart instead of resetting each day.', place: 'map', source: `// Rolling VWAP: the volume-weighted average of the typical price over the last candles.
len = option(type=number, default=50, min=2, step=1, label="Length (candles)")
v = $price.volume
tp = ($price.high + $price.low + $price.close) / 3
w = sma(v, len)
line(w > 0 ? sma(tp * v, len) / w : NaN, title="Rolling VWAP", color="#36D6E7", lineWidth=2)
` },
  { key: 'stochrsi', name: 'Stoch RSI', about: 'The stochastic of the RSI (14, 14, 3, 3): where the RSI stands in its own recent range, with 80 and 20 marked. Drawn in a row under the chart.', place: 'pane', source: `// Stochastic RSI: the stochastic of Wilder's RSI, smoothed.
len = option(type=number, default=14, min=2, step=1, label="RSI length")
klen = option(type=number, default=14, min=2, step=1, label="Stochastic length")
ks = option(type=number, default=3, min=1, step=1, label="%K smoothing")
ds = option(type=number, default=3, min=1, step=1, label="%D smoothing")
c = $price.close
var change = renderer.length > 1 ? c - c[1] : 0
var gain = rma(Math.max(change, 0), len)
var loss = rma(Math.max(-change, 0), len)
r = loss == 0 ? (gain == 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss)
k = sma(stoch(r, r, r, klen), ks)
d = sma(k, ds)
line(k, title="%K", color="#3B9EFF", lineWidth=2)
line(d, title="%D", color="#F5A623", lineWidth=2)
line(80, title="Upper", color="rgba(128,128,128,0.6)", lineStyle=2)
line(20, title="Lower", color="rgba(128,128,128,0.6)", lineStyle=2)
` },
];

export const indicatorId = (key: string): string => `ryuu-ind-${key}`;

export function indicatorRecord(ind: Indicator): ScriptRecord {
  return { id: indicatorId(ind.key), name: ind.name, source: ind.source, options: {}, on: true, api: SCRIPT_API, height: ROW_DEFAULT, place: ind.place };
}

/** The list with `key` switched on or off (an indicator switched on goes at the end, so it draws over the others). */
export function withIndicator(list: readonly ScriptRecord[], key: string, on: boolean): ScriptRecord[] {
  const id = indicatorId(key), rest = list.filter(r => r.id !== id);
  const ind = INDICATORS.find(i => i.key === key);
  return on && ind ? [...rest, indicatorRecord(ind)] : rest;
}

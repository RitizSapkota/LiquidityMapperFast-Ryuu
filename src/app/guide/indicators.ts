import { SCRIPT_API, ROW_DEFAULT, type ScriptRecord } from '../script/records.ts';

/**
 * Ryuu Capital (2026-12-06): the standard indicators of the clean chart, written in the scripts' language so they run where every script runs
 * (the scripts' worker), are drawn as scripts are, and can be tuned from their line in the map legend like any script. Each is a script
 * record with an id of its own (`ryuu-ind-*`): switching one on adds the record, switching it off takes it away.
 */
export interface Indicator { key: string; name: string; about: string; place: 'map' | 'pane'; source: string }

export const INDICATORS: readonly Indicator[] = [
  { key: 'ofsig', name: 'Order-flow signals', about: 'Labels on the candles from each candle\'s market buying and selling: Absorption, Exhaustion, Bull / Bear divergence and Trapped longs / shorts. Closed candles only, so a label never comes and goes. Hover a label for what it saw. Patterns, not predictions.', place: 'map', source: `// Order-flow signals (Ryuu): read from each candle's market buying (vbuy) and selling (vsell). Patterns, not predictions.
// Absorption: heavy volume with one side well ahead, but price did not follow it (the other side soaked it up).
// Exhaustion: heavy volume pushing to a fresh high (low) of the lookback, then a close back away from it.
// Divergence: a fresh low where buyers won the candle (bull), or a fresh high where sellers won it (bear).
// Trapped: heavy buying (selling) at a fresh high (low), then the next candle closed below its low (above its high).
len = option(type=number, default=10, min=3, step=1, label="Lookback (candles)")
volx = option(type=number, default=1.8, min=1, step=0.1, label="Heavy volume (x average of 20)")
showAbs = option(type=checkbox, default=true, label="Absorption")
showEx = option(type=checkbox, default=true, label="Exhaustion")
showDiv = option(type=checkbox, default=true, label="Divergence")
showTrap = option(type=checkbox, default=true, label="Trapped traders")

o = $price.open
c = $price.close
hi = $price.high
lo = $price.low
vol = vbuy + vsell
d = vbuy - vsell
avg = sma(vol, 20)
top = highest(hi, len)
bottom = lowest(lo, len)
var n = renderer.length
var range = hi - lo
var pos = range > 0 ? (c - lo) / range : 0.5
var body = Math.abs(c - o)
var heavy = n > 21 && vol > 0 && vol >= volx * avg[1]
var done = !renderer.forming
var newHigh = n > len + 1 && hi > top[1]
var newLow = n > len + 1 && lo < bottom[1]

var absBid = showAbs && heavy && d < -0.15 * vol && body <= 0.35 * range && pos >= 0.5
var absAsk = showAbs && heavy && d > 0.15 * vol && body <= 0.35 * range && pos <= 0.5
var exTop = showEx && heavy && newHigh && d > 0 && pos <= 0.4
var exBot = showEx && heavy && newLow && d < 0 && pos >= 0.6
var bull = showDiv && newLow && d > 0 && c > o
var bear = showDiv && newHigh && d < 0 && c < o
var trapL = showTrap && n > len + 3 && hi[1] > top[2] && d[1] > 0.2 * vol[1] && c < lo[1]
var trapS = showTrap && n > len + 3 && lo[1] < bottom[2] && d[1] < -0.2 * vol[1] && c > hi[1]

mark(done && absBid ? lo : NaN, "Absorption", "Heavy selling at market, yet the candle held up: buyers absorbed it.", theme.up, shape=circle, position=below)
mark(done && absAsk ? hi : NaN, "Absorption", "Heavy buying at market, yet the candle could not rise: sellers absorbed it.", theme.down, shape=circle, position=above)
mark(done && exTop ? hi : NaN, "Exhaustion", "Heavy buying pushed to a fresh " + len + "-candle high, then the close fell back from it.", theme.down, shape=triangleDown, position=above)
mark(done && exBot ? lo : NaN, "Exhaustion", "Heavy selling pushed to a fresh " + len + "-candle low, then the close came back up.", theme.up, shape=triangleUp, position=below)
mark(done && bull ? lo : NaN, "Bull divergence", "A fresh " + len + "-candle low, but buyers won the candle (positive delta) and it closed up.", theme.up, shape=triangleUp, position=below)
mark(done && bear ? hi : NaN, "Bear divergence", "A fresh " + len + "-candle high, but sellers won the candle (negative delta) and it closed down.", theme.down, shape=triangleDown, position=above)
mark(done && trapL ? hi : NaN, "Trapped longs", "The candle before bought heavily at a fresh high; this one closed below its low, so those buyers are under water.", theme.down, shape=cross, position=above)
mark(done && trapS ? lo : NaN, "Trapped shorts", "The candle before sold heavily at a fresh low; this one closed above its high, so those sellers are under water.", theme.up, shape=cross, position=below)
` },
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
  // Directive 22 §4 (2026-12-09): the two InSilico indicators, written in the script language (checked against a direct computation in tests).
  { key: 'hull', name: 'Hull Suite', about: 'The Hull moving average (HMA, EHMA or THMA, 55) with its ribbon against itself two candles back: green while rising, red while falling. 180-200 makes it a floating support and resistance.', place: 'map', source: `// Hull Suite: the Hull moving average in three forms (HMA, EHMA, THMA), its ribbon against itself two candles back, coloured by direction.
mode = option(type=list, default="HMA", options=["HMA", "EHMA", "THMA"], label="Variation")
len = option(type=number, default=55, min=2, step=1, label="Length (55 swing, 180-200 for floating support and resistance)")
mult = option(type=number, default=1, min=0.1, step=0.1, label="Length multiplier")
htf = option(type=number, default=1, min=1, step=1, label="Higher timeframe (times the chart's, approximated by length)")
ribbon = option(type=checkbox, default=true, label="Show ribbon fill")
paint = option(type=checkbox, default=false, label="Colour candles by Hull")
flips = option(type=checkbox, default=false, label="Trend flip alerts")
up = option(type=color, default="#00e676", label="Rising colour")
down = option(type=color, default="#ff3b30", label="Falling colour")
var L = Math.max(2, Math.round(len * mult * htf))
s = $price.close
function wS(k) { k = Math.max(1, Math.round(k)); var a = 0, d = 0; for (var i = 0; i < k && i < renderer.length; i++) { a += (k - i) * s[i]; d += k - i } return a / d }
function wR(k) { k = Math.max(1, Math.round(k)); var a = 0, d = 0; for (var i = 0; i < k && i < renderer.length; i++) { a += (k - i) * raw[i]; d += k - i } return a / d }
var P = L / 2
// HMA: WMA(2 WMA(L/2) - WMA(L), sqrt L). THMA (length L/2 = P): WMA(3 WMA(P/3) - WMA(P/2) - WMA(P), P). EHMA: the same as HMA with EMAs.
raw = mode == "THMA" ? 3 * wS(P / 3) - wS(P / 2) - wS(P) : 2 * wS(L / 2) - wS(L)
var eh = ema(2 * ema(s, Math.max(1, Math.round(L / 2))) - ema(s, L), Math.max(1, Math.round(Math.sqrt(L))))
hull = mode == "EHMA" ? eh : mode == "THMA" ? wR(P) : wR(Math.sqrt(L))
var rising = hull > hull[2]
var c = rising ? up : down
if (ribbon) cloudarea(hull[2], hull, title="Hull ribbon", positiveColor=rgba(0, 230, 118, 0.22), negativeColor=rgba(255, 59, 48, 0.22), higherLineWidth=1, lowerLineWidth=1)
line({value: hull, color: c}, title="MHULL", lineWidth=2)
line({value: hull[2], color: c}, title="SHULL", lineWidth=1)
if (paint) $price.color = c
trend = rising ? 1 : -1
if (flips && renderer.length > L && trend != trend[1]) alert(rising ? "Hull Suite turned up" : "Hull Suite turned down", sound=rising ? "rise" : "fall")
` },
  { key: 'leledc', name: 'Leledc Levels', about: 'Exhaustion marks: a long run of higher (lower) closes ending on a reversal candle at the extreme of the window. Major and minor marks, and dashed levels at major ones until price closes through them. Closed candles only, so they do not repaint.', place: 'map', source: `// Leledc exhaustion levels: a run of closes above (below) the close four candles back that ends on a candle closing against it at the
// highest high (lowest low) of the window marks an exhausted move. Signals are taken on closed candles only, so they do not repaint.
majQ = option(type=number, default=6, min=1, step=1, label="Major qualifier")
majL = option(type=number, default=30, min=2, step=1, label="Major length")
minQ = option(type=number, default=5, min=1, step=1, label="Minor qualifier")
minL = option(type=number, default=5, min=2, step=1, label="Minor length")
showMaj = option(type=checkbox, default=true, label="Major marks")
showMin = option(type=checkbox, default=true, label="Minor marks")
project = option(type=checkbox, default=true, label="Project exhaustion levels until mitigated")
top = option(type=color, default="#ff3b30", label="Top exhaustion colour")
bot = option(type=color, default="#00e676", label="Bottom exhaustion colour")
c = $price.close
t = time
var o = $price.open, h = $price.high, l = $price.low, done = !renderer.forming
var hiM = highest(h, majL), loM = lowest(l, majL), hiN = highest(h, minL), loN = lowest(l, minL)
if (c > c[4]) { bM = bM + 1; bN = bN + 1 }
if (c < c[4]) { sM = sM + 1; sN = sN + 1 }
var majTop = done && bM > majQ && c < o && h >= hiM, majBot = done && sM > majQ && c > o && l <= loM
var minTop = done && bN > minQ && c < o && h >= hiN, minBot = done && sN > minQ && c > o && l <= loN
if (majTop) bM = 0
if (majBot) sM = 0
if (minTop) bN = 0
if (minBot) sN = 0
mark(showMaj && majTop ? h : NaN, "", "Major exhaustion of an up-move", top, title="Major top", shape="triangleDown", position="above", size=1.4)
mark(showMaj && majBot ? l : NaN, "", "Major exhaustion of a down-move", bot, title="Major bottom", shape="triangleUp", position="below", size=1.4)
mark(showMin && minTop ? h : NaN, "", "Minor exhaustion of an up-move", top, title="Minor top", shape="dot", position="above", size=0.7)
mark(showMin && minBot ? l : NaN, "", "Minor exhaustion of a down-move", bot, title="Minor bottom", shape="dot", position="below", size=0.7)
// The four newest unmitigated major levels a side, dashed to the right edge; a close through one ends it there.
function lv(v, from, to, col) { level(v, from, to, "", col, title="Exhaustion levels", lineStyle=2, lineWidth=1, endShape="cross") }
if (project && done) {
  if (r1 > 0 && c > r1) { lv(r1, r1t, t, top); r1 = NaN }
  if (r2 > 0 && c > r2) { lv(r2, r2t, t, top); r2 = NaN }
  if (r3 > 0 && c > r3) { lv(r3, r3t, t, top); r3 = NaN }
  if (r4 > 0 && c > r4) { lv(r4, r4t, t, top); r4 = NaN }
  if (s1 > 0 && c < s1) { lv(s1, s1t, t, bot); s1 = NaN }
  if (s2 > 0 && c < s2) { lv(s2, s2t, t, bot); s2 = NaN }
  if (s3 > 0 && c < s3) { lv(s3, s3t, t, bot); s3 = NaN }
  if (s4 > 0 && c < s4) { lv(s4, s4t, t, bot); s4 = NaN }
  if (majTop) {
    if (r4 > 0) lv(NaN, r4t)
    r4 = r3; r4t = r3t; r3 = r2; r3t = r2t; r2 = r1; r2t = r1t; r1 = h; r1t = t
    lv(h, t, undefined, top)
  }
  if (majBot) {
    if (s4 > 0) lv(NaN, s4t)
    s4 = s3; s4t = s3t; s3 = s2; s3t = s2t; s2 = s1; s2t = s1t; s1 = l; s1t = t
    lv(l, t, undefined, bot)
  }
}
` },
  // Directive 22 §3.1 (2026-12-09): the classic GP line chart of Wall St mode: a white price line over a deep navy fill, and the volume
  // histogram with its 15-candle average (SMAVG) in green. Switched on together by Presets > Wall St GP, or one by one here.
  { key: 'gp', name: 'GP Line', about: 'The closes as a crisp white line over a deep navy gradient: the classic Wall St price chart. Best with the candles hidden (Presets > Wall St GP).', place: 'map', source: `// GP line: the closes as a white line over a navy gradient fill.
area($price.close, title="Last Price", color="#ffffff", lineWidth=2, topColor="rgba(0,51,102,0.85)", bottomColor="rgba(0,11,26,0.15)")
` },
  { key: 'gpvol', name: 'Volume + SMAVG', about: 'Volume bars in grey with their 15-candle average (SMAVG 15) as a green line, in a row under the chart.', place: 'pane', source: `// Volume with its simple moving average (SMAVG).
len = option(type=number, default=15, min=2, step=1, label="SMAVG length")
histogram($price.volume, title="Volume", color="rgba(200,205,214,0.55)")
line(sma($price.volume, len), title="SMAVG", color="#00cc00", lineWidth=2)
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

// The Academy's chart pictures (2026-12-21): invented numbers, but every chart must be possible in a real market, and the sums must match
// the answer. The rules: no bid resting above price, no ask below it, no trade at a price that was not reached, and candles that join up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

type Candle = [number, number, number, number, number];
interface Row { p: number; sold: number; bought: number; bid: number; ask: number }
interface Pic {
  kind: string; alt: string; cap: string; grid: number[]; level: number; side: 'bid' | 'ask'; mins: string[]; start: number; rest: number[]; traded: number[]; path: [number, number][];
  c: Candle[]; lines: { p: number; t: string }[]; marks: { i: number; t: string }[]; anchor: number; rows: Row[]; candle: [number, number, number, number]; step: number; mark: number; before: number; now: number;
  x: string[]; panes: { name: string; v: number[]; d: number[] }[]; v: number[];
}
interface Quiz { q: string; a: string; o: string[]; pic?: string }
const box = vm.createContext({ window: {} }) as { window: { RYUU_LESSONS: { id: string; quiz: Quiz[] }[]; RYUU_PICS: Record<string, Pic> }; picture(id: string): string; vwapOf(c: Candle[], from: number): ({ m: number; s: number } | null)[]; rsiOf(v: number[], n: number): (number | null)[] };
vm.runInContext(readFileSync('site/assets/academy-lessons.js', 'utf8'), box);
const code = readFileSync('site/assets/academy.js', 'utf8').match(/\/\/ <pictures>[^\n]*\n([\s\S]*)\/\/ <\/pictures>/)![1]!;
vm.runInContext(`var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); };\n${code}`, box);
const pics = box.window.RYUU_PICS, used = box.window.RYUU_LESSONS.flatMap(l => l.quiz.filter(q => q.pic).map(q => ({ ...q, lesson: l.id })));
const ask = (id: string): Quiz => used.find(q => q.pic === id)!;
const sum = (v: number[]): number => v.reduce((a, b) => a + b, 0);
const usd = (n: number): string => n.toLocaleString('en-US');

// What a resting order and the price may do together, minute by minute. Returns the broken rules.
function levelFaults(p: Pick<Pic, 'level' | 'side' | 'start' | 'rest' | 'traded' | 'path'>): string[] {
  const faults: string[] = [], [first, last] = [p.path[0]![0], p.path.at(-1)![0]];
  const at = (t: number): number => { const k = p.path.findIndex(q => q[0] >= t); if (k <= 0) return p.path[Math.max(k, 0)]![1]; const [a, b] = [p.path[k - 1]!, p.path[k]!]; return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); };
  p.rest.forEach((rest, i) => {
    const from = Math.max(i, first), to = Math.min(i + 1, last), prices = [at(from), at(to), ...p.path.filter(q => q[0] > from && q[0] < to).map(q => q[1])], lo = Math.min(...prices), hi = Math.max(...prices);
    const past = p.side === 'bid' ? lo < p.level - 1e-6 : hi > p.level + 1e-6;
    if (rest && past) faults.push(`minute ${i}: $${rest}M still rests at ${p.level} though price went through it`);
    if (p.traded[i] && (lo > p.level + 1e-6 || hi < p.level - 1e-6)) faults.push(`minute ${i}: a trade at ${p.level}, which price did not reach`);
    // Price can only go through once everything resting there has traded or left.
    if (past && p.traded[i]! > (i ? p.rest[i - 1]! : p.start) + 1e-6) faults.push(`minute ${i}: more traded than rested there`);
  });
  return faults;
}

test('every picture is used once, by a question, and every question names one that exists', () => {
  assert.deepEqual(Array.from(used, q => q.pic).sort(), Object.keys(pics).sort());
  assert.equal(used.length, 14);
});

test('every picture draws: the label, a description, and nothing outside the frame', () => {
  for (const id of Object.keys(pics)) {
    const html = box.picture(id);
    assert.match(html, /<figcaption>Illustration, invented numbers\. /, id);
    assert.ok(pics[id]!.alt.length > 60 && html.includes('aria-label="'), id);
    assert.doesNotMatch(html, /NaN|undefined|Infinity/, id);
    assert.doesNotMatch(pics[id]!.alt, /absorb|pulled|refill|bullish|bearish|diverg|MSB|BOS|SFP|accept|balance|liquidat/i, `${id}: the description must not give the answer away`);
    for (const [, x, y, anchor, text] of html.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)"[^>]*>([^<]*)</g)) {
      const w = text!.replace(/&\w+;/g, '.').length * 7.5, left = +x! - (anchor === 'end' ? w : anchor === 'middle' ? w / 2 : 0);
      assert.ok(left >= 0 && left + w <= 348 && +y! >= 8 && +y! <= 258, `${id}: "${text}" at ${x},${y}`);
    }
    for (const [, y] of html.matchAll(/<rect x="[\d.-]+" y="([\d.-]+)"/g)) assert.ok(+y! >= 0 && +y! <= 260, id);
  }
});

test('resting orders: none is left on the wrong side of price, and none trades before price gets there', () => {
  const levels = Object.entries(pics).filter(([, p]) => p.kind === 'level');
  assert.equal(levels.length, 2);
  for (const [id, p] of levels) {
    assert.deepEqual(levelFaults(p), [], id);
    assert.ok(p.rest.length === p.mins.length && p.traded.length === p.mins.length, id);
  }
  // The first draft of 'pulled', which could not happen: the rules must catch it. The same chart upside down is caught for asks.
  const draft = { level: 99900, side: 'bid' as const, start: 6, rest: [6, 6, 6, 6, 1, 1], traded: [0, 0, 0.1, 0.4, 0.7, 0], path: [[0.5, 99985], [1.5, 99970], [2.5, 99945], [3.5, 99915], [4.5, 99880], [5.5, 99850]] as [number, number][] };
  const faults = levelFaults(draft).join('\n');
  assert.match(faults, /minute 5: \$1M still rests/); assert.match(faults, /minute 2: a trade at 99900/);
  assert.deepEqual(levelFaults({ ...draft, side: 'ask', path: draft.path.map(([t, p]) => [t, 199800 - p]) }).length, levelFaults(draft).length);
});

test('the ladder: bids below asks, and market orders only at prices reached', () => {
  const p = pics.ladder!, bids = p.rows.filter(r => r.bid), asks = p.rows.filter(r => r.ask), best = Math.max(...bids.map(r => r.p));
  assert.ok(best < Math.min(...asks.map(r => r.p)));
  assert.equal(best, p.mark);
  for (const r of p.rows) {
    assert.ok(!(r.bid && r.ask), `${r.p}: a bid and an ask at one price`);
    if (r.p < p.mark) assert.equal(r.sold + r.bought, 0, `${r.p}: below the lowest price traded`);
  }
  p.rows.slice(1).forEach((r, i) => assert.equal(p.rows[i]!.p - r.p, 10));
  const row = p.rows.find(r => r.p === p.mark)!;
  assert.ok(ask('ladder').q.includes(`was ${p.before} BTC`) && ask('ladder').a.includes(`${row.sold} BTC was sold`) && ask('ladder').a.includes(`${row.bid} BTC still rests`));
  assert.ok(ask('ladder').a.includes(`so ${row.bid + row.sold - p.before} BTC of new bids`));
});

test('candles: the body is inside the wick, each opens where the last closed, and marked lines are where they say', () => {
  for (const [id, p] of Object.entries(pics).filter(([, x]) => x.kind === 'candles')) {
    p.c.forEach(([o, h, l, c, v], i) => {
      assert.ok(l <= Math.min(o, c) && h >= Math.max(o, c), `${id} candle ${i}`);
      if (i) assert.equal(o, p.c[i - 1]![3], `${id} candle ${i} opens at the last close`);
      if (p.anchor !== undefined) assert.ok(v > 0, `${id} candle ${i} has volume`);
    });
  }
});

test('the footprint: rows inside the candle, and its sums', () => {
  const { rows, candle: [o, h, l, c], step } = pics.footprint!, sold = sum(rows.map(r => r.sold)), bought = sum(rows.map(r => r.bought));
  assert.ok(c > o && l <= o && h >= c);
  assert.deepEqual([rows[0]!.p, rows.at(-1)!.p, rows.length], [h, l, (h - l) / step + 1]);
  assert.ok(ask('footprint').a.includes(`Sold ${sold}, bought ${bought}: the delta is −${sold - bought}`));
  assert.ok(sum(rows.slice(-3).map(r => r.sold)) > sold / 2);
});

test('the answers match their charts', () => {
  const abs = pics.absorbed!, traded = sum(abs.traded);
  assert.ok(ask('absorbed').a.includes(`$${traded}M was sold into a $${abs.start}M bid and $${abs.rest.at(-1)}M is still there, so $${abs.rest.at(-1)! - abs.start + traded}M of new bids`));
  assert.ok(Math.min(...abs.path.map(q => q[1])) === abs.level);
  const pul = pics.pulled!;
  assert.equal(pul.start - pul.rest[3]!, 5); assert.equal(sum(pul.traded), 1); assert.match(ask('pulled').a, /\$5M of the \$6M left at 14:03[\s\S]*last \$1M traded, at 14:04/);

  const [price, perp, spot] = pics.cvd!.panes, run = (d: number[]): number[] => d.map((_, i) => sum(d.slice(0, i + 1))), P = run(perp!.d), S = run(spot!.d);
  assert.ok(price!.v.at(-1)! > Math.max(...price!.v.slice(0, -1)) && price!.v[4] === Math.max(...price!.v.slice(0, 8)));
  assert.ok(ask('cvd').a.includes(`from +$${P[4]}M to +$${P.at(-1)}M`) && ask('cvd').a.includes(`from +$${S[4]}M to −$${-S.at(-1)!}M`));
  for (const id of ['cvd', 'oi']) for (const q of pics[id]!.panes) assert.equal((q.v ?? q.d).length, pics[id]!.x.length);
  const oi = pics.oi!.panes; assert.equal((oi[0]!.v.at(-1)! / oi[0]!.v[0]! - 1).toFixed(4), '-0.0300'); assert.deepEqual([oi[1]!.v[0], oi[1]!.v.at(-1)], [10, 9.1]);

  const prof = pics.profile!, rows = prof.rows as unknown as [number, number][], vol = new Map(rows), top = Math.max(...vol.values());
  assert.equal(vol.get(99600), top); for (const p of [99900, 100000, 100100]) assert.ok(vol.get(p)! < top / 4); assert.ok(vol.get(100300)! > vol.get(100200)! && vol.get(100300)! > vol.get(100400)!);
  assert.ok(prof.now > 99800 && prof.now < 99900);

  const acc = pics.accept!.c, inside = acc.slice(0, 7), after = acc.slice(8);
  assert.equal(Math.max(...inside.map(c => c[1])), 100000); assert.ok(acc[7]![3] > 100000 && after.length === 4 && after.every(c => c[2] > 100000)); assert.ok(Math.min(...after.map(c => c[4])) > Math.max(...inside.map(c => c[4])));

  const sfp = pics.sweep!; const [A, B] = sfp.marks.map(m => sfp.c[m.i]!), high = sfp.lines[0]!.p;
  assert.ok(A![1] > high && A![3] < high && B![3] > high && sfp.c.filter(c => c[1] > high && c[3] < high).length === 1); assert.ok(ask('sweep').a.includes(usd(A![3])) && ask('sweep').a.includes(usd(B![3])));

  const [one, two, three] = pics.gap!.marks.map(m => pics.gap!.c[m.i]!);
  assert.ok(one![1] < three![2]); assert.deepEqual([...ask('gap').o], [`${usd(one![1])} to ${usd(three![2])}`, `${usd(two![2])} to ${usd(two![1])}`, `${usd(one![2])} to ${usd(three![1])}`]);

  const msb = pics.msb!, line = msb.lines[0]!.p, end = msb.c.at(-1)!;
  assert.equal(msb.c[5]![2], line); assert.ok(line > msb.c[2]![2] && msb.c[7]![1] > msb.c[4]![1] && end[3] < line && msb.c.slice(5, -1).every(c => c[3] > line && c[2] >= line)); assert.ok(ask('msb').a.includes(usd(end[3])));
});

test('a number the answer quotes from a line chart can be read on the picture', () => {
  for (const [id, shown] of Object.entries({ oi: ['100,000', '97,000', '$10.0B', '$9.1B'], cvd: ['+$39M', '+$76M', '+$16M', '−$11M'], divergence: ['1: 99,450', '2: 99,400', '1: 20', '2: 30'] })) {
    for (const s of shown) assert.ok(box.picture(id).includes(`>${s}<`), `${id}: ${s}`);
  }
});

test('VWAP and RSI are worked out from the drawn prices, and the answers hold for them', () => {
  const typical = (c: Candle): number => (c[1] + c[2] + c[3]) / 3;
  const a = pics.avwap!, since = a.c.slice(a.anchor), hand = sum(since.map(c => typical(c) * c[4])) / sum(since.map(c => c[4])), av = box.vwapOf(a.c, a.anchor).at(-1)!.m;
  assert.ok(Math.abs(av - hand) < 1e-6 && Math.round(av / 10) * 10 === 99990 && a.c.at(-1)![3] < av);
  assert.equal(a.c[a.anchor]![2], Math.min(...a.c.map(c => c[2])));

  const b = pics.balance!, bands = box.vwapOf(b.c, 0), late = b.c.slice(-12);
  late.forEach((c, i) => { const w = bands[i + 4]!; assert.ok(Math.abs(c[3] - w.m) < w.s, `candle ${i + 4} closes inside the bands`); });
  assert.ok(Math.abs(bands.at(-1)!.m - bands[4]!.m) < 10);

  const d = pics.divergence!, [i, j] = d.marks as unknown as [number, number], r = box.rsiOf(d.v, 14);
  for (const k of [i, j]) assert.ok(d.v[k]! < d.v[k - 1]! && d.v[k]! < d.v[k + 1]!, 'a low');
  assert.ok(d.v[j]! < d.v[i]! && r[j]! > r[i]! + 5); assert.equal(d.v[j], Math.min(...d.v)); assert.equal(d.v[i], Math.min(...d.v.slice(0, j - 5)));
  assert.ok(ask('divergence').a.includes(`${usd(d.v[i]!)}, then ${usd(d.v[j]!)}`));
});

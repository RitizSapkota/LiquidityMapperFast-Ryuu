import test from 'node:test';
import assert from 'node:assert/strict';
import { availChips, gapLines } from '../src/app/replay/avail.ts';
import { DepthCover } from '../src/app/replay/depth-cover.ts';
import { ReplayFiles } from '../src/app/replay/files.ts';
import type { DataSource } from '../src/app/source.ts';

const M = 60_000, H = 3_600_000;

test('replay line: what each part of the chart shows at the moment replayed', () => {
  const all = availChips('yes', 'recorded');
  assert.deepEqual(all.map(c => c.text), ['Candles ✓', 'Heatmap ✓', 'Footprint/CVD ✓', 'DOM: not in replay']);
  assert.deepEqual(all.map(c => c.state), ['ok', 'ok', 'ok', 'off']);
  assert.equal(availChips('before', 'files')[1]!.text, 'Heatmap: not recorded this far back');
  assert.equal(availChips('gap', 'files')[1]!.text, 'Heatmap: gap in the recording');
  assert.equal(availChips(null, 'files')[2]!.text, 'Footprint/CVD ✓ (Binance trades)');
  assert.equal(availChips('yes', 'some')[2]!.text, 'Footprint/CVD: Binance only');
  assert.equal(availChips('yes', 'reading')[2]!.text, 'Footprint/CVD: reading…');
  assert.equal(availChips('yes', 'none')[2]!.text, 'Footprint/CVD: none for this time');
  assert.equal(availChips('yes', 'none')[2]!.state, 'off');
});

test('replay: words on the map only where part of it is blank', () => {
  assert.deepEqual(gapLines('yes', 'recorded'), []);
  assert.deepEqual(gapLines('yes', 'files'), []);
  assert.deepEqual(gapLines(null, 'reading'), []);
  assert.deepEqual(gapLines('before', 'none'), ['No heatmap recorded for this time', 'No footprint or CVD for this time']);
  assert.deepEqual(gapLines('gap', 'recorded'), ['No heatmap recorded for this time']);
  assert.deepEqual(gapLines('yes', 'some'), ['Footprint and CVD here: Binance markets only']);
});

test('depth cover: a recorded minute, a gap and an empty column', () => {
  const c = new DepthCover(), t0 = 1_797_400_000_000 - (1_797_400_000_000 % H);
  // Minute columns from t0 to t0+30m, then nothing for an hour, then one column with no book in it.
  const times = Array.from({ length: 31 }, (_, k) => t0 + k * M);
  c.note({ id: 'binance:BTCUSDT', times: [...times, t0 + 90 * M], counts: [...times.map(() => 12), 0] }, M);
  assert.equal(c.has(['binance:BTCUSDT'], t0 + 10 * M + 5_000), true);
  assert.equal(c.has(['binance:BTCUSDT'], t0 + 32 * M), true, 'a few minutes after the newest column');
  assert.equal(c.has(['binance:BTCUSDT'], t0 + 60 * M), false, 'in the gap');
  assert.equal(c.has(['binance:BTCUSDT'], t0 + 90 * M + 30_000), false, 'a column with no book holds nothing');
  assert.equal(c.has(['bybit:BTCUSDT'], t0 + 10 * M), false, 'another book');
  // An hour-long window holds every moment in it.
  c.note({ id: 'okx:BTC-USDT-SWAP', times: [t0 + 2 * H], counts: [40] }, H);
  assert.equal(c.has(['okx:BTC-USDT-SWAP'], t0 + 2 * H + 50 * M), true);
  assert.equal(c.has(['okx:BTC-USDT-SWAP'], t0 + 3 * H + 10 * M), false);
  c.clear();
  assert.equal(c.has(['binance:BTCUSDT'], t0 + 10 * M), false);
});

test('replay files: with no Binance market asked about, the line says there is none (Tester, 2026-12-20)', async () => {
  const now = Date.now(), hour = Math.floor(now / H) * H;
  // A source holding its last 48 hours whole: the hours it answers with 60 minutes each.
  const bars = Array.from({ length: 48 }, (_, k) => ({ t: hour - k * H, minutes: 60 }));
  const asked: string[] = [];
  const source = {
    kind: 'server',
    footprint: async (inst: string) => { asked.push(inst); return { bars, rowStep: 1 }; },
    flowMinutes: async (_ids: string[], from: number, to: number) => ({ from, to, instruments: [] }),
  } as unknown as DataSource;
  let binanceOn = true;
  const files = new ReplayFiles(source, { unitOf: () => 1, olderFirst: () => null, worker: () => null, shown: id => binanceOn || !id.startsWith('binance') });
  const at = hour - 5 * 24 * H;
  files.start(at);
  // The chart asks about Bybit and OKX only.
  await source.footprint('bybit:BTCUSDT,okx:BTC-USDT-SWAP', '15m', at - H, at + H, 1, [], undefined, false, false, 'high');
  files.tick(at, 10);
  await new Promise(r => setTimeout(r, 10));
  files.tick(at, 10);
  const note = files.note(at);
  assert.equal(note?.state, 'none');
  assert.match(note!.text, /no Binance market is on/);
  assert.equal(files.flowAt(at), 'none');
  assert.equal(files.flowAt(hour - 2 * H), 'recorded');
  // Then a Binance market is asked about, and later switched off: the line follows what is shown.
  await source.footprint('binance:BTCUSDT', '15m', at - H, at + H, 1, [], undefined, false, false, 'high');
  assert.equal(files.note(at)?.state, 'reading');
  binanceOn = false;
  assert.equal(files.note(at)?.state, 'none');
  files.stop();
});

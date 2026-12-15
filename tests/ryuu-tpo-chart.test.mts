import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tpoSessions, tpoStep, sessionMs } from '../src/app/tpo/chart.ts';
import type { CandleRow } from '../src/app/types.ts';

const day = Date.parse('2026-12-14T00:00:00Z'), m30 = 30 * 60_000;
// Four 30-minute bars: A 100-102, B 101-103, C 101-102, D 102-104 (row step 1).
const bars: CandleRow[] = [[day, 100, 102, 100, 101, 1], [day + m30, 101, 103, 101, 102, 1], [day + 2 * m30, 102, 102, 101, 101, 1], [day + 3 * m30, 101, 104, 102, 104, 1]];

test('TPO chart: letters per row, POC, value area, initial balance, open and close', () => {
  const [s] = tpoSessions(bars, m30, 1);
  assert.ok(s);
  assert.equal(s.t0, day); assert.equal(s.t1, day + 86_400_000); assert.equal(s.periods, 4);
  assert.deepEqual(s.rows.get(102), [0, 1, 2, 3]);
  assert.deepEqual(s.rows.get(104), [3]);
  assert.equal(s.poc, 102);
  assert.ok(s.val <= 101 && s.vah >= 102);
  assert.equal(s.ibLo, 100); assert.equal(s.ibHi, 103);
  assert.equal(s.open, 100); assert.equal(s.close, 104);
});

test('TPO chart: 5m bars fold into 30-minute letters; 4h bars make weekly sessions; the step rounds to 1-2-2.5-5', () => {
  const five = Array.from({ length: 12 }, (_, i): CandleRow => [day + i * 300_000, 100, 101, 100, 100, 1]);
  assert.equal(tpoSessions(five, 300_000, 1)[0]!.periods, 2);
  assert.equal(sessionMs(4 * 3_600_000), 7 * 86_400_000);
  assert.equal(tpoStep(1000, 600), 20);
  assert.equal(tpoStep(130, 600), 5);
  assert.equal(tpoStep(120, 600), 2.5);
});

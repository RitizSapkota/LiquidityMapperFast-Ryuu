import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { caughtUp, delayOf, delayed, pageNow, replayView, replaying, startDelay, startReplay, stopReplay, useClocks } from '../src/app/replay/clock.ts';
import { freeDelayMinutes } from '../src/app/delayed.ts';

const MIN = 60_000;

test('the free chart runs a fixed delay behind the market, and a replay on it never reaches live', () => {
  let perf = 0, real = 1_000 * MIN;
  useClocks(() => perf, () => real);
  try {
    assert.equal(replaying(), false);
    startDelay(5 * MIN);
    assert.ok(delayed() && replaying(), 'the delay counts as replaying, so every pane draws the past');
    assert.equal(delayOf(), 5 * MIN);
    assert.equal(pageNow(), real - 5 * MIN);
    real += 30_000; perf += 30_000;
    assert.equal(pageNow(), real - 5 * MIN, 'it moves on with the market, always 5 minutes behind');
    assert.deepEqual(replayView(), { from: -5 * MIN, speed: 1, playing: true });
    // A replay from an hour back at 300x is held at the delayed edge, and caught up there, not at live.
    startReplay(real - 60 * MIN, 300);
    perf += 60_000;
    assert.equal(pageNow(), real - 5 * MIN);
    assert.equal(caughtUp(), true);
    stopReplay();
    assert.ok(replaying(), 'leaving a replay goes back to the delay, not live');
    assert.equal(pageNow(), real - 5 * MIN);
  } finally { startDelay(0); stopReplay(); useClocks(() => performance.now(), () => Date.now()); }
  assert.equal(replaying(), false);
});

test('the delay comes from the page the server marks, never from the address outside development', () => {
  const root = (access?: string, delay?: string) => ({ dataset: { ...(access ? { access } : {}), ...(delay ? { delay } : {}) } }) as unknown as HTMLElement;
  assert.equal(freeDelayMinutes(root('delayed', '5'), '', false), 5);
  assert.equal(freeDelayMinutes(root('delayed', '15'), '', false), 15);
  assert.equal(freeDelayMinutes(root('delayed'), '', false), 5, 'no number: the 5-minute default');
  assert.equal(freeDelayMinutes(root('delayed', '999'), '', false), 60, 'held to an hour');
  assert.equal(freeDelayMinutes(root(), '?delayed=5', false), 0, 'a member page: live, whatever the address says');
  assert.equal(freeDelayMinutes(root('preview'), '', false), 0);
  assert.equal(freeDelayMinutes(root(), '?delayed=10', true), 10, 'development can try it');
});

test('the server opens the second chart, delayed, to visitors when the back office allows it, and keeps the terminal locked', () => {
  const mw = fs.readFileSync('functions/_middleware.js', 'utf8'), db = fs.readFileSync('functions/_lib/db.js', 'utf8');
  const office = fs.readFileSync('functions/api/office/[[path]].js', 'utf8'), html = fs.readFileSync('site/office.html', 'utf8');
  assert.match(db, /free_chart: 'on', free_delay: '5',/);
  assert.match(mw, /url\.searchParams\.get\('chart'\) === '2' && \(await settings\(env\)\)\.free_chart !== 'off'/);
  assert.match(mw, /res\.headers\.set\('X-Ryuu-Access', 'delayed'\)/);
  assert.match(mw, /if \(access === 'delayed'\) \{ el\.setAttribute\('data-delay'/);
  assert.match(office, /pick\('free_chart', \(v\) => \['on', 'off'\]\.includes\(v\)\);/);
  assert.match(office, /pick\('free_delay', \(v\) => \['1', '5', '10', '15', '30'\]\.includes\(v\)\);/);
  assert.match(html, /name="free_chart"/);
  assert.match(html, /name="free_delay"/);
});

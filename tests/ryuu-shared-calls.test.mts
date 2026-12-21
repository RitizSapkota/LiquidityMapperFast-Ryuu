import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedReader } from '../src/app/guide/shared-calls.ts';

test('parts that read the same answer share one call; it is asked again once old, and a failure is not kept', async () => {
  let clock = 0, calls = 0, fail = false;
  const read = sharedReader(async path => { calls++; if (fail) throw new Error('down'); return `${path}#${calls}`; }, () => clock);
  assert.deepEqual(await Promise.all([read('/a', 50), read('/a', 50), read('/a', 50)]), ['/a#1', '/a#1', '/a#1']);
  clock = 49; assert.equal(await read('/a', 50), '/a#1');
  clock = 50; assert.equal(await read('/a', 50), '/a#2');
  assert.equal(await read('/b', 50), '/b#3', 'each path on its own');
  clock = 200; fail = true; await assert.rejects(read('/a', 50));
  fail = false; assert.equal(await read('/a', 50), '/a#5', 'the next one asks again at once');
});

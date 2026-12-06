// Ryuu Capital's owner switch (src/app/ryuu.ts): with VITE_RYUU_PLUS_DATA off, no Plus layer is in force, whatever the membership says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ryuuPlusData, setRyuuPlusDataForTests } from '../src/app/ryuu.ts';
import { plusOn } from '../src/app/liq-view.ts';

test('outside a build the page runs as the original (Plus free); with the switch off no Plus layer is in force', () => {
  setRyuuPlusDataForTests(null);
  assert.equal(ryuuPlusData(), true, 'no import.meta.env in Node: the original behaviour');
  assert.equal(plusOn(), true, 'Plus is free in the original');
  setRyuuPlusDataForTests(false);
  try {
    assert.equal(plusOn(), false, 'switch off: Plus is not in force');
  } finally { setRyuuPlusDataForTests(null); }
});

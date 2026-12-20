import test from 'node:test';
import assert from 'node:assert/strict';
import { LabelBoard } from '../src/app/labels.ts';

test('the names at the lines\' right ends share one board: a name that would cover a kept one is left out, whoever drew the first', () => {
  const board = new LabelBoard();
  const pocAndPreviousLow = { x0: 300, x1: 360, y0: 93, y1: 107 };
  assert.equal(board.claim(pocAndPreviousLow), true, 'the Volume profile\'s name is first');
  assert.equal(board.claim({ x0: 310, x1: 375, y0: 93, y1: 107 }), false, 'a previous low at the same price: left out');
  assert.equal(board.claim({ x0: 250, x1: 320, y0: 100, y1: 114 }), false, 'a name just below, overlapping its corner');
  assert.equal(board.claim({ x0: 300, x1: 360, y0: 107, y1: 121 }), true, 'boxes that only touch do not cover each other');
  assert.equal(board.claim({ x0: 100, x1: 160, y0: 93, y1: 107 }), true, 'the same height further left is clear');
  assert.equal(board.claim({ x0: 300, x1: 360, y0: 150, y1: 164 }), true, 'another price');
  board.clear();
  assert.equal(board.claim(pocAndPreviousLow), true, 'a new frame starts empty');
});

test('a line drawn after the names runs only where no name on its row is: it stops short of each, widened by the pad', () => {
  const board = new LabelBoard();
  board.claim({ x0: 100, x1: 160, y0: 43, y1: 57 });
  board.claim({ x0: 300, x1: 380, y0: 44, y1: 56 });
  board.claim({ x0: 200, x1: 260, y0: 80, y1: 94 });   // another row
  assert.deepEqual(board.gaps(50, 0, 500), [[0, 97], [163, 297], [383, 500]]);
  assert.deepEqual(board.gaps(50, 0, 500, 0), [[0, 100], [160, 300], [380, 500]]);
  assert.deepEqual(board.gaps(70, 0, 500), [[0, 500]], 'a row clear of every name: the whole line');
  assert.deepEqual(board.gaps(50, 120, 330), [[163, 297]], 'starting and ending inside names');
  assert.deepEqual(board.gaps(50, 110, 150), [], 'all inside one name: nothing');
});

// Owner, 2026-12-21 (iPhone, ~390 px): the Academy header ran off the right edge, the Lesson menu read "(    0/26    )", and the
// order-book illustration cut its spread label off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('site/assets/site.css', 'utf8');
const academy = readFileSync('site/academy.html', 'utf8');
const walks = readFileSync('site/assets/walkthroughs.js', 'utf8');

test('every page header wraps its buttons on a phone, not only the front page', () => {
  const phone = css.match(/@media \(max-width: 640px\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(phone, /\n\s*\.nav \.wrap \{[^}]*flex-wrap: wrap/);
  assert.match(phone, /\n\s*\.nav-cta \{[^}]*flex-wrap: wrap/);
  assert.match(phone, /\.member-bar\.inline \{[^}]*flex-wrap: wrap/);
});

test('the Lesson menu count sits inside its brackets (one flex item, not three)', () => {
  assert.match(academy, /<summary><span>Lesson menu \(<span id="menu-n">[^<]*<\/span>\)<\/span><\/summary>/);
});

test('the order-book illustration leaves room for the spread label', () => {
  assert.match(walks, /maxW = Math\.min\(w \* 0\.5, w - x0 - \d+\)/);
});

test('the funding step fits a phone canvas, and the illustration buttons are 44 px tall on a phone', () => {
  assert.match(walks, /var narrow = w < \d+;/);
  assert.match(walks, /if \(narrow\) \{ text\(g, '0\.01% of the position each 8h', w - 8/);
  assert.match(css, /@media \(max-width: 900px\) \{ \.walk-btn \{ min-height: 44px; \} \}/);
});

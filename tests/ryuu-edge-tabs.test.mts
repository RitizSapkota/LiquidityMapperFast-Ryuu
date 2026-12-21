import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PALETTES, THEME_ORDER, chromeFor, contrastRatio, FRAME_STRENGTH } from '../src/app/theme.ts';

/** Ryuu (2026-12-21, owner: the edge tabs are "hardly visible"; "highlight them yellow in Wall St theme and same for all other themes too"). */
test('every theme\'s edge tabs read at 4.5:1 or more on the page, the panel, a face and a title strip; Wall St\'s are yellow', () => {
  const low: string[] = [];
  for (const id of THEME_ORDER) {
    const p = PALETTES[id]!, c = chromeFor(p, FRAME_STRENGTH[p.frame]);
    const worst = Math.min(contrastRatio(c.edgeTab, p.bg), contrastRatio(c.edgeTab, p.panel), contrastRatio(c.edgeTab, c.face), contrastRatio(c.edgeTab, c.title));
    if (worst < 4.5) low.push(`${id} ${c.edgeTab} ${worst.toFixed(2)}`);
  }
  assert.deepEqual(low, []);
  assert.equal(chromeFor(PALETTES.desk!, FRAME_STRENGTH[PALETTES.desk!.frame]).edgeTab, '#ffc940');
});

test('the tabs wear the colour unless the Office switches it off, on both edges and on a phone', () => {
  const css = fs.readFileSync('src/app/styles.css', 'utf8');
  assert.match(css, /:root:not\(\[data-ryuu-off~="edgetabs"\]\) :is\(\.edge-tab, \.wl-tab, \.tw-tab, \.ct-tab, \.dm-tab\) \{\n  color: var\(--edge-tab\);/);
  assert.match(css, /html\[data-layout\^="phone"\]:not\(\[data-ryuu-off~="edgetabs"\]\) :is\(\.dm-tab, \.ct-tab, \.tw-tab, \.wl-tab\) \{ --tab-c: var\(--edge-tab\); \}/);
  assert.match(fs.readFileSync('functions/_lib/db.js', 'utf8'), /flag_edgetabs: 'everyone'/);
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_edgetabs"/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PALETTES, THEME_ORDER, chromeFor, contrastRatio, FRAME_STRENGTH, mixHex, EDGE_WASH, EDGE_WASH_ON } from '../src/app/theme.ts';

/** Ryuu (2026-12-21, owner: the edge tabs are "hardly visible"; "highlight them yellow in Wall St theme and same for all other themes too"). */
test('every theme\'s edge tabs read at 4.5:1 or more on the page, the panel, a face and a title strip; Wall St\'s are yellow', () => {
  const low: string[] = [];
  for (const id of THEME_ORDER) {
    const p = PALETTES[id]!, c = chromeFor(p, FRAME_STRENGTH[p.frame]);
    // On the tab's own wash too, at rest and open, as styles.css paints it (Tester, 2026-12-21).
    const worst = Math.min(contrastRatio(c.edgeTab, p.bg), contrastRatio(c.edgeTab, p.panel), contrastRatio(c.edgeTab, c.face), contrastRatio(c.edgeTab, c.title),
      contrastRatio(c.edgeTab, mixHex(p.panel, c.edgeTab, EDGE_WASH)), contrastRatio(c.edgeTab, mixHex(p.panel, c.edgeTab, EDGE_WASH_ON)));
    if (worst < 4.5) low.push(`${id} ${c.edgeTab} ${worst.toFixed(2)}`);
  }
  assert.deepEqual(low, []);
  assert.equal(chromeFor(PALETTES.desk!, FRAME_STRENGTH[PALETTES.desk!.frame]).edgeTab, '#ffc940');
});

test('the tabs wear the colour unless the Office switches it off, on both edges and on a phone', () => {
  const css = fs.readFileSync('src/app/styles.css', 'utf8');
  assert.match(css, /:root:not\(\[data-ryuu-off~="edgetabs"\]\) \.edge-tab, :root:not\(\[data-ryuu-off~="edgetabs"\]\):not\(\[data-layout\^="phone"\]\) :is\(\.wl-tab, \.tw-tab, \.ct-tab, \.dm-tab\) \{\n  color: var\(--edge-tab\);/);
  // On a phone the bottom toolbar's four keep their own frame and icon colours (Tester, 2026-12-21).
  assert.doesNotMatch(css, /:root:not\(\[data-ryuu-off~="edgetabs"\]\) :is\([^)]*\.wl-tab/);
  // The phone's toolbar icons keep their own colours (Tester, 2026-12-21: they were never dim), and the washes are the ones the contrast is read on.
  assert.doesNotMatch(css, /--tab-c: var\(--edge-tab\)/);
  assert.match(css, /background: color-mix\(in srgb, var\(--edge-tab\) 9%, var\(--panel\)\)/);
  assert.match(css, /background: color-mix\(in srgb, var\(--edge-tab\) 16%, var\(--panel\)\)/);
  assert.match(fs.readFileSync('functions/_lib/db.js', 'utf8'), /flag_edgetabs: 'everyone'/);
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_edgetabs"/);
});

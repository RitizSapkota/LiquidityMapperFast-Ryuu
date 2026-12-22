// The top bar's last deck without the Plus button (Karl, 2026-11-30: "Since the plus feature got delayed, this part of the top bar has a gap
// ... Place the guide and author buttons in the same row"): the Guide and the Author share the first row, Install and the screenshot the
// second as halves, the screenshot taking the whole row where installing is not offered; while Plus is sold, and again under the tiers
// (`plusPlaced`, 2026-12-02), the old rows under `.deck-tools-plus`, which no rule of the free layout reaches.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLUS_FREE, PLUS_TIERS, plusPlaced, setPlusTiersForTests } from '../src/app/plus/config.ts';

const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), css = fs.readFileSync('src/app/styles.css', 'utf8');
const rule = (selector: string): string => css.split('\n').find(line => line.startsWith(`${selector} {`)) ?? '';

test('with Plus free the header is one row: News, Theme, Apps and Ryuu, the rest grouped inside Ryuu (Ryuu, 2026-12-09; 2026-12-14: Chart is the candle icon and Mix is in Markets)', () => {
  assert.equal(PLUS_FREE, true, 'Plus is free: the layout without its button is the one shown');
  assert.match(toolbar, /PLUS_FREE\s*\?\s*deck\('tools', ryuuLegend\(\), \[this\.#news, this\.#themeMenu\(\), appsMenu\(this\.store\), ryuuMenu\(\[this\.#simple, this\.#outlook, this\.#ask, this\.#alertsBtn, this\.#chart2, this\.#install\.root, this\.#shot, this\.#logSetup\], \[this\.#questions, this\.#guide, this\.#author\], unhosted\)\]\)/);
  // The clean chart is a candle icon at the bar's left, and the market filter, the venues and the venue mix one Markets drop-down.
  assert.match(toolbar, /deck\('market', t\('Market'\), \[\.\.\.\(PLUS_FREE \? \[chartIcon\(t\('Open the clean chart'\)\)\] : \[\]\), this\.#coin, \.\.\.star, this\.#market\], \[\.\.\.\(PLUS_FREE \? \[this\.#marketsMenu\(\)\] : \[this\.#scope, this\.#venuesButton!\]\)/);
  // Order flow, the indicators and Ryuu's overlays are one Indicators drop-down.
  assert.match(toolbar, /\? deck\('chart', t\('Chart'\), \[this\.#indicatorsMenu\(/);
  assert.match(toolbar, /:\s*deck\('tools', ryuuLegend\(this\.#flowBadge\), \[this\.#plus, this\.#questions, this\.#guide\], \[this\.#author, this\.#simple, this\.#chart2, this\.#outlook, this\.#news, this\.#ask, this\.#alertsBtn, this\.#install\.root, this\.#shot, this\.#logSetup, \.\.\.unhosted\]\)/, 'sold: as before');
  assert.match(toolbar, /tools\.classList\.toggle\('deck-tools-plus', !PLUS_FREE\);/);
});

test('the first row gives each name its own width, the second is halves, and the screenshot takes the whole row where installing is not offered', () => {
  assert.match(rule('.toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row'), /grid-template-columns: auto auto;/, 'never twice the longer name');
  assert.match(rule('.toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row:last-of-type'), /grid-template-columns: 1fr 1fr;/);
  assert.match(rule('.toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row:has(> button.install[hidden]) > button.icon-btn'), /grid-column: 1 \/ -1;/);
  assert.match(rule(':root:not([data-frame="bevel"]) .toolbar.cockpit .deck-tools:not(.deck-tools-plus) .deck-row:first-of-type > button'), /padding-inline: 3px;/, 'the names\' sides as the Panels deck\'s, the bevel frame its own');
});

test('the Plus layout keeps its own columns, and no rule of the free layout reaches it', () => {
  assert.match(rule('.toolbar.cockpit .deck-tools-plus .deck-row'), /grid-template-columns: minmax\(0, 1fr\) 24px 24px;/);
  assert.match(rule('.toolbar.cockpit .deck-tools-plus .deck-row:first-of-type'), /grid-template-columns: auto minmax\(0, 1fr\);/);
  assert.match(rule('.toolbar.cockpit .deck-tools-plus .deck-row:has(> button.install[hidden]) > .author-btn'), /grid-column: 1 \/ 3;/, 'the Author, by its class: a `:has()` rule ends in a class (app-css-has.test.mts)');
  const placing = css.split('\n').filter(line => /^(:root\S* )?\.toolbar\.cockpit \.deck-tools\b[^{]*\.deck-row[^{]*\{[^}]*(grid-template-columns|grid-column|padding)/.test(line));
  // The marks' own boxes (no sides: icons) are the same in both layouts; every other rule that places the rows names its layout.
  const scoped = placing.filter(line => !line.startsWith('.toolbar.cockpit .deck-tools .deck-row > button'));
  assert.equal(scoped.length, 8, scoped.join('\n'));
  for (const line of scoped) assert.match(line, /\.deck-tools(:not\(\.deck-tools-plus\)|-plus) /, line);
});

test('the watchlist star stays beside the coin on a bar the person arranged, while it is arranged and after', () => {
  const custom = /#buildCustomDecks\(spec: BarSpec[\s\S]*?if \(d\.id === 'time'\)/.exec(fs.readFileSync('src/app/toolbar.ts', 'utf8'))?.[0] ?? '';
  assert.match(custom, /'bar-market-pair' \}, this\.#coin, \.\.\.star, this\.#market\)/);
  assert.match(custom, /\[pair\] : \[this\.#coin, \.\.\.star, this\.#market\]/);
});

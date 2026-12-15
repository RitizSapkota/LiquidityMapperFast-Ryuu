// Plus was free for now (owner's decision, 2026-11-24; the pages said so from 2026-12-01). At the launch of the tiers the pages a visitor reads
// (the terms, privacy and refund pages, the Plus page's description, the guide's Plus section) say Plus is a membership on Patreon, which takes
// its payments and refunds, and name no other seller. The app keeps its free-for-now words for the state without the tiers (PLUS_TIERS
// false): the Plus page then says "Free for now" and offers nothing to buy, activate or bring back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUS_FREE, plusFree, plusTiers } from '../src/app/plus/config.ts';
import { availability } from '../src/app/plus/present.ts';
import { SECTIONS } from '../src/app/guide/content.ts';

const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
/** A page's words as a visitor gets them: without its HTML comments (notes for whoever edits the file). */
const visible = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');
// Ryuu Capital fork: terms, privacy and refunds are Ryuu Capital's own pages (the membership's), so only the Plus page is held to Plus's rules.
test('while Plus is free, the pages a visitor reads name no seller and say Plus is free for now', { skip: !PLUS_FREE }, () => {
  for (const file of ['src/app/plus/index.html']) {
    const html = visible(read(file));
    assert.ok(!/Paddle|Merchant of Record|seller of record/i.test(html), `${file} names another seller`);
    // Ryuu Capital: Plus comes with the Ryuu membership. The page sends anyone it does not serve to /join (page.ts) and names no Patreon.
    assert.ok(!/Patreon/.test(html), `${file} names Patreon`);
    assert.match(read('src/app/plus/page.ts'), /if \(!ryuuPlusData\(\)\) \{ document\.documentElement\.hidden = true; location\.replace\('\/join'\); \}/);
  }
  const plus = SECTIONS.find(s => s.id === 'plus');
  assert.ok(plus, 'the guide keeps its Plus section (links point to its id)');
  assert.equal(plus.title, 'Plus');
  const words = plus.blocks.map(b => (b as { text?: string }).text ?? '').join(' ');
  assert.match(words, /\$10 a month through Patreon/);
  assert.match(words, /It adds five things: the whole history, trader groups side by side, trade history on the chart, \+PnL positions, and self-healing local history\./);
  assert.ok(!/free for now|Paddle|checkout|receipt/i.test(words), 'the guide\'s Plus section sells nothing but the membership');
});

test('while Plus is free without the tiers, the Plus page says "Free for now" and offers no price, key or receipt', () => {
  if (plusFree() && !plusTiers()) assert.equal(availability(), 'Free for now');
  const source = read('src/app/plus/page.ts');
  // The hero: the pill alone; no price, no "Activate a key", no "Plus is on", no row at the end of the page.
  assert.match(source, /function drawTop\(buying: boolean\): void \{\s*\/\/[^\n]*\n\s*if \(plusFree\(\)\) \{\s*if \(pricePill\) pricePill\.hidden = false;\s*for \(const part of \[onPill, cta, top, topFine, endBox\]\) part\.hidden = true;\s*return;\s*\}/);
  // Under the hero: one section, in place of the membership, the not-on-sale section and the key box.
  assert.match(source, /function drawRest\(buying: boolean\): void \{\s*\/\/[^\n]*\n\s*if \(plusFree\(\)\) \{ rest\.replaceChildren\(freeSection\(\)\); return; \}/);
  const section = source.slice(source.indexOf('function freeSection()'), source.indexOf('function drawTop('));
  assert.match(section, /t\('Free for now'\)/);
  assert.match(section, /t\('Everything Plus opens is in the map for everyone, with no key and no payment\.'\)/);
  assert.match(section, /el\('a', \{ class: 'go', href: '\.\.\/', textContent: t\('Open the map'\) \}\)/);
  assert.ok(!/el\('button'|el\('input'|el\('form'/.test(section), 'nothing to press or type');
  // The foot: no strip with "Cancel anytime", and no seller to write to about a payment (under the tiers the strip and Patreon's line).
  assert.match(source, /foot\.append\(\.\.\.\(plusFree\(\) && !plusTiers\(\) \? \[\] : \[trust\(\)\]\),/);
  assert.match(source, /plusFree\(\) \? t\('Questions about the page: \{email\}\.', \{ email: PLUS_CONTACT \}\)/);
  // What Plus adds: no "Without Plus, the last 7 days" while there is no without (under the tiers there is again).
  assert.match(read('src/app/plus/present.ts'), /since\.textContent = plusFree\(\) && !plusTiers\(\)\s*\? \(first !== null \? t\('Every snapshot since \{date\}, about every half hour\.', \{ date: day\(first\) \}\) : t\('Every snapshot since recording began, about every half hour\.'\)\)/);
});

test('the free texts are said in every language, with their placeholders, and none names a seller', () => {
  const texts = ['Free for now', 'Everything Plus opens is in the map for everyone, with no key and no payment.', 'Every snapshot since {date}, about every half hour.',
    'Every snapshot since recording began, about every half hour.', 'Questions about the page: {email}.'];
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh']) {
    const pack = JSON.parse(read(`src/app/i18n/${lang}.json`)) as Record<string, string>;
    for (const text of texts) {
      const said = pack[text];
      assert.ok(said && said !== text, `${lang}: ${text}`);
      assert.ok(!/Paddle/.test(said), `${lang}: ${text}`);
      for (const holder of text.match(/\{\w+\}/g) ?? []) assert.ok(said.includes(holder), `${lang}: ${text} keeps ${holder}`);
    }
  }
});

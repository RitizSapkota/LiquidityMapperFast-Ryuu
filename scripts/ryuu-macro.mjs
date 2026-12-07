// Ryuu Capital (2026-12-07): writes site/data/macro.json, the released BLS figures (CPI, payrolls, unemployment) read from this machine on
// each publish, so /api/macro has them even when BLS's shared keyless allowance has run out for Cloudflare. If BLS cannot be read the last
// file stays.
import { writeFileSync, mkdirSync } from 'node:fs';
import { bls } from '../functions/_lib/bls.js';
try {
  const v = await bls(process.env.BLS_API_KEY);
  mkdirSync('site/data', { recursive: true });
  writeFileSync('site/data/macro.json', JSON.stringify(v));
  console.log(`> Macro: ${Object.keys(v.cpi).length} CPI months, ${Object.keys(v.nfp).length} payroll months from BLS.`);
} catch (e) { console.warn(`! Macro: BLS not read (${e.message}); keeping the last file.`); }

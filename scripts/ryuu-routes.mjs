// Ryuu Capital (2026-12-21): out/_routes.json: the files Cloudflare may serve without running our code, so they do not count towards the daily
// request limit. Each is named in full (never a pattern), and only if the access rules in functions/_middleware.js would hand it to a visitor
// even with every product set to members only. Run by deploy.ps1 after out\ is assembled. Cloudflare takes at most 100 rules.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function openFiles(out, max = 99) {
  const { onRequest } = await import(pathToFileURL(path.resolve('functions/_middleware.js')).href);
  const { DEFAULTS, settings } = await import(pathToFileURL(path.resolve('functions/_lib/db.js')).href);
  const strict = [...Object.keys(DEFAULTS).filter((k) => k.startsWith('gate_')).map((key) => ({ key, value: 'members' })), { key: 'terminal_paywall', value: 'on' }];
  const st = { bind: () => st, first: async () => null, run: async () => ({ meta: {} }), all: async () => ({ results: strict }) };
  const env = { RYUU_DB: { prepare: () => st, batch: async (l) => l.map(() => ({ results: [] })) } };
  // Stop rather than guess: the list is only right while the strict settings above are the ones in use.
  const now = await settings(env);
  if (strict.some((r) => now[r.key] !== r.value)) throw new Error('the strict settings were not applied');
  const files = [];
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else files.push([`/${path.relative(out, p).replace(/\\/g, '/')}`, fs.statSync(p).size]); } };
  walk(out);
  const open = [];
  for (const [p, size] of files) {
    if (!/^\/(assets|terminal\/assets)\/[A-Za-z0-9_.-]+\.(js|css|svg|png|webp|woff2?|wasm)$|^\/(favicon|apple-touch-icon)[A-Za-z0-9-]*\.(ico|svg|png)$/.test(p)) continue;
    if (/^\/assets\/office/.test(p)) continue;   // the Back Office's files stay behind our code
    let served = false;
    await onRequest({ request: new Request(`https://ryuucapital.xyz${p}`), env, next: async () => { served = true; return new Response('x'); } });
    if (served) open.push([p, size]);
  }
  // The site's own files first (every page loads them), then the terminal's, largest first: its main script, styles and big parts.
  const rank = ([p]) => (p.startsWith('/terminal/') ? 1 : 0);
  return open.sort((a, b) => rank(a) - rank(b) || b[1] - a[1]).slice(0, max).map(([p]) => p);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2] || 'out', exclude = await openFiles(out);
  fs.writeFileSync(path.join(out, '_routes.json'), JSON.stringify({ version: 1, include: ['/*'], exclude }, null, 1));
  console.log(`_routes.json: ${exclude.length} files served without running our code.`);
}

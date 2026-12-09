// Ryuu Capital (2026-12-09, directive 21 §7): the last build step before publishing (deploy.ps1). Works on out\ only, never on site\:
// - the site's own scripts and styles are minified: no comments, no console.log or debugger, short local names;
// - HTML comments (internal notes) are removed from every page;
// - the build fails if a source map, a .git or .env file, or an internal document is about to go out.
// The terminal's bundle (out\terminal\assets) is already minified by Vite with the same rules (vite.config.mts).
// Licence notices stay: the MIT notices are on /licenses and in the terminal's About panel, which this step does not touch.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { transform } from 'esbuild';
import { createHash } from 'node:crypto';

const OUT = 'out';
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(OUT);
// terminal/script-reference.md is the script language's published reference (the guide's Copy for AI points to it).
const banned = files.filter((f) => !/^terminal[\\/]script-reference\.md$/.test(relative(OUT, f)) && /\.map$|(^|[\\/])\.git([\\/]|$)|(^|[\\/])\.env|\.md$|(^|[\\/])docs[\\/]/i.test(relative(OUT, f)));
if (banned.length) { console.error('! Refusing to publish internal files:', banned.join(', ')); process.exit(1); }

let js = 0, css = 0, html = 0, saved = 0;
for (const f of files) {
  const rel = relative(OUT, f).replace(/\\/g, '/');
  const ext = extname(f).toLowerCase();
  if (rel.startsWith('terminal/assets/')) continue;   // Vite's own output
  const src = readFileSync(f, 'utf8');
  let out = src;
  if (ext === '.js' || ext === '.mjs') {
    out = (await transform(src, { loader: 'js', minify: true, legalComments: 'none', drop: ['debugger'], pure: ['console.log', 'console.debug'], target: 'es2020' })).code; js++;
  } else if (ext === '.css') {
    out = (await transform(src, { loader: 'css', minify: true, legalComments: 'none' })).code; css++;
  } else if (ext === '.html') {
    out = src.replace(/<!--(?!\[if)[\s\S]*?-->/g, ''); html++;
  } else continue;
  saved += src.length - out.length;
  writeFileSync(f, out);
}
// Directive 25 §1.1: every page links its scripts and styles with a fingerprint of their content (assets/site.css?v=1a2b3c4d), so a
// browser holding an older copy fetches the new one the moment a publish changes it.
const tag = {};
for (const f of walk(OUT)) { const rel = relative(OUT, f).replace(/\\/g, '/'); if (/^assets\/[^/]+\.(js|css)$/.test(rel)) tag[rel] = createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 10); }
let tagged = 0;
for (const f of walk(OUT).filter((p) => extname(p).toLowerCase() === '.html')) {
  const src = readFileSync(f, 'utf8');
  const out = src.replace(/((?:href|src)=")(\/?)(assets\/[\w.-]+\.(?:js|css))(")/g, (m, a, slash, p, z) => tag[p] ? (tagged++, `${a}${slash}${p}?v=${tag[p]}${z}`) : m);
  if (out !== src) writeFileSync(f, out);
}
console.log(`> Versioned ${tagged} script and style links.`);
console.log(`> Hardened out\\: ${js} scripts and ${css} styles minified, comments removed from ${html} pages (${Math.round(saved / 1024)} KB smaller); no source maps or internal files.`);

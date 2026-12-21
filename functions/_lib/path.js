// Ryuu Capital (2026-12-21): one spelling per address, for the access rules in functions/_middleware.js.
// url.pathname keeps percent-encoding, while Cloudflare's file server decodes it before it looks for the file: /%6Dembers is served as
// /members, so a rule tested against the raw path let it through. The rules test this instead. It is only ever for deciding who may
// open an address; the request itself goes on unchanged.

/** The address as a file server may read it: decoded (repeatedly), one kind of slash, no doubled slashes or dot segments, lower case.
 *  null when it cannot be read as an address at all; the caller refuses those. */
export function rulePath(pathname) {
  let p = String(pathname);
  for (let i = 0; ; i++) {
    let d;
    try { d = decodeURIComponent(p); } catch { return null; }
    if (d === p) break;
    if (i >= 4) return null; // encoded over and over: nobody types that
    p = d;
  }
  if (/[\u0000-\u001f\u007f]/.test(p)) return null;
  p = p.replace(/\\/g, '/');
  const slash = /\/\.{0,2}$/.test(p), out = [];
  for (const part of p.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop(); else out.push(part);
  }
  return ('/' + out.join('/') + (slash && out.length ? '/' : '')).toLowerCase();
}

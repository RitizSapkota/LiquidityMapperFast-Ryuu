// For the ryuu-*.test files that run the real Pages Functions: an in-memory database that behaves as D1 does, a cache, and small helpers.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const fn = (p: string): Promise<any> => import(pathToFileURL(path.resolve('functions', p)).href);
export function d1(): any {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql: string, args: unknown[] = []): any => {
    const a = args as never[];
    return { sql, args, bind: (...x: unknown[]) => stmt(sql, x), first: async () => db.prepare(sql).get(...a) ?? null, all: async () => ({ results: db.prepare(sql).all(...a) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) };
  };
  const batch = async (l: any[]): Promise<any[]> => {
    db.exec('BEGIN');
    try { const out = l.map((x) => ({ results: db.prepare(x.sql).all(...(x.args as never[])) })); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  return { prepare: (s: string) => stmt(s), batch, raw: db };
}
export function useCache(): Map<string, Response> {
  const kept = new Map<string, Response>();
  (globalThis as any).caches = { default: { match: async (r: Request) => kept.get(r.url)?.clone(), put: async (r: Request, v: Response) => { kept.set(r.url, v); }, delete: async () => true } };
  return kept;
}
export const answer = (b: unknown, s = 200): Response => new Response(JSON.stringify(b), { status: s });
/** The cookie `name` an answer sets, as the browser would send it back. */
export const cookieIn = (r: Response, name = 'ryuu_member'): string => r.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0] ?? '';
export const rq = (p: string, cookie = '', body?: unknown, extra: Record<string, string> = {}): Request => new Request(`https://ryuu.test${p}`, {
  method: body === undefined ? 'GET' : 'POST', headers: { ...(cookie ? { Cookie: cookie } : {}), ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
export const later = (ms = 4): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Ryuu Capital (2026-12-21): the scheduled jobs' door and their record. With the CRON_SECRET secret set in Cloudflare Pages (and the same one in
// the two cron Workers), only they can start a job; without it the jobs stay open as before: harmless to repeat, and they answer nothing but ok.
import { sameText } from './db.js';

export async function cronAllowed(env, request) {
  return !env.CRON_SECRET || sameText(request.headers.get('Authorization') || '', `Bearer ${env.CRON_SECRET}`);
}
/** When a job last worked and last failed, for Back Office, Health. */
export async function cronRecord(d, name, ok, note = '') {
  if (d) await d.prepare('INSERT INTO cache (key, at, value) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET at = ?2, value = ?3').bind(`cron_${name}_${ok ? 'ok' : 'bad'}`, Date.now(), String(note).slice(0, 300)).run().catch(() => {});
}

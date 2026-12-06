// What a verified Whop event does: a first payment sends the Ryuu Capital welcome email, once per payment. Kept apart from the HTTP
// server so the tests can drive it with plain objects.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderWelcome } from './email.mjs';

/** Charges that start a membership. Renewals (`subscription_cycle`), plan changes and add-ons send nothing. */
export const FIRST_PAYMENT = new Set(['subscription_create', 'one_time']);

/** The settings, from the environment. */
export function settings(env = process.env) {
  const site = (env.SITE_URL || 'https://ryuucapital.example').replace(/\/+$/, '');
  return {
    site,
    from: env.EMAIL_FROM || 'Ryuu Capital <onboarding@resend.dev>',
    replyTo: env.EMAIL_REPLY_TO || env.SUPPORT_EMAIL || '',
    support: env.SUPPORT_EMAIL || 'support@ryuucapital.example',
    resendKey: env.RESEND_API_KEY || '',
    dryRun: env.DRY_RUN === '1' || !env.RESEND_API_KEY,
    outbox: env.OUTBOX_DIR || join(process.cwd(), 'outbox'),
    sentFile: env.SENT_FILE || join(process.cwd(), 'sent.json'),
    links: {
      siteUrl: `${site}/`,
      logoUrl: env.LOGO_URL || `${site}/assets/logo-email.png`,
      discordUrl: env.DISCORD_URL || `${site}/discord.html`,
      terminalUrl: env.TERMINAL_URL || `${site}/members.html#terminal`,
      academyUrl: env.ACADEMY_URL || `${site}/members.html#academy`,
      supportEmail: env.SUPPORT_EMAIL || 'support@ryuucapital.example',
    },
  };
}

/** Payment ids already welcomed, kept in a small file so a restart or a Whop retry never sends twice. */
async function loadSent(file) { try { return new Set(JSON.parse(await readFile(file, 'utf8'))); } catch { return new Set(); } }
async function saveSent(file, sent) { await writeFile(file, JSON.stringify([...sent].slice(-5000)), 'utf8'); }

async function deliver(cfg, to, mail, key) {
  if (cfg.dryRun) {
    await mkdir(cfg.outbox, { recursive: true });
    const file = join(cfg.outbox, `${key}.html`);
    await writeFile(file, mail.html, 'utf8');
    return { dryRun: true, file };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `welcome-${key}` },
    body: JSON.stringify({ from: cfg.from, to: [to], subject: mail.subject, html: mail.html, text: mail.text, ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}) }),
  });
  if (!res.ok) throw new Error(`email service answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { dryRun: false, id: (await res.json()).id };
}

/**
 * Handle one verified event. Returns what happened, for the log and the tests.
 * @param {{ type: string, data?: Record<string, any> }} event
 */
export async function handleEvent(event, cfg = settings()) {
  if (event?.type !== 'payment.succeeded') return { action: 'ignored', reason: `event ${event?.type}` };
  const p = event.data ?? {};
  if (!FIRST_PAYMENT.has(p.billing_reason)) return { action: 'ignored', reason: `billing reason ${p.billing_reason}` };
  const to = typeof p.customer_email === 'string' ? p.customer_email.trim() : '';
  if (!to) return { action: 'skipped', reason: 'no buyer email (the Whop key needs member:email:read)' };
  const key = String(p.id || '');
  if (!key) return { action: 'skipped', reason: 'payment without an id' };
  const sent = await loadSent(cfg.sentFile);
  if (sent.has(key)) return { action: 'skipped', reason: 'already welcomed' };
  const result = await deliver(cfg, to, renderWelcome(cfg.links), key);
  sent.add(key); await saveSent(cfg.sentFile, sent);
  return { action: 'sent', to, ...result };
}

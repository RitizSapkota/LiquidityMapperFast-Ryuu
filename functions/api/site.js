// Ryuu Capital (2026-12-06): GET /api/site: what the public pages and the terminal need from the back office's settings:
// the announcement bar, whether Astraeus is live, who may switch on Astraeus Alerts, and the feature switches. Cached for a minute.
import { settings } from '../_lib/db.js';

export async function onRequestGet({ env }) {
  const s = await settings(env);
  const body = {
    announce: s.announce_on === 'on' && s.announce_text ? { text: s.announce_text, level: s.announce_level, link: s.announce_link } : null,
    astraeus: env.ANTHROPIC_API_KEY && (s.astraeus === 'on' || !s._db) ? 'on' : 'soon',
    alerts: s.alerts_access === 'everyone' ? 'everyone' : 'members',
    heroVideo: s.hero_video || '',
    // Directive 21 §6.2-6.3: the tour's poster, the hero's text (empty: the page's own) and the Academy editor's lessons.
    tourPoster: s.tour_poster || '', heroTitle: s.hero_title || '', heroLead: s.hero_lead || '',
    academy: (() => { try { return JSON.parse(s.academy_cms || '{}'); } catch { return {}; } })(),
    videos: (() => { try { return Object.fromEntries(Object.entries(JSON.parse(s.academy_videos || '{}')).filter(([, u]) => u)); } catch { return {}; } })(),
    // Directive 16 §2.2: who runs the site (UK E-Commerce Regulations), for every page's footer. Empty fields are left out.
    business: { name: s.biz_name || '', number: s.biz_number || '', address: s.biz_address || '', email: s.support_email || 'support@ryuucapital.xyz' },
    // Ryuu (2026-12-10): the "I am human" check's public key, only while it is on and its secret is set (assets/human.js).
    human: s.turnstile_on === 'on' && s.turnstile_site_key && env.TURNSTILE_SECRET ? { key: s.turnstile_site_key } : null,
    // Ryuu (2026-12-14): the heatmap's look for a browser that has not chosen one (src/app/heat-default.ts).
    heatDefault: ['thermal-walls', 'thermal', 'ryuu', 'classic'].includes(s.heat_default) ? s.heat_default : 'thermal-walls',
    flags: Object.fromEntries(Object.keys(s).filter((k) => k.startsWith('flag_')).map((k) => [k.slice(5), s[k]])),
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
}

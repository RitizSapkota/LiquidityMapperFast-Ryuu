import { el } from '../dom.ts';

/**
 * Ryuu Capital (2026-12-06): the announcement the owner sets in the back office (Site tab), shown over the terminal until it is closed.
 * A closed message stays closed; a new message shows again.
 */
export function showAnnouncement(): void {
  void fetch('/api/site').then(r => r.ok ? r.json() as Promise<{ announce: { text: string; level: string; link: string } | null }> : null).then(site => {
    const a = site?.announce;
    if (!a) return;
    const id = `${a.level}|${a.text}|${a.link}`;
    try { if (localStorage.getItem('hlm-ryuu-announce') === id) return; } catch { /* shown */ }
    const close = el('button', { type: 'button', textContent: '✕', ariaLabel: 'Close the announcement' });
    const bar = el('div', { class: `ry-announce ${a.level}`, role: 'status' }, el('span', { textContent: a.text }),
      ...(/^(https:\/\/|\/)/.test(a.link) ? [el('a', { href: a.link, target: a.link.startsWith('/') ? '_self' : '_blank', rel: 'noopener noreferrer', textContent: 'More →' })] : []), close);
    close.onclick = () => { bar.remove(); try { localStorage.setItem('hlm-ryuu-announce', id); } catch { /* closed for this view */ } };
    document.body.append(bar);
  }).catch(() => {});
}

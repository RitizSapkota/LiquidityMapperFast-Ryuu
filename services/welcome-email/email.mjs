// The Ryuu Capital welcome email: subject, HTML and plain text. Table layout and inline styles, because email clients ignore most CSS.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * @param {{ siteUrl: string, logoUrl: string, chatUrl: string, terminalUrl: string, academyUrl: string, supportEmail: string }} o
 */
export function renderWelcome(o) {
  const subject = 'Welcome to Ryuu Capital: your desk is open';
  const text = [
    'Welcome to Ryuu Capital.',
    '',
    'Your membership is active. Three steps to get started:',
    '',
    `1. Say hello in the members' desk chat: ${o.chatUrl}`,
    '   Our own chat inside the member area and the terminal; access stays while your membership does.',
    `2. Open the Ryuu Terminal: ${o.terminalUrl}`,
    `3. Start Ryuu Academy: ${o.academyUrl}`,
    '',
    `Questions? Reply to this email or write to ${o.supportEmail}.`,
    '',
    'Nothing from Ryuu Capital is financial advice.',
    'Ryuu Capital',
  ].join('\n');

  const button = (href, label, primary) => `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center" bgcolor="${primary ? '#2bffb0' : '#10141d'}" style="border-radius:999px;${primary ? '' : 'border:1px solid #2a3242;'}">
      <a href="${esc(href)}" style="display:inline-block;padding:14px 28px;font:600 15px/1 'Segoe UI',Arial,sans-serif;color:${primary ? '#04110c' : '#e8edf7'};text-decoration:none;border-radius:999px;">${esc(label)}</a>
    </td></tr></table>`;

  const step = (n, title, body) => `
    <tr><td style="padding:0 0 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0e15;border:1px solid #1c2230;border-radius:12px;">
        <tr>
          <td width="54" valign="top" style="padding:16px 0 16px 16px;"><div style="width:34px;height:34px;line-height:34px;text-align:center;border-radius:9px;background:#0f2a22;color:#2bffb0;font:700 13px Consolas,monospace;">${n}</div></td>
          <td style="padding:16px 16px 16px 4px;font:15px/1.5 'Segoe UI',Arial,sans-serif;color:#e8edf7;"><b>${esc(title)}</b><br><span style="color:#8f99ad;font-size:14px;">${esc(body)}</span></td>
        </tr>
      </table>
    </td></tr>`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#07090e;">
  <div style="display:none;max-height:0;overflow:hidden;">Your membership is active. Join the members' desk chat and open the Ryuu Terminal.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#07090e"><tr><td align="center" style="padding:36px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
      <tr><td align="center" style="padding:0 0 26px;">
        <a href="${esc(o.siteUrl)}" style="text-decoration:none;"><img src="${esc(o.logoUrl)}" width="76" height="76" alt="Ryuu Capital" style="display:block;margin:0 auto 14px;border:0;"></a>
        <div style="font:600 18px/1 'Segoe UI',Arial,sans-serif;letter-spacing:.32em;color:#e8edf7;">RYUU <span style="color:#2bffb0;letter-spacing:0;">竜</span></div>
        <div style="font:500 10px/1 Consolas,monospace;letter-spacing:.62em;color:#8f99ad;margin-top:8px;">CAPITAL</div>
      </td></tr>
      <tr><td style="background:#0b0e15;border:1px solid #1c2230;border-radius:18px;padding:34px 30px;">
        <div style="font:600 11px/1 Consolas,monospace;letter-spacing:.28em;color:#2bffb0;">// MEMBERSHIP ACTIVE</div>
        <h1 style="margin:14px 0 12px;font:700 28px/1.15 'Segoe UI',Arial,sans-serif;color:#e8edf7;">Welcome to Ryuu Capital.</h1>
        <p style="margin:0 0 24px;font:16px/1.6 'Segoe UI',Arial,sans-serif;color:#aeb7c8;">Your membership is confirmed. Here is everything you need to get started.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${step('01', 'Join the desk chat', 'Our members-only chat, in the member area and the terminal\'s Chat tab. Access stays while your membership does.')}
          ${step('02', 'Open the Ryuu Terminal', 'Pick your design from the Theme buttons in the toolbar.')}
          ${step('03', 'Start Ryuu Academy', 'Lessons from reading the heatmap to execution.')}
        </table>
        <div style="height:14px;"></div>
        ${button(o.chatUrl, 'Open the desk chat', true)}
        <div style="height:12px;"></div>
        ${button(o.terminalUrl, 'Open the terminal', false)}
      </td></tr>
      <tr><td align="center" style="padding:24px 10px 0;font:12px/1.7 'Segoe UI',Arial,sans-serif;color:#6b7488;">
        Questions? Reply to this email or write to <a href="mailto:${esc(o.supportEmail)}" style="color:#3ad8ff;">${esc(o.supportEmail)}</a>.<br>
        Nothing from Ryuu Capital is financial advice.<br>© Ryuu Capital
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;

  return { subject, html, text };
}

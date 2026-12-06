// Ryuu Capital welcome-email server: POST /webhooks/whop. Verifies Whop's signature on the raw body, answers at once (Whop retries
// anything slower than 5 s), then handles the event. GET /health answers ok.
import { createServer } from 'node:http';
import { unwrapWebhook } from '@whop/sdk/helpers';
import { handleEvent, settings } from './handler.mjs';

const SECRET = process.env.WHOP_WEBHOOK_SECRET || '';
const PORT = Number(process.env.PORT || 8790);
const MAX_BODY = 1_000_000;
if (!SECRET) { console.error('WHOP_WEBHOOK_SECRET is not set (the ws_ secret Whop gave when the webhook was made). Refusing to start.'); process.exit(1); }
const cfg = settings();
console.log(cfg.dryRun ? 'Dry run: emails are written to the outbox folder, not sent.' : `Sending as ${cfg.from}.`);

createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
  if (req.method !== 'POST' || req.url !== '/webhooks/whop') { res.writeHead(404).end(); return; }
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { res.writeHead(413).end(); req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (res.writableEnded) return;
    let event;
    try {
      // The raw bytes, exactly as sent: parsing first would change them and the signature would fail.
      event = unwrapWebhook(Buffer.concat(chunks).toString('utf8'), { headers: req.headers, key: SECRET });
    } catch (err) {
      console.warn('Rejected a webhook with a bad signature:', err?.message ?? err);
      res.writeHead(401).end(); return;
    }
    // Handle before answering, within 4 s: a failure answers 500 so Whop retries (the sent list and the email's idempotency key keep a
    // retry from sending twice). Past 4 s the answer is 202 and the send carries on, so Whop does not retry what may still succeed.
    const work = handleEvent(event, cfg);
    const late = new Promise((r) => setTimeout(() => r('late'), 4000));
    Promise.race([work, late]).then(
      (r) => {
        if (r === 'late') { res.writeHead(202).end(); work.then((x) => console.log(new Date().toISOString(), event.type, JSON.stringify(x)), (e) => console.error(new Date().toISOString(), event.type, 'failed late:', e?.message ?? e)); return; }
        console.log(new Date().toISOString(), event.type, JSON.stringify(r)); res.writeHead(200).end();
      },
      (err) => { console.error(new Date().toISOString(), event.type, 'failed:', err?.message ?? err); res.writeHead(500).end(); },
    );
  });
}).listen(PORT, () => console.log(`Listening on :${PORT} (POST /webhooks/whop)`));

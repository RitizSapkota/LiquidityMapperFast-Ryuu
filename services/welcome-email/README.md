# Ryuu Capital welcome email

Sends the Ryuu Capital welcome email when someone first pays for the membership on Whop. The email's buttons point at this site
(`/discord.html`, `/members.html`), so a member only ever sees Ryuu Capital links. Discord access itself is Whop's Discord app:
the member links their Discord account and claims access, and it ends with the membership.

## How it works

1. Whop sends `payment.succeeded` to `POST /webhooks/whop`.
2. The server checks Whop's signature (`unwrapWebhook` from `@whop/sdk`) on the raw body. A bad signature gets 401.
3. Only a first payment (`billing_reason` `subscription_create` or `one_time`) sends the email. Renewals send nothing.
4. The email goes to the payment's `customer_email`, once per payment id (`sent.json`, plus the email service's idempotency key).
5. A failed send answers 500, so Whop retries.

## Set up

1. **Whop**: create the product and the $75.99/month plan. Add the Discord app to the product and connect your server.
   Copy the plan id (`plan_…`) into `site/assets/config.js` (`whopPlanId`), and the product's Discord claim page into `discordClaimUrl`.
2. **Whop API permission**: the webhook's payment only carries the buyer's email with `member:email:read`.
3. **Webhook**: in Whop's dashboard (Developer → Webhooks) add `https://<this server>/webhooks/whop`, event `payment.succeeded`.
   Put the `ws_` secret in `.env` as `WHOP_WEBHOOK_SECRET`.
4. **Email**: create a resend.com account, verify your domain, and put the API key and sender in `.env`.
5. Run it: `npm install`, then `npm start`. Any Node host works (Render, Railway, Fly.io, a small VPS); it needs https in front.

## Try it without accounts

- `npm test`: runs the handler on sample events in dry-run mode.
- `npm run preview`: writes `preview.html`, the email as members will see it.

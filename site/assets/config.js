// Ryuu Capital — site settings. Fill these in once the Whop product and the Discord server exist; nothing secret goes here
// (this file is public). Secrets live only on the welcome-email server (services/welcome-email/.env).
window.RYUU = {
  // The Whop plan for the $75.99/month membership, prefixed "plan_" (Whop dashboard → your product → the plan). Empty: the join page says
  // checkout opens soon instead of loading the checkout.
  whopPlanId: '',
  // Whop's sandbox (no real money) for the embedded checkout; Whop says it is not yet generally available, so this stays false until
  // your account has it. Sandbox and production plans are different ids.
  whopSandbox: false,
  // Where Whop sends the buyer after paying: this site's welcome page, over https once the site is live.
  returnPath: 'welcome.html',
  // The page where a member links Discord and claims access (the Whop product's Discord app). discord.html forwards to it, so every
  // link a member sees, in emails too, is on the Ryuu Capital domain.
  discordClaimUrl: '',
  // The terminal's address: published beside this site under terminal/ (deploy.ps1).
  terminalUrl: 'terminal/',
  // The homepage hero's demo video (directive 15 §1.1): an MP4 or WebM link (https://…, or /media/demo.mp4 for a file put in site/media/).
  // The Back Office setting (Site tab, Homepage demo video) wins over this one; both empty: the live desk shows instead.
  heroVideo: '',
};

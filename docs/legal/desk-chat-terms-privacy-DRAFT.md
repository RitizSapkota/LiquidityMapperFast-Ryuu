# DRAFT for the lawyer: Terms, Privacy and other legal pages after Member Desk Chat (Epic 4)

**Status:** draft wording only. Nothing on the live legal pages has been changed. Please review, edit and approve before anything is published.
**Why:** Ryuu Capital is replacing the members' Discord with its own members-only chat ("Desk Chat") inside the member area (`/chat`) and the terminal (Chat tab). Members can now post text that other members read, and Ryuu Capital stores it.

What the chat does (facts for the lawyer):
- Members only (paying, Lifetime, or free access granted by the owner). Visitors cannot read it.
- Text only for now (no images or files). Messages up to 1,000 characters.
- Channels: #announcements (owner and "Desk" staff post), #general-desk, #btc-orderflow, #altcoin-flow, #chart-markups.
- Shown with each message: the member's chosen display name (or "Member" plus a 4-character tag), the time, and a role badge (Owner / Desk).
- Stored in our Cloudflare D1 database: message text, channel, time, display name, and an internal member id (Stripe customer id or account id). Also stored per member: display name, role, mute end time, ban flag, last time they had the chat open (for the "online" count).
- Members can delete their own messages. The owner and Desk staff can delete any message and pin messages. The owner can mute (time limited) or ban a member from posting, and keep a blocked-word list.
- Deleted messages are hidden from everyone but are kept in the database (marked deleted). **Decision needed:** how long to keep messages and deleted messages (suggestion: 12 months, deleted ones purged after 30 days).
- Owner moderation actions are written to the back-office activity log.
- A fixed notice on every channel: "Educational market-structure discussion only · Not financial advice · No promotional links."

---

## 1. Terms of Service (`site/terms.html`)

**Replace** "and the members' Discord" in the scope sentence with: "and the members' desk chat".

**Add a new section "Member Desk Chat and your posts":**

> **Member Desk Chat.** Members may post messages in the members-only desk chat. The desk chat is for educational discussion of market structure only.
>
> **Your responsibility.** You are responsible for what you post. Do not post: financial, investment or trading advice or signals presented as advice; promotions, referral or affiliate links, or adverts; anything unlawful, defamatory, harassing, hateful or sexually explicit; other people's personal information; content you do not have the right to share; or malware or links to it. Do not impersonate Ryuu Capital, its staff or another member.
>
> **No advice.** Messages from members are their own views. They are not checked for accuracy and are not financial advice. Messages from Ryuu Capital or Desk staff are general education and market commentary, not personal advice. Do not act on anything in the desk chat without doing your own research.
>
> **Licence to us.** You keep ownership of what you post. You give Ryuu Capital a non-exclusive, worldwide, royalty-free licence to store, display and moderate your posts so that the desk chat works for members, for as long as they are kept.
>
> **Moderation.** We may remove any post, pin posts, limit how often members can post, block certain words, and mute or ban a member from posting, at our discretion and without notice, including for breaking these terms. A ban from the desk chat does not by itself end your membership or entitle you to a refund. We do not monitor every post, but you can report a post to support@ryuucapital.xyz.
>
> **Confidentiality.** The desk chat is for members only. Do not copy or republish other members' posts outside Ryuu Capital without their permission.
>
> **When access ends.** When your membership ends you can no longer read or post in the desk chat. Posts you made stay visible to members unless you delete them first or ask us to remove them.

## 2. Privacy Policy (`site/privacy.html`)

**Remove** the Discord row in the data table ("Discord: your Discord user ID and username...") and the Discord bullet in the list of processors ("Discord: the members' community...").

**Add to the "what we collect" table:**

> **Desk chat**: the messages you post, the channel and time, the display name shown with them, and when you last had the chat open (to show how many members are online). | Source: you | Purpose: to run the members' chat (contract), to keep it safe and lawful (legitimate interests) | Kept: **[lawyer/owner to set, e.g. 12 months; deleted messages removed within 30 days]**

**Add a paragraph:**

> **Who can see your desk chat posts.** Other members and Ryuu Capital staff can read what you post, with your display name. Visitors and search engines cannot. Your email address and payment details are never shown in the chat. You can change your display name on your account page, delete your own messages at any time, or ask us to delete them.
>
> **Moderation records.** If we remove a post or mute or ban an account, we keep a record of that action in our back office.

**Processors:** Cloudflare (hosting and database) is already listed; confirm the D1 database location wording covers chat data.

## 3. Other pages that still name Discord (factual edits for the lawyer to confirm)

- `site/refunds.html`: "...the Academy and the members' Discord close." becomes "...the Academy and the members' desk chat close."
- `site/disclaimer.html`: "...our emails, social media or the members' Discord..." becomes "...our emails, social media or the members' desk chat..."; consider adding: "Messages posted by members in the desk chat are their own views and are not checked by Ryuu Capital."

Already changed in the code (not legal pages, waiting for the owner's yes to publish): homepage, join, links, member area, welcome page and welcome email, membership-ending emails.

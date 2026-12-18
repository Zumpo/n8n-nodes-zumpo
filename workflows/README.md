# Zumpo n8n Workflow Templates

Ready-to-import n8n workflow JSON templates powered by [`n8n-nodes-zumpo`](../README.md). Each template includes an embedded Sticky Note setup guide, clean canvas layout, and zero hardcoded secrets.

Looking for the full catalog of **30 ready-to-import workflows**? See [Zumpo/n8n-workflows](https://github.com/Zumpo/n8n-workflows) and [zumpo.io/templates](https://zumpo.io/templates).

## Starter Template Catalog

| # | File | Use Case | Zumpo Nodes & Operations |
|---|---|---|---|
| 1 | [`01-rss-blog-to-multi-platform-social.json`](./01-rss-blog-to-multi-platform-social.json) | Poll an RSS blog feed, validate character limits, and queue cross-posts to LinkedIn, X, Bluesky, and Threads | `tool:validatePostLength`, `post:create` (`scheduleMode: queue`) |
| 2 | [`02-schedule-short-video-tiktok-reels-shorts.json`](./02-schedule-short-video-tiktok-reels-shorts.json) | Accept a short video via webhook, prepare platform-ready variants, and schedule across TikTok, Instagram Reels, and YouTube Shorts | `media:prepare` (`tiktok`, `instagram`), `post:create` (`scheduleMode: scheduledFor`) |
| 3 | [`03-unified-inbox-webhook-auto-triage.json`](./03-unified-inbox-webhook-auto-triage.json) | Listen to real-time DMs and comments, escalate VIP/urgent DMs to a team alert webhook, auto-acknowledge standard DMs, and auto-reply to comments | `zumpoTrigger` (`message.received`, `comment.received`), `inbox:sendMessage`, `comment:reply` |
| 4 | [`04-server-side-capi-conversion-relay.json`](./04-server-side-capi-conversion-relay.json) | Relay Stripe or Shopify paid order webhooks to Meta, Google, TikTok, and LinkedIn CAPI in one idempotent server-side call | `event:send` (`Purchase` with `eventId` and `idempotencyKey`) |
| 5 | [`05-social-lead-capture-to-crm-and-slack.json`](./05-social-lead-capture-to-crm-and-slack.json) | Capture real-time social ad leads, sync contacts to your CRM webhook, pull a 7-day analytics snapshot, and notify sales | `zumpoTrigger` (`lead.received`), `analytics:getDashboard` |

## How to Import into n8n

1. Install the community node in n8n: **Settings -> Community Nodes -> Install** -> `n8n-nodes-zumpo`.
2. Create a **Zumpo API** credential in n8n using an API key (`sk_...`) from your Zumpo dashboard (`https://api.zumpo.io/v1`).
3. Open a new workflow in n8n, click the **...** menu in the top-right corner, and choose **Import from File...** (or paste the JSON directly onto the canvas).
4. Select your **Zumpo API** credential on every Zumpo node and replace placeholder IDs (`YOUR_ZUMPO_PROFILE_ID`, `YOUR_LINKEDIN_ACCOUNT_ID`, etc.) and example webhook URLs (`https://hooks.example.com/...`) with your own values.
5. Test with a sample execution before activating the workflow.

## Checklist for Submitting to the n8n Creator Template Library (`n8n.io/creators`)

Before submitting each template to `https://n8n.io/creators` (so it is published on `https://n8n.io/workflows`):

- [ ] Confirm `n8n-nodes-zumpo` is published on npm and verified for n8n community nodes.
- [ ] Run `pnpm test` to verify all workflow JSONs match the live `Zumpo` and `ZumpoTrigger` node schemas.
- [ ] Import the JSON into a fresh n8n instance and verify every node renders with zero unknown-parameter warnings and no overlapping positions.
- [ ] Verify the Sticky Note is readable at default zoom and explains prerequisites, credentials, and placeholder replacements.
- [ ] Confirm `pinData` is empty and no real credentials, API keys (`sk_...`), webhook secrets, or customer domains appear anywhere in the JSON.
- [ ] Add a clear title, 2-3 sentence description, relevant categories (Marketing, Social Media, Sales, E-Commerce), and link back to `https://zumpo.io/templates` and `https://docs.zumpo.io` in the creator submission form.

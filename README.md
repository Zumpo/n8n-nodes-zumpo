# n8n-nodes-zumpo

Official n8n community node for the [Zumpo API](https://docs.zumpo.io). Schedule and publish social media posts, manage unified inbox DMs, comments, and reviews, prepare and validate media, inspect analytics, usage, and logs, send server-side Conversions API (CAPI) events, and trigger workflows from real-time Zumpo webhooks across Instagram, Facebook, X/Twitter, LinkedIn, TikTok, YouTube, Threads, Bluesky, Pinterest, Reddit, Telegram, WhatsApp, and more.

Uses the n8n-workflow peer provided by the host, with no additional runtime dependencies. Built for **n8n Verified Community Nodes** and n8n Cloud compatibility (`n8nNodesApiVersion: 1`, `strict: true`, `usableAsTool: true` for n8n AI Agents, npm provenance enabled).

- **30 Ready-to-Import n8n Templates:** [github.com/Zumpo/n8n-workflows](https://github.com/Zumpo/n8n-workflows)
- **Interactive Template Guides:** [zumpo.io/templates](https://zumpo.io/templates)
- **API Documentation:** [docs.zumpo.io](https://docs.zumpo.io)

## Installation

### From n8n Community Nodes Panel (Recommended)

1. Open **Settings -> Community Nodes** in your n8n instance.
2. Click **Install** and enter `n8n-nodes-zumpo`.
3. Click **Install** and restart n8n if prompted.

### From npm (Self-Hosted / Custom Docker)

```bash
npm install n8n-nodes-zumpo
```

Requires Node.js >= 22.

## Credentials

1. Create an API key (`sk_...`) in your [Zumpo dashboard](https://zumpo.io).
2. In n8n, open **Credentials -> New -> Zumpo API**, paste your API key, and keep the default base URL (`https://api.zumpo.io/v1`).
3. Click **Test** to verify connectivity against `GET /v1/auth/verify`.

> **Free tier:** Your first 2 connected accounts are free permanently (no credit card required). Live X (Twitter) publishing is billed separately.

## Included Nodes

### 1. Zumpo (Action Node & AI Agent Tool)

Supports `usableAsTool: true` so n8n AI Agent workflows can invoke Zumpo operations directly, plus dynamic dropdown loaders (`getProfiles`, `getAccounts`, `getQueues`) across 14 resources:

- **Post**: Create, Get, List, Update, Delete, Retry (with `publishNow`, `scheduledFor`, or `queue` scheduling).
- **Account**: List, Get, Get Health, Disconnect.
- **Profile**: List, Create, Get, Delete.
- **Inbox**: List Conversations, Get Messages, Send Message, Add Reaction, Mark Read.
- **Comment**: List (all commented posts or per-post comments), Reply, Hide, Delete, Private Reply.
- **Review**: List (with rating and platform filters), Reply.
- **Media**: Prepare (`POST /v1/media/prepare`) and Presign (`POST /v1/media/presign`).
- **Tool**: Validate Post Length (`POST /v1/tools/validate/post-length`) and Validate Media (`POST /v1/tools/validate/media`).
- **Analytics**: Get Dashboard, Get Daily Metrics, Get Best Time.
- **Usage & Logs**: Get Usage (`GET /v1/usage`) and List Logs (`GET /v1/logs`).
- **Conversion Event**: Send (`POST /v1/events`) with deterministic `Idempotency-Key` and List.
- **Webhook**: List, Create, Delete.
- **Queue**: List, Create.
- **Custom API Call**: Authenticated escape hatch for any Zumpo REST endpoint.

### 2. Zumpo Trigger (Webhook Trigger Node)

Real-time webhook trigger with automatic subscription lifecycle management (`checkExists`, `create`, `delete` against `/v1/webhooks`) and fail-closed HMAC-SHA256 signature verification (`x-zumpo-signature` + 300s `x-zumpo-timestamp` replay window, returning HTTP `401` on invalid signatures).

Supported events: `post.published`, `post.failed`, `post.scheduled`, `message.received`, `comment.received`, `account.connected`, `account.disconnected`, `lead.received`, `conversion.received`, `ad.status_changed`, `review.new`.

## Ready-to-Import Workflow Templates

- Browse **30 production-ready n8n templates** (publishing, CRM lead sync, unified inbox triage, server-side CAPI, and AI growth agents) in **[Zumpo/n8n-workflows](https://github.com/Zumpo/n8n-workflows)** and at [zumpo.io/templates](https://zumpo.io/templates).
- 5 starter templates are also bundled directly in [`workflows/`](./workflows/README.md) and validated in CI against the live `Zumpo` and `ZumpoTrigger` node schemas.

## Verification & Compatibility

- Zero runtime dependencies (`dependencies` omitted from `package.json`).
- Strict CommonJS build compatible with n8n's community node loader (`n8nNodesApiVersion: 1`, `strict: true`).
- Automated tests cover all node resources/operations, dynamic `loadOptions`, webhook signature verification, bundled workflow JSON validation, and `pnpm pack` tarball loading.

## Updating to 0.3.0

New Zumpo actions and triggers use node version 2. Existing version 1 workflows keep their saved fields and validation rules. Installing this package does not require editing them.

- Choose **Additional Fields** to add filters, pagination cursors, queue settings, conversion attributes or a webhook secret override.
- For a new post, choose a schedule mode. A draft needs no targets. To publish, schedule or queue, add a platform and account for each target. Use **JSON With Platform Options** for advanced settings.
- When creating a webhook, select events from the list. For a custom request, select **JSON** only if the endpoint needs a body.

If you manually replace a v1 node with a v2 node, copy its optional values into **Additional Fields** and reselect its targets, webhook events or body mode before running it.

## Updating to 0.2.4

List operations now default to 50 results. Set **Limit** to 20 to keep the previous page size. Explicit limits, operation identifiers, and saved parameter names remain unchanged.

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run build
pnpm test
```

## License

MIT

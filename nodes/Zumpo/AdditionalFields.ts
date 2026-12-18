import type { INodeProperties } from '../../n8n-types';

type Visibility = Record<string, string[]>;

// n8n resolves saved parameters against the node description before execution.
// Keep flat names visible on version 1, including for expression-based workflows.
function legacyField(field: INodeProperties, show: Visibility): INodeProperties {
  return { ...field, displayOptions: { show: { ...show, '@version': [1] } } };
}

// Preserve v1 validation as well as parameter names. Some v1 workflows use
// defaults or expressions for fields the API requires on the assembled request.
export function primaryField(field: INodeProperties & { required: true }): INodeProperties[] {
  const { required, ...original } = field;
  const show = field.displayOptions?.show ?? {};
  return [
    { ...original, displayOptions: { show: { ...show, '@version': [1] } } },
    { ...field, required, displayOptions: { show: { ...show, '@version': [2] } } },
  ];
}

export function additionalFields(show: Visibility, fields: INodeProperties[]): INodeProperties[] {
  return [
    ...fields.map((field) => legacyField(field, show)),
    {
      displayName: 'Additional Fields',
      name: 'additionalFields',
      type: 'collection',
      default: {},
      placeholder: 'Add Field',
      displayOptions: { show: { ...show, '@version': [2] } },
      options: fields.map((field) => field.name === 'accountId' && fields.some((item) => item.name === 'profileId')
        ? { ...field, typeOptions: { ...field.typeOptions, loadOptionsDependsOn: ['additionalFields.profileId'] } }
        : field),
    },
  ];
}

const profileId: INodeProperties = {
  displayName: 'Profile Name or ID',
  name: 'profileId',
  type: 'options',
  typeOptions: {
    loadOptionsMethod: 'getProfiles',
  },
  default: '',
  description: 'Optional profile filter. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const accountId: INodeProperties = {
  displayName: 'Account Name or ID',
  name: 'accountId',
  type: 'options',
  typeOptions: {
    loadOptionsMethod: 'getAccounts',
    loadOptionsDependsOn: ['profileId'],
  },
  default: '',
  description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
};

const postId: INodeProperties = {
  displayName: 'Post ID',
  name: 'postId',
  type: 'string',
  default: '',
  description: 'Leave blank to list posts with comments. Enter a post ID and account to list its comments.',
};

const commentId: INodeProperties = {
  displayName: 'Comment ID',
  name: 'commentId',
  type: 'string',
  default: '',
  description:
    'Provider comment ID to reply to. Required for YouTube; omit for Instagram or Facebook to add a top-level comment.',
};

const content: INodeProperties = {
  displayName: 'Content',
  name: 'content',
  type: 'string',
  typeOptions: { rows: 4 },
  default: '',
  description: 'Post text content',
};

const scheduledFor: INodeProperties = {
  displayName: 'Scheduled For (ISO 8601)',
  name: 'scheduledFor',
  type: 'dateTime',
  default: '',
};

const queueId: INodeProperties = {
  displayName: 'Queue Name or ID',
  name: 'queueId',
  type: 'options',
  typeOptions: {
    loadOptionsMethod: 'getQueues',
    loadOptionsDependsOn: ['queuedFromProfile'],
  },
  default: '',
  description: 'Optional queue for the selected profile. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const timezone: INodeProperties = {
  displayName: 'Timezone',
  name: 'timezone',
  type: 'string',
  default: 'UTC',
  placeholder: 'Europe/Istanbul',
  description: 'Optional canonical IANA timezone for queue slot times',
};

const commentPlatform: INodeProperties = {
  displayName: 'Platform',
  name: 'platform',
  type: 'options',
  default: '',
  options: [
    { name: 'All', value: '' },
    { name: 'Bluesky', value: 'bluesky' },
    { name: 'Facebook', value: 'facebook' },
    { name: 'Instagram', value: 'instagram' },
    { name: 'LinkedIn', value: 'linkedin' },
    { name: 'Meta Ads', value: 'metaads' },
    { name: 'Reddit', value: 'reddit' },
    { name: 'Threads', value: 'threads' },
    { name: 'Twitter / X', value: 'twitter' },
    { name: 'YouTube', value: 'youtube' },
  ],
  description: 'Optional platform filter for GET /v1/inbox/comments',
};

const reviewPlatform: INodeProperties = {
  displayName: 'Platform',
  name: 'platform',
  type: 'options',
  default: '',
  options: [
    { name: 'All', value: '' },
    { name: 'Facebook', value: 'facebook' },
    { name: 'Google Business', value: 'googlebusiness' },
  ],
  description: 'Optional platform filter for GET /v1/inbox/reviews',
};

const logPlatform: INodeProperties = {
  displayName: 'Platform',
  name: 'platform',
  type: 'options',
  default: '',
  options: [
    { name: 'All', value: '' },
    { name: 'Bluesky', value: 'bluesky' },
    { name: 'Discord', value: 'discord' },
    { name: 'Facebook', value: 'facebook' },
    { name: 'Google Business', value: 'google_business' },
    { name: 'Instagram', value: 'instagram' },
    { name: 'LinkedIn', value: 'linkedin' },
    { name: 'Mastodon', value: 'mastodon' },
    { name: 'Pinterest', value: 'pinterest' },
    { name: 'Reddit', value: 'reddit' },
    { name: 'Slack', value: 'slack' },
    { name: 'Snapchat', value: 'snapchat' },
    { name: 'Telegram', value: 'telegram' },
    { name: 'Threads', value: 'threads' },
    { name: 'TikTok', value: 'tiktok' },
    { name: 'Twitter / X', value: 'twitter' },
    { name: 'WhatsApp', value: 'whatsapp' },
    { name: 'YouTube', value: 'youtube' },
  ],
  description: 'Optional platform filter for GET /v1/logs (uses google_business with underscore)',
};

const minRating: INodeProperties = {
  displayName: 'Min Rating',
  name: 'minRating',
  type: 'number',
  default: 0,
  description: 'Optional minimum star rating (1-5). Leave 0 to ignore.',
};

const maxRating: INodeProperties = {
  displayName: 'Max Rating',
  name: 'maxRating',
  type: 'number',
  default: 0,
  description: 'Optional maximum star rating (1-5). Leave 0 to ignore.',
};

const mediaChecksum: INodeProperties = {
  displayName: 'SHA-256 Checksum',
  name: 'mediaChecksum',
  type: 'string',
  default: '',
  description: 'Optional 64-character lowercase SHA-256 hex digest',
};

const usageRange: INodeProperties = {
  displayName: 'Usage Range',
  name: 'usageRange',
  type: 'options',
  default: '',
  options: [
    { name: 'Current Cycle', value: 'cycle' },
    { name: 'Custom', value: 'custom' },
    { name: 'Default (Current Cycle)', value: '' },
    { name: 'Last 12 Months', value: '12mo' },
    { name: 'Last 14 Days', value: '14d' },
    { name: 'Last 3 Months', value: '3mo' },
    { name: 'Last 30 Days', value: '30d' },
    { name: 'Last 7 Days', value: '7d' },
  ],
};

const usageGranularity: INodeProperties = {
  displayName: 'Granularity',
  name: 'usageGranularity',
  type: 'options',
  default: '',
  options: [
    { name: 'Default', value: '' },
    { name: 'Day', value: 'day' },
    { name: 'Month', value: 'month' },
    { name: 'Total', value: 'total' },
  ],
};

const logStatus: INodeProperties = {
  displayName: 'Log Status',
  name: 'logStatus',
  type: 'options',
  default: '',
  options: [
    { name: 'All', value: '' },
    { name: 'Success', value: 'success' },
    { name: 'Failed', value: 'failed' },
  ],
};

const logType: INodeProperties = {
  displayName: 'Log Type',
  name: 'logType',
  type: 'options',
  default: '',
  options: [
    { name: 'Default (Publishing)', value: '' },
    { name: 'Publishing', value: 'publishing' },
    { name: 'API Request', value: 'api_request' },
    { name: 'All', value: 'all' },
  ],
};

const fromDate: INodeProperties = {
  displayName: 'From Date (YYYY-MM-DD)',
  name: 'fromDate',
  type: 'string',
  default: '',
};

const toDate: INodeProperties = {
  displayName: 'To Date (YYYY-MM-DD)',
  name: 'toDate',
  type: 'string',
  default: '',
};

const eventId: INodeProperties = {
  displayName: 'Event ID',
  name: 'eventId',
  type: 'string',
  default: '',
  description: 'Deduplication ID matching browser tracking eventId',
};

const eventValue: INodeProperties = {
  displayName: 'Value',
  name: 'eventValue',
  type: 'number',
  default: 0,
};

const currency: INodeProperties = {
  displayName: 'Currency',
  name: 'currency',
  type: 'string',
  default: 'USD',
};

const userEmail: INodeProperties = {
  displayName: 'User Email',
  name: 'userEmail',
  type: 'string',
  default: '',
};

const idempotencyKey: INodeProperties = {
  displayName: 'Idempotency Key',
  name: 'idempotencyKey',
  type: 'string',
  default: '',
  description: 'Optional value for the required Idempotency-Key header. Defaults to n8n:&lt;profileId&gt;:&lt;eventId&gt;.',
};

const cursor: INodeProperties = {
  displayName: 'Cursor',
  name: 'cursor',
  type: 'string',
  default: '',
};

export const actionFields: INodeProperties[] = [
  ...additionalFields({ resource: ['post'], operation: ['create'], scheduleMode: ['queue'] }, [queueId]),
  ...additionalFields({ resource: ['post'], operation: ['update'] }, [content, scheduledFor]),
  ...additionalFields({ resource: ['account', 'post', 'event', 'queue'], operation: ['list'] }, [cursor, profileId]),
  ...additionalFields({ resource: ['profile', 'webhook'], operation: ['list'] }, [cursor]),
  ...additionalFields({ resource: ['queue'], operation: ['create'] }, [timezone]),
  ...additionalFields({ resource: ['inbox'], operation: ['listConversations'] }, [cursor]),
  ...additionalFields({ resource: ['inbox'], operation: ['getMessages'] }, [accountId, cursor]),
  ...additionalFields({ resource: ['comment'], operation: ['list'] }, [accountId, cursor, commentPlatform, postId, profileId]),
  ...additionalFields({ resource: ['comment'], operation: ['reply'] }, [commentId]),
  ...additionalFields({ resource: ['review'], operation: ['list'] }, [accountId, cursor, maxRating, minRating, reviewPlatform, profileId]),
  ...additionalFields({ resource: ['media'], operation: ['presign'] }, [mediaChecksum]),
  ...additionalFields({ resource: ['analytics'], operation: ['getDashboard', 'getBestTime'] }, [profileId]),
  ...additionalFields({ resource: ['analytics'], operation: ['getDailyMetrics'] }, [fromDate, profileId, toDate]),
  ...additionalFields({ resource: ['usage'], operation: ['getUsage'] }, [fromDate, usageGranularity, toDate, usageRange]),
  ...additionalFields({ resource: ['usage'], operation: ['listLogs'] }, [
    accountId, cursor, fromDate, logStatus, logType, logPlatform, profileId, toDate,
  ]),
  ...additionalFields({ resource: ['event'], operation: ['send'] }, [
    currency, eventId, idempotencyKey, userEmail, eventValue,
  ]),
  legacyField({
    displayName: 'Platforms (JSON)',
    name: 'platformsJson',
    type: 'json',
    default: '[]',
    description: 'Array of target accounts, e.g. [{"platform":"twitter","accountId":"..."}]',
  }, { resource: ['post'], operation: ['create'] }),
  legacyField({
    displayName: 'Webhook Events (JSON)',
    name: 'webhookEventsJson',
    type: 'json',
    default: '["post.published","message.received"]',
  }, { resource: ['webhook'], operation: ['create'] }),
  legacyField({
    displayName: 'Request Body (JSON)',
    name: 'customBodyJson',
    type: 'json',
    default: '',
  }, { resource: ['custom'] }),
];

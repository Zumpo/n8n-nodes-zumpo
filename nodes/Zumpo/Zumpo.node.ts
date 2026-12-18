import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestOptions,
  ILoadOptionsFunctions,
  INodeExecutionData,
  INodePropertyOptions,
  INodeType,
  INodeTypeDescription,
} from '../../n8n-types';

const DEFAULT_BASE_URL = 'https://api.zumpo.io/v1';

function resolveBaseUrl(creds: IDataObject): string {
  return String(creds.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function parseJsonParam(ctx: IExecuteFunctions, i: number, value: unknown, fieldName: string): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      throw new NodeOperationError(ctx.getNode(), `Invalid JSON in '${fieldName}'.`, { itemIndex: i });
    }
  }
  return value;
}

function cleanQuery(
  params: Record<string, string | number | boolean | undefined>,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') out[key] = val;
  }
  return out;
}

function extractListItems(response: unknown, keys: readonly string[]): IDataObject[] {
  if (Array.isArray(response)) {
    return response.filter(
      (item): item is IDataObject => typeof item === 'object' && item !== null,
    );
  }
  if (typeof response === 'object' && response !== null) {
    const record = response as Record<string, unknown>;
    for (const key of keys) {
      const candidate = record[key];
      if (Array.isArray(candidate)) {
        return candidate.filter(
          (item): item is IDataObject => typeof item === 'object' && item !== null,
        );
      }
    }
  }
  return [];
}

function readCurrentProfileId(ctx: ILoadOptionsFunctions): string {
  for (const paramName of ['profileId', 'queuedFromProfile']) {
    try {
      const raw =
        typeof ctx.getCurrentNodeParameter === 'function'
          ? ctx.getCurrentNodeParameter(paramName)
          : ctx.getNodeParameter?.(paramName, '');
      if (typeof raw === 'string' && raw.trim() !== '') return raw.trim();
    } catch {
      // Ignore missing parameter when switching operations.
    }
  }
  return '';
}

function readStringField(row: IDataObject, ...keys: string[]): string {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return '';
}

export class Zumpo implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Zumpo',
    name: 'zumpo',
    icon: { light: 'file:zumpo.svg', dark: 'file:zumpo.svg' },
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
    description:
      'Publish and schedule social posts, manage inbox messages, comments, reviews, media, tools, analytics, usage, and conversion events with Zumpo',
    defaults: {
      name: 'Zumpo',
    },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    usableAsTool: true,
    credentials: [
      {
        name: 'zumpoApi',
        required: true,
      },
    ],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          { name: 'Account', value: 'account' },
          { name: 'Analytics', value: 'analytics' },
          { name: 'Comment', value: 'comment' },
          { name: 'Conversion Event', value: 'event' },
          { name: 'Custom API Call', value: 'custom' },
          { name: 'Inbox', value: 'inbox' },
          { name: 'Media', value: 'media' },
          { name: 'Post', value: 'post' },
          { name: 'Profile', value: 'profile' },
          { name: 'Queue', value: 'queue' },
          { name: 'Review', value: 'review' },
          { name: 'Tool', value: 'tool' },
          { name: 'Usage', value: 'usage' },
          { name: 'Webhook', value: 'webhook' },
        ],
        default: 'post',
      },
      // --- Post operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['post'] } },
        options: [
          { name: 'Create', value: 'create', action: 'Create a post' },
          { name: 'Delete', value: 'delete', action: 'Delete a post' },
          { name: 'Get', value: 'get', action: 'Get a post' },
          { name: 'List', value: 'list', action: 'List posts' },
          { name: 'Retry', value: 'retry', action: 'Retry a failed post' },
          { name: 'Update', value: 'update', action: 'Update a post' },
        ],
        default: 'create',
      },
      // --- Account operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['account'] } },
        options: [
          { name: 'List', value: 'list', action: 'List connected accounts' },
          { name: 'Get', value: 'get', action: 'Get an account' },
          { name: 'Get Health', value: 'getHealth', action: 'Get account health' },
          { name: 'Disconnect', value: 'disconnect', action: 'Disconnect an account' },
        ],
        default: 'list',
      },
      // --- Profile operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['profile'] } },
        options: [
          { name: 'List', value: 'list', action: 'List profiles' },
          { name: 'Create', value: 'create', action: 'Create a profile' },
          { name: 'Get', value: 'get', action: 'Get a profile' },
          { name: 'Delete', value: 'delete', action: 'Delete a profile' },
        ],
        default: 'list',
      },
      // --- Inbox operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['inbox'] } },
        options: [
          { name: 'Add Reaction', value: 'addReaction', action: 'Add a reaction to a message' },
          { name: 'Get Messages', value: 'getMessages', action: 'Get conversation messages' },
          { name: 'List Conversations', value: 'listConversations', action: 'List inbox conversations' },
          { name: 'Mark Read', value: 'markRead', action: 'Mark a conversation as read' },
          { name: 'Send Message', value: 'sendMessage', action: 'Send an inbox message' },
        ],
        default: 'listConversations',
      },
      // --- Comment operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['comment'] } },
        options: [
          { name: 'Delete', value: 'delete', action: 'Delete a comment' },
          { name: 'Hide', value: 'hide', action: 'Hide a comment' },
          { name: 'List', value: 'list', action: 'List comments' },
          { name: 'Private Reply', value: 'privateReply', action: 'Send a private reply to a comment' },
          { name: 'Reply', value: 'reply', action: 'Reply to a comment or post' },
        ],
        default: 'list',
      },
      // --- Review operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['review'] } },
        options: [
          { name: 'List', value: 'list', action: 'List reviews' },
          { name: 'Reply', value: 'reply', action: 'Reply to a review' },
        ],
        default: 'list',
      },
      // --- Media operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['media'] } },
        options: [
          { name: 'Prepare', value: 'prepare', action: 'Prepare media for a target platform' },
          { name: 'Presign', value: 'presign', action: 'Get a presigned upload URL' },
        ],
        default: 'prepare',
      },
      // --- Tool operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['tool'] } },
        options: [
          { name: 'Validate Post Length', value: 'validatePostLength', action: 'Validate post length across platforms' },
          { name: 'Validate Media', value: 'validateMedia', action: 'Validate a media URL against platform limits' },
        ],
        default: 'validatePostLength',
      },
      // --- Analytics operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['analytics'] } },
        options: [
          { name: 'Get Dashboard', value: 'getDashboard', action: 'Get analytics dashboard' },
          { name: 'Get Daily Metrics', value: 'getDailyMetrics', action: 'Get daily metrics' },
          { name: 'Get Best Time', value: 'getBestTime', action: 'Get best time to post' },
        ],
        default: 'getDashboard',
      },
      // --- Usage & Logs operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['usage'] } },
        options: [
          { name: 'Get', value: 'getUsage', action: 'Get quota and metering usage' },
          { name: 'List Logs', value: 'listLogs', action: 'List publishing and API request logs' },
        ],
        default: 'getUsage',
      },
      // --- Conversion Event operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['event'] } },
        options: [
          { name: 'Send', value: 'send', action: 'Send a conversion event' },
          { name: 'List', value: 'list', action: 'List stored conversion events' },
        ],
        default: 'send',
      },
      // --- Webhook operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['webhook'] } },
        options: [
          { name: 'List', value: 'list', action: 'List webhooks' },
          { name: 'Create', value: 'create', action: 'Create a webhook' },
          { name: 'Delete', value: 'delete', action: 'Delete a webhook' },
        ],
        default: 'list',
      },
      // --- Queue operations ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['queue'] } },
        options: [
          { name: 'List', value: 'list', action: 'List queues' },
          { name: 'Create', value: 'create', action: 'Create a queue' },
        ],
        default: 'list',
      },
      // --- Custom API Call operation ---
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['custom'] } },
        options: [{ name: 'Request', value: 'request', action: 'Send a custom API request' }],
        default: 'request',
      },
      // --- Common / Resource Fields ---
      {
        displayName: 'Profile Name or ID',
        name: 'profileId',
        type: 'options',
        required: true,
        typeOptions: {
          loadOptionsMethod: 'getProfiles',
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['profile'],
            operation: ['get', 'delete'],
          },
        },
        description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      },
      {
        displayName: 'Profile Name or ID',
        name: 'profileId',
        type: 'options',
        required: true,
        typeOptions: {
          loadOptionsMethod: 'getProfiles',
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['event', 'queue'],
            operation: ['send', 'create'],
          },
        },
        description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      },
      {
        displayName: 'Profile Name or ID',
        name: 'profileId',
        type: 'options',
        typeOptions: {
          loadOptionsMethod: 'getProfiles',
        },
        default: '',
        displayOptions: {
          show: {
            resource: [
              'account',
              'post',
              'analytics',
              'event',
              'queue',
              'comment',
              'review',
              'usage',
            ],
            operation: ['list', 'getDashboard', 'getDailyMetrics', 'getBestTime', 'listLogs'],
          },
        },
        description: 'Optional profile filter. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
      },
      {
        displayName: 'Account Name or ID',
        name: 'accountId',
        type: 'options',
        required: true,
        typeOptions: {
          loadOptionsMethod: 'getAccounts',
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['account'],
            operation: ['get', 'getHealth', 'disconnect'],
          },
        },
        description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      },
      {
        displayName: 'Account Name or ID',
        name: 'accountId',
        type: 'options',
        typeOptions: {
          loadOptionsMethod: 'getAccounts',
          loadOptionsDependsOn: ['profileId'],
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['inbox', 'comment', 'review', 'usage'],
            operation: [
              'getMessages',
              'sendMessage',
              'addReaction',
              'markRead',
              'list',
              'reply',
              'hide',
              'delete',
              'privateReply',
              'listLogs',
            ],
          },
        },
        description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      },
      {
        displayName: 'Post ID',
        name: 'postId',
        type: 'string',
        required: true,
        default: '',
        displayOptions: {
          show: {
            resource: ['post', 'comment'],
            operation: ['get', 'update', 'delete', 'retry', 'reply', 'hide', 'privateReply'],
          },
        },
      },
      {
        displayName: 'Post ID (Optional)',
        name: 'postId',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['comment'], operation: ['list'] },
        },
        description: 'Leave blank to list posts with comments. Enter a post ID and account to list its comments.',
      },
      {
        displayName: 'Comment ID',
        name: 'commentId',
        type: 'string',
        required: true,
        default: '',
        displayOptions: {
          show: { resource: ['comment'], operation: ['hide', 'delete', 'privateReply'] },
        },
      },
      {
        displayName: 'Comment ID (Optional)',
        name: 'commentId',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['comment'], operation: ['reply'] },
        },
        description:
          'Provider comment ID to reply to. Required for YouTube; omit for Instagram or Facebook to add a top-level comment.',
      },
      {
        displayName: 'Review ID',
        name: 'reviewId',
        type: 'string',
        required: true,
        default: '',
        displayOptions: {
          show: { resource: ['review'], operation: ['reply'] },
        },
      },
      {
        displayName: 'Content',
        name: 'content',
        type: 'string',
        typeOptions: { rows: 4 },
        default: '',
        displayOptions: {
          show: { resource: ['post'], operation: ['create', 'update'] },
        },
        description: 'Post text content',
      },
      {
        displayName: 'Platforms (JSON)',
        name: 'platformsJson',
        type: 'json',
        default: '[]',
        displayOptions: {
          show: { resource: ['post'], operation: ['create'] },
        },
        description: 'Array of target accounts, e.g. [{"platform":"twitter","accountId":"..."}]',
      },
      {
        displayName: 'Schedule Mode',
        name: 'scheduleMode',
        type: 'options',
        default: 'draft',
        options: [
          { name: 'Save as Draft', value: 'draft' },
          { name: 'Publish Now', value: 'publishNow' },
          { name: 'Schedule for Date/Time', value: 'scheduledFor' },
          { name: 'Add to Queue', value: 'queue' },
        ],
        displayOptions: {
          show: { resource: ['post'], operation: ['create'] },
        },
        description: 'Mutually exclusive scheduling mode for POST /v1/posts',
      },
      {
        displayName: 'Scheduled For (ISO 8601)',
        name: 'scheduledFor',
        type: 'dateTime',
        required: true,
        default: '',
        displayOptions: {
          show: {
            resource: ['post'],
            operation: ['create'],
            scheduleMode: ['scheduledFor'],
          },
        },
      },
      {
        displayName: 'Scheduled For (ISO 8601)',
        name: 'scheduledFor',
        type: 'dateTime',
        default: '',
        displayOptions: {
          show: { resource: ['post'], operation: ['update'] },
        },
      },
      {
        displayName: 'Queue Profile Name or ID',
        name: 'queuedFromProfile',
        type: 'options',
        required: true,
        typeOptions: {
          loadOptionsMethod: 'getProfiles',
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['post'],
            operation: ['create'],
            scheduleMode: ['queue'],
          },
        },
        description: 'Select the profile that owns the queue. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
      },
      {
        displayName: 'Queue Name or ID',
        name: 'queueId',
        type: 'options',
        typeOptions: {
          loadOptionsMethod: 'getQueues',
          loadOptionsDependsOn: ['queuedFromProfile'],
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['post'],
            operation: ['create'],
            scheduleMode: ['queue'],
          },
        },
        description: 'Optional queue for the selected profile. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
      },
      {
        displayName: 'Name',
        name: 'name',
        type: 'string',
        required: true,
        default: '',
        displayOptions: {
          show: { resource: ['profile', 'queue'], operation: ['create'] },
        },
      },
      {
        displayName: 'Queue Slots (JSON)',
        name: 'slotsJson',
        type: 'json',
        required: true,
        default: '[{"id":"slot_1","dayOfWeek":1,"time":"09:00"}]',
        displayOptions: {
          show: { resource: ['queue'], operation: ['create'] },
        },
        description: 'Non-empty array of slot objects with exact keys: { "ID": string, "dayOfWeek": 0..6, "time": "HH:mm" }',
      },
      {
        displayName: 'Timezone',
        name: 'timezone',
        type: 'string',
        default: 'UTC',
        placeholder: 'Europe/Istanbul',
        displayOptions: {
          show: { resource: ['queue'], operation: ['create'] },
        },
        description: 'Optional canonical IANA timezone for queue slot times',
      },
      {
        displayName: 'Conversation ID',
        name: 'conversationId',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['inbox'],
            operation: ['getMessages', 'sendMessage', 'addReaction', 'markRead'],
          },
        },
      },
      {
        displayName: 'Message ID',
        name: 'messageId',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['inbox'], operation: ['addReaction'] },
        },
      },
      {
        displayName: 'Message Text',
        name: 'messageText',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        displayOptions: {
          show: {
            resource: ['inbox', 'comment', 'review'],
            operation: ['sendMessage', 'reply', 'privateReply'],
          },
        },
      },
      {
        displayName: 'Emoji',
        name: 'emoji',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['inbox'], operation: ['addReaction'] },
        },
      },
      {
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
        displayOptions: {
          show: { resource: ['comment'], operation: ['list'] },
        },
        description: 'Optional platform filter for GET /v1/inbox/comments',
      },
      {
        displayName: 'Platform',
        name: 'platform',
        type: 'options',
        default: '',
        options: [
          { name: 'All', value: '' },
          { name: 'Facebook', value: 'facebook' },
          { name: 'Google Business', value: 'googlebusiness' },
        ],
        displayOptions: {
          show: { resource: ['review'], operation: ['list'] },
        },
        description: 'Optional platform filter for GET /v1/inbox/reviews',
      },
      {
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
        displayOptions: {
          show: { resource: ['usage'], operation: ['listLogs'] },
        },
        description: 'Optional platform filter for GET /v1/logs (uses google_business with underscore)',
      },
      {
        displayName: 'Min Rating',
        name: 'minRating',
        type: 'number',
        default: 0,
        displayOptions: {
          show: { resource: ['review'], operation: ['list'] },
        },
        description: 'Optional minimum star rating (1-5). Leave 0 to ignore.',
      },
      {
        displayName: 'Max Rating',
        name: 'maxRating',
        type: 'number',
        default: 0,
        displayOptions: {
          show: { resource: ['review'], operation: ['list'] },
        },
        description: 'Optional maximum star rating (1-5). Leave 0 to ignore.',
      },
      {
        displayName: 'Media URL',
        name: 'mediaUrl',
        type: 'string',
        required: true,
        default: '',
        placeholder: 'https://example.com/image.jpg',
        displayOptions: {
          show: {
            resource: ['media', 'tool'],
            operation: ['prepare', 'validateMedia'],
          },
        },
        description: 'Public HTTP(S) URL of the image or video',
      },
      {
        displayName: 'Target Platform',
        name: 'mediaTarget',
        type: 'options',
        required: true,
        default: 'instagram',
        options: [
          { name: 'Bluesky', value: 'bluesky' },
          { name: 'Facebook', value: 'facebook' },
          { name: 'Facebook Reel', value: 'facebook_reel' },
          { name: 'Facebook Story', value: 'facebook_story' },
          { name: 'Google Business', value: 'googlebusiness' },
          { name: 'Instagram', value: 'instagram' },
          { name: 'Instagram Story', value: 'instagram_story' },
          { name: 'LinkedIn', value: 'linkedin' },
          { name: 'Pinterest', value: 'pinterest' },
          { name: 'Reddit', value: 'reddit' },
          { name: 'Snapchat', value: 'snapchat' },
          { name: 'Telegram', value: 'telegram' },
          { name: 'Threads', value: 'threads' },
          { name: 'TikTok', value: 'tiktok' },
          { name: 'Twitter / X', value: 'twitter' },
          { name: 'YouTube Thumbnail', value: 'youtube_thumbnail' },
        ],
        displayOptions: {
          show: { resource: ['media'], operation: ['prepare'] },
        },
        description: 'Target platform format to prepare the media for',
      },
      {
        displayName: 'MIME Type',
        name: 'mediaMime',
        type: 'options',
        required: true,
        default: 'image/jpeg',
        options: [
          { name: 'application/octet-stream', value: 'application/octet-stream' },
          { name: 'Application/pdf', value: 'application/pdf' },
          { name: 'Application/zip', value: 'application/zip' },
          { name: 'Image/gif', value: 'image/gif' },
          { name: 'Image/jpeg', value: 'image/jpeg' },
          { name: 'Image/png', value: 'image/png' },
          { name: 'Image/webp', value: 'image/webp' },
          { name: 'Video/mp4', value: 'video/mp4' },
          { name: 'Video/quicktime', value: 'video/quicktime' },
          { name: 'Video/webm', value: 'video/webm' },
        ],
        displayOptions: {
          show: { resource: ['media'], operation: ['presign'] },
        },
        description: 'Content MIME type of the file to upload',
      },
      {
        displayName: 'Size (Bytes)',
        name: 'mediaSizeBytes',
        type: 'number',
        required: true,
        default: 0,
        displayOptions: {
          show: { resource: ['media'], operation: ['presign'] },
        },
        description: 'File size in bytes (1 to 52428800)',
      },
      {
        displayName: 'SHA-256 Checksum (Optional)',
        name: 'mediaChecksum',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['media'], operation: ['presign'] },
        },
        description: 'Optional 64-character lowercase SHA-256 hex digest',
      },
      {
        displayName: 'Text',
        name: 'text',
        type: 'string',
        typeOptions: { rows: 4 },
        required: true,
        default: '',
        displayOptions: {
          show: { resource: ['tool'], operation: ['validatePostLength'] },
        },
        description: 'Post text to measure against platform character limits',
      },
      {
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
        displayOptions: {
          show: { resource: ['usage'], operation: ['getUsage'] },
        },
      },
      {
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
        displayOptions: {
          show: { resource: ['usage'], operation: ['getUsage'] },
        },
      },
      {
        displayName: 'Log Status',
        name: 'logStatus',
        type: 'options',
        default: '',
        options: [
          { name: 'All', value: '' },
          { name: 'Success', value: 'success' },
          { name: 'Failed', value: 'failed' },
        ],
        displayOptions: {
          show: { resource: ['usage'], operation: ['listLogs'] },
        },
      },
      {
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
        displayOptions: {
          show: { resource: ['usage'], operation: ['listLogs'] },
        },
      },
      {
        displayName: 'From Date (YYYY-MM-DD)',
        name: 'fromDate',
        type: 'string',
        required: true,
        default: '',
        placeholder: '2026-08-01',
        displayOptions: {
          show: {
            resource: ['analytics'],
            operation: ['getDashboard'],
          },
        },
        description: 'Required start date (YYYY-MM-DD) for GET /v1/analytics/dashboard',
      },
      {
        displayName: 'To Date (YYYY-MM-DD)',
        name: 'toDate',
        type: 'string',
        required: true,
        default: '',
        placeholder: '2026-08-31',
        displayOptions: {
          show: {
            resource: ['analytics'],
            operation: ['getDashboard'],
          },
        },
        description: 'Required end date (YYYY-MM-DD) for GET /v1/analytics/dashboard',
      },
      {
        displayName: 'From Date (YYYY-MM-DD)',
        name: 'fromDate',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['analytics', 'usage'],
            operation: ['getDailyMetrics', 'getUsage', 'listLogs'],
          },
        },
      },
      {
        displayName: 'To Date (YYYY-MM-DD)',
        name: 'toDate',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['analytics', 'usage'],
            operation: ['getDailyMetrics', 'getUsage', 'listLogs'],
          },
        },
      },
      {
        displayName: 'Event Name',
        name: 'eventName',
        type: 'string',
        default: 'Purchase',
        displayOptions: {
          show: { resource: ['event'], operation: ['send'] },
        },
      },
      {
        displayName: 'Event ID',
        name: 'eventId',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['event'], operation: ['send'] },
        },
        description: 'Deduplication ID matching browser tracking eventId',
      },
      {
        displayName: 'Value',
        name: 'eventValue',
        type: 'number',
        default: 0,
        displayOptions: {
          show: { resource: ['event'], operation: ['send'] },
        },
      },
      {
        displayName: 'Currency',
        name: 'currency',
        type: 'string',
        default: 'USD',
        displayOptions: {
          show: { resource: ['event'], operation: ['send'] },
        },
      },
      {
        displayName: 'User Email',
        name: 'userEmail',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['event'], operation: ['send'] },
        },
      },
      {
        displayName: 'Idempotency Key (Optional)',
        name: 'idempotencyKey',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['event'], operation: ['send'] },
        },
        description: 'Optional value for the required Idempotency-Key header. Defaults to n8n:&lt;profileId&gt;:&lt;eventId&gt;.',
      },
      {
        displayName: 'Webhook ID',
        name: 'webhookId',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['webhook'], operation: ['delete'] },
        },
      },
      {
        displayName: 'Webhook URL',
        name: 'webhookUrl',
        type: 'string',
        default: '',
        displayOptions: {
          show: { resource: ['webhook'], operation: ['create'] },
        },
      },
      {
        displayName: 'Webhook Events (JSON)',
        name: 'webhookEventsJson',
        type: 'json',
        default: '["post.published","message.received"]',
        displayOptions: {
          show: { resource: ['webhook'], operation: ['create'] },
        },
      },
      {
        displayName: 'HTTP Method',
        name: 'customMethod',
        type: 'options',
        options: [
          { name: 'DELETE', value: 'DELETE' },
          { name: 'GET', value: 'GET' },
          { name: 'PATCH', value: 'PATCH' },
          { name: 'POST', value: 'POST' },
          { name: 'PUT', value: 'PUT' },
        ],
        default: 'GET',
        displayOptions: { show: { resource: ['custom'] } },
      },
      {
        displayName: 'Endpoint Path',
        name: 'customPath',
        type: 'string',
        default: '/profiles',
        placeholder: '/posts',
        displayOptions: { show: { resource: ['custom'] } },
      },
      {
        displayName: 'Request Body (JSON)',
        name: 'customBodyJson',
        type: 'json',
        default: '',
        displayOptions: { show: { resource: ['custom'] } },
      },
      {
        displayName: 'Limit',
        name: 'limit',
        type: 'number',
        typeOptions: {
          minValue: 1,
        },
        description: 'Max number of results to return',
        default: 50,
        displayOptions: {
          show: {
            operation: ['list', 'listConversations', 'getMessages', 'listLogs'],
          },
        },
      },
      {
        displayName: 'Cursor',
        name: 'cursor',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            operation: ['list', 'listConversations', 'getMessages', 'listLogs'],
          },
        },
      },
    ],
  };

  methods = {
    loadOptions: {
      async getProfiles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const creds = await this.getCredentials('zumpoApi');
        const baseUrl = resolveBaseUrl(creds);
        const response = await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
          method: 'GET',
          url: `${baseUrl}/profiles`,
          qs: { limit: 100 },
          json: true,
        });
        const rows = extractListItems(response, ['data', 'profiles']);
        const options: INodePropertyOptions[] = [];
        for (const row of rows) {
          const id = readStringField(row, 'id', '_id');
          if (!id) continue;
          const name = readStringField(row, 'name') || id;
          options.push({ name, value: id });
        }
        return options;
      },

      async getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const creds = await this.getCredentials('zumpoApi');
        const baseUrl = resolveBaseUrl(creds);
        const profileId = readCurrentProfileId(this);
        const response = await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
          method: 'GET',
          url: `${baseUrl}/accounts`,
          qs: cleanQuery({ limit: 100, profileId }),
          json: true,
        });
        const rows = extractListItems(response, ['data', 'accounts']);
        const options: INodePropertyOptions[] = [];
        for (const row of rows) {
          const id = readStringField(row, 'id', '_id');
          if (!id) continue;
          const label = readStringField(row, 'displayName', 'username') || id;
          const platform = readStringField(row, 'platform');
          options.push({
            name: platform ? `${label} (${platform})` : label,
            value: id,
          });
        }
        return options;
      },

      async getQueues(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const creds = await this.getCredentials('zumpoApi');
        const baseUrl = resolveBaseUrl(creds);
        const profileId = readCurrentProfileId(this);
        const response = await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
          method: 'GET',
          url: `${baseUrl}/queues`,
          qs: cleanQuery({ limit: 100, profileId }),
          json: true,
        });
        const rows = extractListItems(response, ['data', 'queues']);
        const options: INodePropertyOptions[] = [];
        for (const row of rows) {
          const id = readStringField(row, 'id', '_id');
          if (!id) continue;
          const name = readStringField(row, 'name') || id;
          options.push({ name, value: id });
        }
        return options;
      },
    },
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const creds = await this.getCredentials('zumpoApi');
    const baseUrl = resolveBaseUrl(creds);
    const results: INodeExecutionData[] = [];

    for (let i = 0; i < items.length; i += 1) {
      try {
        const resource = String(this.getNodeParameter('resource', i));
        const operation = String(this.getNodeParameter('operation', i));
        const request = buildRequest(this, i, baseUrl, resource, operation);
        const response = await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
          ...request,
          json: true,
        });
        const payload: IDataObject =
          typeof response === 'object' && response !== null
            ? (response as IDataObject)
            : { result: response };
        results.push({ json: payload, pairedItem: { item: i } });
      } catch (error) {
        if (this.continueOnFail()) {
          results.push({
            json: { error: error instanceof Error ? error.message : String(error) },
            pairedItem: { item: i },
          });
          continue;
        }
        // Keep n8n's item metadata when the failure was already classified.
        throw error instanceof NodeOperationError || error instanceof NodeApiError
          ? error
          : new NodeApiError(this.getNode(), {
              message: error instanceof Error ? error.message : String(error),
            }, { itemIndex: i });
      }
    }

    return [results];
  }
}

function buildRequest(
  ctx: IExecuteFunctions,
  i: number,
  baseUrl: string,
  resource: string,
  operation: string,
): IHttpRequestOptions {
  const str = (name: string): string => String(ctx.getNodeParameter(name, i, '') ?? '').trim();
  const num = (name: string): number | undefined => {
    const raw = ctx.getNodeParameter(name, i, undefined);
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
  };
  const bool = (name: string): boolean => Boolean(ctx.getNodeParameter(name, i, false));

  if (resource === 'post') {
    if (operation === 'create') {
      const platforms = parseJsonParam(ctx, i, ctx.getNodeParameter('platformsJson', i, '[]'), 'platformsJson');
      const scheduleMode = str('scheduleMode');
      const scheduledFor = str('scheduledFor');
      const queuedFromProfile = str('queuedFromProfile');
      const queueId = str('queueId');
      const isDraft = bool('isDraft');
      const publishNow = bool('publishNow');

      const scheduleBody: Record<string, unknown> = {};
      if (scheduleMode === 'draft') {
        scheduleBody.isDraft = true;
      } else if (scheduleMode === 'publishNow') {
        scheduleBody.publishNow = true;
      } else if (scheduleMode === 'scheduledFor') {
        if (!scheduledFor) {
          throw new NodeOperationError(ctx.getNode(), 'scheduledFor is required when scheduleMode is scheduledFor.', { itemIndex: i });
        }
        scheduleBody.scheduledFor = scheduledFor;
      } else if (scheduleMode === 'queue') {
        const effectiveProfile = queuedFromProfile || str('profileId');
        if (!effectiveProfile) {
          throw new NodeOperationError(ctx.getNode(), 'queuedFromProfile is required when scheduleMode is queue.', { itemIndex: i });
        }
        scheduleBody.queuedFromProfile = effectiveProfile;
        if (queueId) scheduleBody.queueId = queueId;
      } else {
        const effectiveQueuedFromProfile = queuedFromProfile || (queueId ? str('profileId') : '');
        if (queueId && !effectiveQueuedFromProfile) {
          throw new NodeOperationError(ctx.getNode(), 'queueId requires queuedFromProfile on post:create.', { itemIndex: i });
        }
        const selectedModes = [
          isDraft,
          publishNow,
          Boolean(scheduledFor),
          Boolean(effectiveQueuedFromProfile),
        ].filter(Boolean).length;
        if (selectedModes > 1) {
          throw new NodeOperationError(ctx.getNode(), 'isDraft, publishNow, scheduledFor, and queuedFromProfile are mutually exclusive on post:create.', { itemIndex: i });
        }
        if (isDraft) scheduleBody.isDraft = true;
        else if (publishNow) scheduleBody.publishNow = true;
        else if (scheduledFor) scheduleBody.scheduledFor = scheduledFor;
        else if (effectiveQueuedFromProfile) {
          scheduleBody.queuedFromProfile = effectiveQueuedFromProfile;
          if (queueId) scheduleBody.queueId = queueId;
        }
      }

      return {
        method: 'POST',
        url: `${baseUrl}/posts`,
        body: {
          content: str('content'),
          platforms,
          ...scheduleBody,
        },
      };
    }
    if (operation === 'list') {
      return {
        method: 'GET',
        url: `${baseUrl}/posts`,
        qs: cleanQuery({
          profileId: str('profileId'),
          limit: num('limit'),
          cursor: str('cursor'),
        }),
      };
    }
    const postId = encodeURIComponent(str('postId'));
    if (operation === 'get') return { method: 'GET', url: `${baseUrl}/posts/${postId}` };
    if (operation === 'delete') return { method: 'DELETE', url: `${baseUrl}/posts/${postId}` };
    if (operation === 'retry') return { method: 'POST', url: `${baseUrl}/posts/${postId}/retry` };
    if (operation === 'update') {
      const content = str('content');
      const scheduledFor = str('scheduledFor');
      return {
        method: 'PATCH',
        url: `${baseUrl}/posts/${postId}`,
        body: {
          ...(content ? { content } : {}),
          ...(scheduledFor ? { scheduledFor } : {}),
        },
      };
    }
  }

  if (resource === 'account') {
    if (operation === 'list') {
      return {
        method: 'GET',
        url: `${baseUrl}/accounts`,
        qs: cleanQuery({
          profileId: str('profileId'),
          limit: num('limit'),
          cursor: str('cursor'),
        }),
      };
    }
    const accountId = encodeURIComponent(str('accountId'));
    if (operation === 'get') return { method: 'GET', url: `${baseUrl}/accounts/${accountId}` };
    if (operation === 'getHealth') return { method: 'GET', url: `${baseUrl}/accounts/${accountId}/health` };
    if (operation === 'disconnect') return { method: 'DELETE', url: `${baseUrl}/accounts/${accountId}` };
  }

  if (resource === 'profile') {
    if (operation === 'list') {
      return {
        method: 'GET',
        url: `${baseUrl}/profiles`,
        qs: cleanQuery({ limit: num('limit'), cursor: str('cursor') }),
      };
    }
    if (operation === 'create') {
      return { method: 'POST', url: `${baseUrl}/profiles`, body: { name: str('name') } };
    }
    const profileId = encodeURIComponent(str('profileId'));
    if (operation === 'get') return { method: 'GET', url: `${baseUrl}/profiles/${profileId}` };
    if (operation === 'delete') return { method: 'DELETE', url: `${baseUrl}/profiles/${profileId}` };
  }

  if (resource === 'inbox') {
    if (operation === 'listConversations') {
      return {
        method: 'GET',
        url: `${baseUrl}/inbox/conversations`,
        qs: cleanQuery({ limit: num('limit'), cursor: str('cursor') }),
      };
    }
    const conversationId = encodeURIComponent(str('conversationId'));
    const accountId = str('accountId');
    if (operation === 'getMessages') {
      return {
        method: 'GET',
        url: `${baseUrl}/inbox/conversations/${conversationId}/messages`,
        qs: cleanQuery({ accountId, limit: num('limit'), cursor: str('cursor') }),
      };
    }
    if (operation === 'sendMessage') {
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/conversations/${conversationId}/messages`,
        body: { accountId, message: str('messageText') },
      };
    }
    if (operation === 'addReaction') {
      const messageId = encodeURIComponent(str('messageId'));
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/conversations/${conversationId}/messages/${messageId}/reactions`,
        body: { accountId, emoji: str('emoji') },
      };
    }
    if (operation === 'markRead') {
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/conversations/${conversationId}/read`,
        body: { accountId },
      };
    }
  }

  if (resource === 'comment') {
    const rawPostId = str('postId');
    const accountId = str('accountId');
    if (operation === 'list') {
      if (rawPostId) {
        if (!accountId) {
          throw new NodeOperationError(ctx.getNode(), 'accountId is required when postId is provided for comment:list.', { itemIndex: i });
        }
        return {
          method: 'GET',
          url: `${baseUrl}/inbox/comments/${encodeURIComponent(rawPostId)}`,
          qs: cleanQuery({
            accountId,
            limit: num('limit'),
            cursor: str('cursor'),
          }),
        };
      }
      return {
        method: 'GET',
        url: `${baseUrl}/inbox/comments`,
        qs: cleanQuery({
          profileId: str('profileId'),
          accountId,
          platform: str('platform'),
          limit: num('limit'),
          cursor: str('cursor'),
        }),
      };
    }
    const postId = encodeURIComponent(rawPostId);
    const rawCommentId = str('commentId');
    if (operation === 'reply') {
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/comments/${postId}`,
        body: {
          accountId,
          message: str('messageText'),
          ...(rawCommentId ? { commentId: rawCommentId } : {}),
        },
      };
    }
    if (operation === 'hide') {
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/comments/${postId}/${encodeURIComponent(rawCommentId)}/hide`,
        body: { accountId },
      };
    }
    if (operation === 'delete') {
      return {
        method: 'DELETE',
        url: `${baseUrl}/inbox/comments/${postId}`,
        qs: cleanQuery({
          accountId,
          commentId: rawCommentId,
        }),
      };
    }
    if (operation === 'privateReply') {
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/comments/${postId}/${encodeURIComponent(rawCommentId)}/private-reply`,
        body: {
          accountId,
          message: str('messageText'),
        },
      };
    }
  }

  if (resource === 'review') {
    const accountId = str('accountId');
    if (operation === 'list') {
      const minRating = num('minRating');
      const maxRating = num('maxRating');
      return {
        method: 'GET',
        url: `${baseUrl}/inbox/reviews`,
        qs: cleanQuery({
          profileId: str('profileId'),
          accountId,
          platform: str('platform'),
          minRating: minRating !== undefined && minRating >= 1 ? minRating : undefined,
          maxRating: maxRating !== undefined && maxRating >= 1 ? maxRating : undefined,
          limit: num('limit'),
          cursor: str('cursor'),
        }),
      };
    }
    if (operation === 'reply') {
      const reviewId = encodeURIComponent(str('reviewId'));
      return {
        method: 'POST',
        url: `${baseUrl}/inbox/reviews/${reviewId}/reply`,
        body: {
          accountId,
          message: str('messageText'),
        },
      };
    }
  }

  if (resource === 'media') {
    if (operation === 'prepare') {
      return {
        method: 'POST',
        url: `${baseUrl}/media/prepare`,
        body: {
          url: str('mediaUrl'),
          target: str('mediaTarget') || 'instagram',
        },
      };
    }
    if (operation === 'presign') {
      const checksum = str('mediaChecksum');
      return {
        method: 'POST',
        url: `${baseUrl}/media/presign`,
        body: {
          mime: str('mediaMime') || 'image/jpeg',
          sizeBytes: num('mediaSizeBytes') ?? 0,
          ...(checksum ? { checksum } : {}),
        },
      };
    }
  }

  if (resource === 'tool') {
    if (operation === 'validatePostLength') {
      return {
        method: 'POST',
        url: `${baseUrl}/tools/validate/post-length`,
        body: { text: str('text') },
      };
    }
    if (operation === 'validateMedia') {
      return {
        method: 'POST',
        url: `${baseUrl}/tools/validate/media`,
        body: { url: str('mediaUrl') },
      };
    }
  }

  if (resource === 'analytics') {
    const profileId = str('profileId');
    if (operation === 'getDashboard') {
      const fromDate = str('fromDate');
      const toDate = str('toDate');
      if (!fromDate || !toDate) {
        throw new NodeOperationError(ctx.getNode(), 'fromDate and toDate (YYYY-MM-DD) are required for analytics:getDashboard.', { itemIndex: i });
      }
      return {
        method: 'GET',
        url: `${baseUrl}/analytics/dashboard`,
        qs: cleanQuery({ profileId, fromDate, toDate }),
      };
    }
    if (operation === 'getDailyMetrics') {
      return {
        method: 'GET',
        url: `${baseUrl}/analytics/daily-metrics`,
        qs: cleanQuery({ profileId, fromDate: str('fromDate'), toDate: str('toDate') }),
      };
    }
    if (operation === 'getBestTime') {
      return {
        method: 'GET',
        url: `${baseUrl}/analytics/best-time`,
        qs: cleanQuery({ profileId }),
      };
    }
  }

  if (resource === 'usage') {
    if (operation === 'getUsage') {
      return {
        method: 'GET',
        url: `${baseUrl}/usage`,
        qs: cleanQuery({
          range: str('usageRange'),
          granularity: str('usageGranularity'),
          from: str('fromDate'),
          to: str('toDate'),
        }),
      };
    }
    if (operation === 'listLogs') {
      return {
        method: 'GET',
        url: `${baseUrl}/logs`,
        qs: cleanQuery({
          profileId: str('profileId'),
          accountId: str('accountId'),
          platform: str('platform'),
          status: str('logStatus'),
          type: str('logType'),
          from: str('fromDate'),
          to: str('toDate'),
          limit: num('limit'),
          cursor: str('cursor'),
        }),
      };
    }
  }

  if (resource === 'event') {
    if (operation === 'send') {
      const profileId = str('profileId');
      if (!profileId) {
        throw new NodeOperationError(ctx.getNode(), 'profileId is required for event:send.', { itemIndex: i });
      }
      const eventId = str('eventId') || `n8n_${Date.now()}_${i}`;
      const idempotencyKey = str('idempotencyKey') || `n8n:${profileId}:${eventId}`;
      const value = num('eventValue');
      const email = str('userEmail');
      return {
        method: 'POST',
        url: `${baseUrl}/events`,
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: {
          profileId,
          events: [
            {
              eventName: str('eventName') || 'Purchase',
              eventTime: Math.floor(Date.now() / 1000),
              eventId,
              ...(value !== undefined && value > 0 ? { value, currency: str('currency') || 'USD' } : {}),
              user: email ? { email } : {},
            },
          ],
        },
      };
    }
    if (operation === 'list') {
      return {
        method: 'GET',
        url: `${baseUrl}/events`,
        qs: cleanQuery({ profileId: str('profileId'), limit: num('limit'), cursor: str('cursor') }),
      };
    }
  }

  if (resource === 'webhook') {
    if (operation === 'list') {
      return {
        method: 'GET',
        url: `${baseUrl}/webhooks`,
        qs: cleanQuery({ limit: num('limit'), cursor: str('cursor') }),
      };
    }
    if (operation === 'create') {
      const events = parseJsonParam(
        ctx,
        i,
        ctx.getNodeParameter('webhookEventsJson', i, '["post.published"]'),
        'webhookEventsJson',
      );
      return {
        method: 'POST',
        url: `${baseUrl}/webhooks`,
        body: {
          url: str('webhookUrl'),
          events,
        },
      };
    }
    if (operation === 'delete') {
      return { method: 'DELETE', url: `${baseUrl}/webhooks/${encodeURIComponent(str('webhookId'))}` };
    }
  }

  if (resource === 'queue') {
    if (operation === 'list') {
      return {
        method: 'GET',
        url: `${baseUrl}/queues`,
        qs: cleanQuery({ profileId: str('profileId'), limit: num('limit'), cursor: str('cursor') }),
      };
    }
    if (operation === 'create') {
      const slots = parseJsonParam(
        ctx,
        i,
        ctx.getNodeParameter('slotsJson', i, '[{"id":"slot_1","dayOfWeek":1,"time":"09:00"}]'),
        'slotsJson',
      );
      if (!Array.isArray(slots) || slots.length === 0) {
        throw new NodeOperationError(ctx.getNode(), 'slotsJson must be a non-empty JSON array of queue slot objects.', { itemIndex: i });
      }
      const timezone = str('timezone');
      return {
        method: 'POST',
        url: `${baseUrl}/queues`,
        body: {
          profileId: str('profileId'),
          name: str('name'),
          slots,
          ...(timezone ? { timezone } : {}),
        },
      };
    }
  }

  if (resource === 'custom' && operation === 'request') {
    const method = (str('customMethod') || 'GET') as IHttpRequestOptions['method'];
    const rawPath = str('customPath') || '/profiles';
    const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const body = parseJsonParam(ctx, i, ctx.getNodeParameter('customBodyJson', i, ''), 'customBodyJson');
    return {
      method,
      url: `${baseUrl}${path}`,
      ...(body !== undefined ? { body } : {}),
    };
  }

  throw new NodeOperationError(ctx.getNode(), `Unsupported Zumpo resource/operation: ${resource}/${operation}`, { itemIndex: i });
}

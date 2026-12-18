import { additionalFields } from './AdditionalFields';
import { NodeConnectionTypes } from 'n8n-workflow';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  IDataObject,
  IHookFunctions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
} from '../../n8n-types';

const DEFAULT_BASE_URL = 'https://api.zumpo.io/v1';
const SIGNATURE_TOLERANCE_SECONDS = 300;

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  target: string,
): string | undefined {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    const single = Array.isArray(value) ? value[0] : value;
    if (typeof single === 'string' && single.length > 0) return single;
  }
  return undefined;
}

export function verifyZumpoTriggerSignature(input: {
  readonly secret: string;
  readonly rawBody: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly nowSeconds?: number;
}): boolean {
  const zumpoSig = readHeader(input.headers, 'x-zumpo-signature');
  const zumpoTs = readHeader(input.headers, 'x-zumpo-timestamp');
  if (zumpoSig && zumpoTs) {
    if (!/^[0-9a-f]{64}$/i.test(zumpoSig)) return false;
    const ts = Number(zumpoTs);
    if (!Number.isInteger(ts)) return false;
    const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (Math.abs(now - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;
    const expected = Buffer.from(
      createHmac('sha256', input.secret).update(`${ts}.${input.rawBody}`, 'utf8').digest('hex'),
      'hex',
    );
    const given = Buffer.from(zumpoSig.toLowerCase(), 'hex');
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  const zernioSig = readHeader(input.headers, 'x-zernio-signature');
  if (zernioSig && /^[0-9a-f]{64}$/i.test(zernioSig)) {
    const expected = Buffer.from(
      createHmac('sha256', input.secret).update(input.rawBody, 'utf8').digest('hex'),
      'hex',
    );
    const given = Buffer.from(zernioSig.toLowerCase(), 'hex');
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  return false;
}

export class ZumpoTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Zumpo Trigger',
    name: 'zumpoTrigger',
    icon: { light: 'file:zumpo.svg', dark: 'file:zumpo.svg' },
    group: ['trigger'],
    version: [1, 2],
    subtitle: '={{$parameter["events"].join(", ")}}',
    description: 'Starts the workflow when Zumpo delivers a real-time webhook event',
    defaults: {
      name: 'Zumpo Trigger',
    },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [
      {
        name: 'zumpoApi',
        required: true,
      },
    ],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'webhook',
      },
    ],
    properties: [
      {
        displayName: 'Events',
        name: 'events',
        type: 'multiOptions',
        required: true,
        default: ['post.published'],
        options: [
          { name: 'Account Connected', value: 'account.connected' },
          { name: 'Account Disconnected', value: 'account.disconnected' },
          { name: 'Ad Status Changed', value: 'ad.status_changed' },
          { name: 'Comment Received', value: 'comment.received' },
          { name: 'Conversion Received', value: 'conversion.received' },
          { name: 'Lead Received', value: 'lead.received' },
          { name: 'Message Received', value: 'message.received' },
          { name: 'Post Failed', value: 'post.failed' },
          { name: 'Post Published', value: 'post.published' },
          { name: 'Post Scheduled', value: 'post.scheduled' },
          { name: 'Review New', value: 'review.new' },
        ],
        description: 'Zumpo webhook event types that trigger this workflow',
      },
      ...additionalFields({}, [{
        displayName: 'Webhook Secret Override',
        name: 'webhookSecret',
        type: 'string',
        typeOptions: { password: true },
        default: '',
        description: 'When provided (or returned on auto-registration), incoming webhook signatures are strictly verified',
      }]),
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const staticData = this.getWorkflowStaticData('node');
        const storedId = typeof staticData.webhookId === 'string' ? staticData.webhookId.trim() : '';
        const webhookUrl = this.getNodeWebhookUrl('default') ?? '';
        if (!storedId && !webhookUrl) return false;

        const creds = await this.getCredentials('zumpoApi');
        const baseUrl = String(creds.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
        let cursor: string | undefined;
        const maxPages = 20;

        for (let page = 0; page < maxPages; page += 1) {
          const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
            method: 'GET',
            url: `${baseUrl}/webhooks`,
            qs: cursor ? { limit: 100, cursor } : { limit: 100 },
            json: true,
          })) as IDataObject | IDataObject[];

          const items: IDataObject[] = Array.isArray(response)
            ? response
            : Array.isArray(response?.data)
              ? (response.data as IDataObject[])
              : [];

          for (const item of items) {
            if (item.enabled === false) continue;
            const itemId = typeof item.id === 'string' ? item.id : '';
            const itemUrl = typeof item.url === 'string' ? item.url : '';
            if (storedId && itemId === storedId) {
              return true;
            }
            if (!storedId && webhookUrl && itemUrl === webhookUrl && itemId) {
              staticData.webhookId = itemId;
              return true;
            }
          }

          if (
            !Array.isArray(response) &&
            response?.hasMore === true &&
            typeof response.nextCursor === 'string' &&
            response.nextCursor.length > 0
          ) {
            cursor = response.nextCursor;
            continue;
          }
          break;
        }

        delete staticData.webhookId;
        delete staticData.webhookSecret;
        return false;
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const webhookUrl = this.getNodeWebhookUrl('default');
        if (!webhookUrl) return false;
        const creds = await this.getCredentials('zumpoApi');
        const baseUrl = String(creds.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
        const events = this.getNodeParameter('events', ['post.published']) as string[];
        const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
          method: 'POST',
          url: `${baseUrl}/webhooks`,
          body: { url: webhookUrl, events },
          json: true,
        })) as IDataObject;
        const staticData = this.getWorkflowStaticData('node');
        if (typeof response.id === 'string') staticData.webhookId = response.id;
        if (typeof response.secret === 'string') staticData.webhookSecret = response.secret;
        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const staticData = this.getWorkflowStaticData('node');
        const webhookId = staticData.webhookId;
        if (typeof webhookId !== 'string' || webhookId === '') return true;
        const creds = await this.getCredentials('zumpoApi');
        const baseUrl = String(creds.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
        try {
          await this.helpers.httpRequestWithAuthentication.call(this, 'zumpoApi', {
            method: 'DELETE',
            url: `${baseUrl}/webhooks/${encodeURIComponent(webhookId)}`,
            json: true,
          });
        } finally {
          delete staticData.webhookId;
          delete staticData.webhookSecret;
        }
        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const req = this.getRequestObject();
    const headers = this.getHeaderData();
    const body = this.getBodyData();
    const staticData = this.getWorkflowStaticData('node');
    const fields = this.getNodeParameter('additionalFields', {}) as IDataObject;
    const configuredSecret =
      String(fields?.webhookSecret ?? this.getNodeParameter('webhookSecret', '') ?? '').trim() ||
      (typeof staticData.webhookSecret === 'string' ? staticData.webhookSecret : '');

    if (configuredSecret !== '') {
      const rawBody =
        typeof req.rawBody === 'string'
          ? req.rawBody
          : Buffer.isBuffer(req.rawBody)
            ? req.rawBody.toString('utf8')
            : JSON.stringify(body);
      const valid = verifyZumpoTriggerSignature({
        secret: configuredSecret,
        rawBody,
        headers,
      });
      if (!valid) {
        const res = this.getResponseObject();
        const errorBody = { error: 'invalid_signature' };
        if (typeof res.status === 'function') {
          const chained = res.status(401);
          if (typeof chained.json === 'function') {
            chained.json(errorBody);
          } else if (typeof chained.send === 'function') {
            chained.send(errorBody);
          } else if (typeof chained.end === 'function') {
            chained.end(JSON.stringify(errorBody));
          }
        } else if (typeof res.writeHead === 'function') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end?.(JSON.stringify(errorBody));
        }
        return {
          noWebhookResponse: true,
        };
      }
    }

    return {
      workflowData: [this.helpers.returnJsonArray(body)],
    };
  }
}

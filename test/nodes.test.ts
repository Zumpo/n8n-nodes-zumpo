import { NodeApiError, NodeHelpers, NodeOperationError, type INodeProperties as N8nProperty } from 'n8n-workflow';
import { createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Zumpo,
  ZumpoApi,
  ZumpoTrigger,
  verifyZumpoTriggerSignature,
  type IDataObject,
  type IExecuteFunctions,
  type IHookFunctions,
  type IHttpRequestOptions,
  type ILoadOptionsFunctions,
  type IWebhookFunctions,
} from '../index';

const tempDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function createExecuteMock(
  params: Record<string, unknown>,
  response: unknown = { ok: true },
  typeVersion = 1,
): { ctx: IExecuteFunctions; calls: IHttpRequestOptions[] } {
  const calls: IHttpRequestOptions[] = [];
  const ctx: IExecuteFunctions = {
    getNode: () => ({
      id: 'zumpo', name: 'Zumpo', type: 'n8n-nodes-zumpo.zumpo',
      typeVersion, parameters: {}, position: [0, 0],
    }),
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name: string, _idx: number, fallback?: unknown) =>
      name in params ? params[name] : fallback,
    getCredentials: async () => ({
      apiKey: 'sk_test_' + 'a'.repeat(64),
      baseUrl: 'https://api.example.test/v1',
    }),
    continueOnFail: () => false,
    helpers: {
      async httpRequestWithAuthentication(_cred, options) {
        expect(this).toBe(ctx);
        calls.push(options);
        return response;
      },
      returnJsonArray: (items) =>
        (Array.isArray(items) ? items : [items]).map((json) => ({ json })),
    },
  };
  return { ctx, calls };
}

function editorParams(node: Zumpo | ZumpoTrigger, params: IDataObject, typeVersion: number): IDataObject {
  return NodeHelpers.getNodeParameters(
    node.description.properties as N8nProperty[],
    params as import('n8n-workflow').INodeParameters,
    true, false, { typeVersion },
    node.description as import('n8n-workflow').INodeTypeDescription,
  ) ?? {};
}

function createLoadOptionsMock(
  currentParams: Record<string, unknown>,
  response: unknown,
): { ctx: ILoadOptionsFunctions; calls: IHttpRequestOptions[] } {
  const calls: IHttpRequestOptions[] = [];
  const ctx: ILoadOptionsFunctions = {
    getCurrentNodeParameter: (name: string) => currentParams[name],
    getCredentials: async () => ({
      apiKey: 'sk_test_' + 'a'.repeat(64),
      baseUrl: 'https://api.example.test/v1',
    }),
    helpers: {
      async httpRequestWithAuthentication(_cred, options) {
        expect(this).toBe(ctx);
        calls.push(options);
        return response;
      },
    },
  };
  return { ctx, calls };
}

describe('n8n-nodes-zumpo', () => {
  it('defines ZumpoApi credential with Bearer auth and /auth/verify test endpoint', () => {
    const cred = new ZumpoApi();
    expect(cred.name).toBe('zumpoApi');
    expect(cred.authenticate.properties.headers).toMatchObject({
      Authorization: '=Bearer {{$credentials.apiKey}}',
    });
    expect(cred.test.request).toMatchObject({
      baseURL: '={{$credentials.baseUrl}}', method: 'GET', url: '/auth/verify',
    });
  });

  it('loads dynamic dropdown options via getProfiles, getAccounts, and getQueues', async () => {
    const node = new Zumpo();

    const profilesMock = createLoadOptionsMock(
      {},
      {
        data: [
          { id: 'prof_1', name: 'Acme Brand' },
          { id: 'prof_2', name: 'Personal' },
        ],
      },
    );
    const profiles = await node.methods.loadOptions.getProfiles.call(profilesMock.ctx);
    expect(profilesMock.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/profiles',
      qs: { limit: 100 },
      json: true,
    });
    expect(profiles).toEqual([
      { name: 'Acme Brand', value: 'prof_1' },
      { name: 'Personal', value: 'prof_2' },
    ]);

    const accountsAllMock = createLoadOptionsMock(
      {},
      {
        data: [
          { id: 'acc_1', displayName: 'Acme HQ', username: 'acmehq', platform: 'instagram' },
          { id: 'acc_2', displayName: null, username: 'acme_x', platform: 'twitter' },
        ],
      },
    );
    const accountsAll = await node.methods.loadOptions.getAccounts.call(accountsAllMock.ctx);
    expect(accountsAllMock.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/accounts',
      qs: { limit: 100 },
      json: true,
    });
    expect(accountsAll).toEqual([
      { name: 'Acme HQ (instagram)', value: 'acc_1' },
      { name: 'acme_x (twitter)', value: 'acc_2' },
    ]);

    const accountsFilteredMock = createLoadOptionsMock(
      { profileId: 'prof_1' },
      {
        data: [{ id: 'acc_1', displayName: 'Acme HQ', username: 'acmehq', platform: 'instagram' }],
      },
    );
    const accountsFiltered = await node.methods.loadOptions.getAccounts.call(
      accountsFilteredMock.ctx,
    );
    expect(accountsFilteredMock.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/accounts',
      qs: { limit: 100, profileId: 'prof_1' },
    });
    expect(accountsFiltered).toEqual([{ name: 'Acme HQ (instagram)', value: 'acc_1' }]);

    const queuesMock = createLoadOptionsMock(
      { profileId: 'prof_1' },
      {
        data: [
          { id: 'q_1', name: 'Morning Slots' },
          { id: 'q_2', name: 'Evening Slots' },
        ],
      },
    );
    const queues = await node.methods.loadOptions.getQueues.call(queuesMock.ctx);
    expect(queuesMock.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/queues',
      qs: { limit: 100, profileId: 'prof_1' },
      json: true,
    });
    expect(queues).toEqual([
      { name: 'Morning Slots', value: 'q_1' },
      { name: 'Evening Slots', value: 'q_2' },
    ]);
  });

  it('executes post:create, inbox:sendMessage, event:send, and custom:request accurately', async () => {
    const node = new Zumpo();

    const postRun = createExecuteMock(
      {
        resource: 'post',
        operation: 'create',
        content: 'Hello from n8n!',
        platformsJson: '[{"platform":"twitter","accountId":"65f000000000000000000002"}]',
        scheduleMode: 'publishNow',
      },
      { id: 'post_1' },
    );
    const [postOut] = await node.execute.call(postRun.ctx);
    expect(postOut![0]!.json).toEqual({ id: 'post_1' });
    expect(postRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/posts',
      body: {
        content: 'Hello from n8n!',
        platforms: [{ platform: 'twitter', accountId: '65f000000000000000000002' }],
        publishNow: true,
      },
    });
    expect(postRun.calls[0]!.body).not.toHaveProperty('profileId');

    const queuedPostRun = createExecuteMock({
      resource: 'post',
      operation: 'create',
      content: 'Queued from n8n!',
      platformsJson: '[{"platform":"twitter","accountId":"65f000000000000000000002"}]',
      scheduleMode: 'queue',
      queuedFromProfile: '65f000000000000000000001',
      queueId: '65f000000000000000000003',
    });
    await node.execute.call(queuedPostRun.ctx);
    expect(queuedPostRun.calls[0]!.body).toEqual({
      content: 'Queued from n8n!',
      platforms: [{ platform: 'twitter', accountId: '65f000000000000000000002' }],
      queuedFromProfile: '65f000000000000000000001',
      queueId: '65f000000000000000000003',
    });

    const conflictingPostRun = createExecuteMock({
      resource: 'post',
      operation: 'create',
      content: 'Conflict!',
      platformsJson: '[]',
      publishNow: true,
      scheduledFor: '2026-09-01T10:00:00Z',
    });
    await expect(node.execute.call(conflictingPostRun.ctx)).rejects.toThrow(/mutually exclusive/i);

    const orphanQueueRun = createExecuteMock({
      resource: 'post',
      operation: 'create',
      content: 'Orphan queue',
      platformsJson: '[]',
      queueId: 'q_1',
    });
    await expect(node.execute.call(orphanQueueRun.ctx)).rejects.toThrow(/queuedFromProfile/i);

    const inboxRun = createExecuteMock({
      resource: 'inbox',
      operation: 'sendMessage',
      conversationId: 'conv_9',
      accountId: 'acc_2',
      messageText: 'Reply from workflow',
    });
    await node.execute.call(inboxRun.ctx);
    expect(inboxRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/inbox/conversations/conv_9/messages',
      body: { accountId: 'acc_2', message: 'Reply from workflow' },
    });

    const eventRun = createExecuteMock({
      resource: 'event',
      operation: 'send',
      profileId: '65f000000000000000000001',
      eventName: 'Purchase',
      eventId: 'ord_777',
      eventValue: 49.9,
      currency: 'USD',
      userEmail: 'buyer@example.com',
    });
    await node.execute.call(eventRun.ctx);
    expect(eventRun.calls[0]!.url).toBe('https://api.example.test/v1/events');
    expect(eventRun.calls[0]!.headers).toEqual({
      'Idempotency-Key': 'n8n:65f000000000000000000001:ord_777',
    });
    expect(
      (eventRun.calls[0]!.body as { events: Array<{ eventId: string; value: number }> }).events[0],
    ).toMatchObject({ eventId: 'ord_777', value: 49.9, currency: 'USD' });

    const queueCreateRun = createExecuteMock({
      resource: 'queue',
      operation: 'create',
      profileId: '65f000000000000000000001',
      name: 'Weekday Morning',
      slotsJson: '[{"id":"slot_1","dayOfWeek":1,"time":"09:30"}]',
      timezone: 'Europe/Istanbul',
    });
    await node.execute.call(queueCreateRun.ctx);
    expect(queueCreateRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/queues',
      body: {
        profileId: '65f000000000000000000001',
        name: 'Weekday Morning',
        slots: [{ id: 'slot_1', dayOfWeek: 1, time: '09:30' }],
        timezone: 'Europe/Istanbul',
      },
    });

    const dashboardMissingDates = createExecuteMock({
      resource: 'analytics',
      operation: 'getDashboard',
      profileId: '65f000000000000000000001',
    });
    await expect(node.execute.call(dashboardMissingDates.ctx)).rejects.toThrow(/fromDate and toDate/i);

    const webhookCreateRun = createExecuteMock({
      resource: 'webhook',
      operation: 'create',
      webhookUrl: 'https://hooks.example.com/zumpo',
      webhookEventsJson: '["post.published"]',
      name: 'ignored-legacy-name',
    });
    await node.execute.call(webhookCreateRun.ctx);
    expect(webhookCreateRun.calls[0]!.body).toEqual({
      url: 'https://hooks.example.com/zumpo',
      events: ['post.published'],
    });

    const webhookListRun = createExecuteMock({
      resource: 'webhook',
      operation: 'list',
      limit: 25,
      cursor: 'wh_cur_1',
    });
    await node.execute.call(webhookListRun.ctx);
    expect(webhookListRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/webhooks',
      qs: { limit: 25, cursor: 'wh_cur_1' },
    });

    const commentMissingAccountRun = createExecuteMock({
      resource: 'comment',
      operation: 'list',
      postId: 'post_42',
    });
    await expect(node.execute.call(commentMissingAccountRun.ctx)).rejects.toThrow(/accountId is required/i);

    const customRun = createExecuteMock({
      resource: 'custom',
      operation: 'request',
      customMethod: 'GET',
      customPath: '/usage',
    });
    await node.execute.call(customRun.ctx);
    expect(customRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/usage',
    });
  });

  it('executes media resource operations (prepare, presign) against real Zumpo endpoints', async () => {
    const node = new Zumpo();

    const prepareRun = createExecuteMock(
      {
        resource: 'media',
        operation: 'prepare',
        mediaUrl: 'https://cdn.example.com/photo.png',
        mediaTarget: 'instagram_story',
      },
      { url: 'https://prepared.example.com/photo.jpg', changed: true },
    );
    const [prepareOut] = await node.execute.call(prepareRun.ctx);
    expect(prepareOut![0]!.json).toMatchObject({ changed: true });
    expect(prepareRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/media/prepare',
      body: {
        url: 'https://cdn.example.com/photo.png',
        target: 'instagram_story',
      },
    });

    const presignRun = createExecuteMock({
      resource: 'media',
      operation: 'presign',
      mediaMime: 'video/mp4',
      mediaSizeBytes: 1048576,
      mediaChecksum: 'a'.repeat(64),
    });
    await node.execute.call(presignRun.ctx);
    expect(presignRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/media/presign',
      body: {
        mime: 'video/mp4',
        sizeBytes: 1048576,
        checksum: 'a'.repeat(64),
      },
    });
  });

  it('executes comment resource operations (list, reply, hide, delete, privateReply)', async () => {
    const node = new Zumpo();

    const listAllRun = createExecuteMock({
      resource: 'comment',
      operation: 'list',
      profileId: 'prof_1',
      accountId: 'acc_1',
      platform: 'instagram',
      limit: 25,
    });
    await node.execute.call(listAllRun.ctx);
    expect(listAllRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/inbox/comments',
      qs: {
        profileId: 'prof_1',
        accountId: 'acc_1',
        platform: 'instagram',
        limit: 25,
      },
    });

    const listPostRun = createExecuteMock({
      resource: 'comment',
      operation: 'list',
      postId: 'post_42',
      accountId: 'acc_1',
      limit: 10,
      cursor: 'cur_next',
    });
    await node.execute.call(listPostRun.ctx);
    expect(listPostRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/inbox/comments/post_42',
      qs: {
        accountId: 'acc_1',
        limit: 10,
        cursor: 'cur_next',
      },
    });

    const replyRun = createExecuteMock({
      resource: 'comment',
      operation: 'reply',
      postId: 'post_42',
      commentId: 'cmt_7',
      accountId: 'acc_1',
      messageText: 'Thanks for commenting!',
    });
    await node.execute.call(replyRun.ctx);
    expect(replyRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/inbox/comments/post_42',
      body: {
        accountId: 'acc_1',
        message: 'Thanks for commenting!',
        commentId: 'cmt_7',
      },
    });

    const hideRun = createExecuteMock({
      resource: 'comment',
      operation: 'hide',
      postId: 'post_42',
      commentId: 'cmt_7',
      accountId: 'acc_1',
    });
    await node.execute.call(hideRun.ctx);
    expect(hideRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/inbox/comments/post_42/cmt_7/hide',
      body: { accountId: 'acc_1' },
    });

    const deleteRun = createExecuteMock({
      resource: 'comment',
      operation: 'delete',
      postId: 'post_42',
      commentId: 'cmt_7',
      accountId: 'acc_1',
    });
    await node.execute.call(deleteRun.ctx);
    expect(deleteRun.calls[0]).toMatchObject({
      method: 'DELETE',
      url: 'https://api.example.test/v1/inbox/comments/post_42',
      qs: { accountId: 'acc_1', commentId: 'cmt_7' },
    });

    const privateReplyRun = createExecuteMock({
      resource: 'comment',
      operation: 'privateReply',
      postId: 'post_42',
      commentId: 'cmt_7',
      accountId: 'acc_1',
      messageText: 'Sent you a DM with details.',
    });
    await node.execute.call(privateReplyRun.ctx);
    expect(privateReplyRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/inbox/comments/post_42/cmt_7/private-reply',
      body: {
        accountId: 'acc_1',
        message: 'Sent you a DM with details.',
      },
    });
  });

  it('executes review, tool, and usage resource operations accurately', async () => {
    const node = new Zumpo();

    const reviewListRun = createExecuteMock({
      resource: 'review',
      operation: 'list',
      profileId: 'prof_1',
      accountId: 'acc_gbp',
      platform: 'googlebusiness',
      minRating: 4,
      maxRating: 0,
      limit: 15,
    });
    await node.execute.call(reviewListRun.ctx);
    expect(reviewListRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/inbox/reviews',
      qs: {
        profileId: 'prof_1',
        accountId: 'acc_gbp',
        platform: 'googlebusiness',
        minRating: 4,
        limit: 15,
      },
    });
    expect(reviewListRun.calls[0]!.qs).not.toHaveProperty('maxRating');

    const reviewReplyRun = createExecuteMock({
      resource: 'review',
      operation: 'reply',
      reviewId: 'rev_99',
      accountId: 'acc_gbp',
      messageText: 'Thank you for your review!',
    });
    await node.execute.call(reviewReplyRun.ctx);
    expect(reviewReplyRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/inbox/reviews/rev_99/reply',
      body: {
        accountId: 'acc_gbp',
        message: 'Thank you for your review!',
      },
    });

    const validateLengthRun = createExecuteMock({
      resource: 'tool',
      operation: 'validatePostLength',
      text: 'Checking character count for https://zumpo.io',
    });
    await node.execute.call(validateLengthRun.ctx);
    expect(validateLengthRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/tools/validate/post-length',
      body: { text: 'Checking character count for https://zumpo.io' },
    });

    const validateMediaRun = createExecuteMock({
      resource: 'tool',
      operation: 'validateMedia',
      mediaUrl: 'https://cdn.example.com/clip.mp4',
    });
    await node.execute.call(validateMediaRun.ctx);
    expect(validateMediaRun.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/v1/tools/validate/media',
      body: { url: 'https://cdn.example.com/clip.mp4' },
    });

    const usageRun = createExecuteMock({
      resource: 'usage',
      operation: 'getUsage',
      usageRange: '30d',
      usageGranularity: 'day',
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
    });
    await node.execute.call(usageRun.ctx);
    expect(usageRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/usage',
      qs: {
        range: '30d',
        granularity: 'day',
        from: '2026-08-01',
        to: '2026-08-31',
      },
    });

    const logsRun = createExecuteMock({
      resource: 'usage',
      operation: 'listLogs',
      profileId: 'prof_1',
      accountId: 'acc_1',
      platform: 'twitter',
      logStatus: 'failed',
      logType: 'publishing',
      limit: 50,
      cursor: 'log_cur_2',
    });
    await node.execute.call(logsRun.ctx);
    expect(logsRun.calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/logs',
      qs: {
        profileId: 'prof_1',
        accountId: 'acc_1',
        platform: 'twitter',
        status: 'failed',
        type: 'publishing',
        limit: 50,
        cursor: 'log_cur_2',
      },
    });
  });

  it('registers/deletes ZumpoTrigger webhooks, checks remote existence, and enforces HTTP 401 on invalid HMAC-SHA256', async () => {
    const trigger = new ZumpoTrigger();
    const staticData: IDataObject = {};
    const hookCalls: IHttpRequestOptions[] = [];
    let remoteWebhooks: Array<{ id: string; url: string; enabled: boolean }> = [];

    const hookCtx: IHookFunctions = {
      getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/zumpo',
      getNodeParameter: (name: string, fallback?: unknown) =>
        name === 'events' ? ['post.published', 'message.received'] : fallback,
      getWorkflowStaticData: () => staticData,
      getCredentials: async () => ({ baseUrl: 'https://api.example.test/v1' }),
      helpers: {
        async httpRequestWithAuthentication(_cred, opts) {
          expect(this).toBe(hookCtx);
          hookCalls.push(opts);
          if (opts.method === 'GET') {
            return { data: remoteWebhooks, hasMore: false, nextCursor: null };
          }
          if (opts.method === 'POST') {
            remoteWebhooks = [
              { id: 'wh_99', url: 'https://n8n.example.com/webhook/zumpo', enabled: true },
            ];
            return { id: 'wh_99', secret: 'whsec_live_123' };
          }
          if (opts.method === 'DELETE') {
            remoteWebhooks = [];
            return {};
          }
          return {};
        },
      },
    };

    expect(await trigger.webhookMethods.default.checkExists.call(hookCtx)).toBe(false);
    expect(await trigger.webhookMethods.default.create.call(hookCtx)).toBe(true);
    expect(staticData).toEqual({ webhookId: 'wh_99', webhookSecret: 'whsec_live_123' });
    expect(await trigger.webhookMethods.default.checkExists.call(hookCtx)).toBe(true);

    // If the webhook was disabled remotely, checkExists clears stale staticData and returns false.
    remoteWebhooks = [{ id: 'wh_99', url: 'https://n8n.example.com/webhook/zumpo', enabled: false }];
    expect(await trigger.webhookMethods.default.checkExists.call(hookCtx)).toBe(false);
    expect(staticData).toEqual({});

    // Re-create for signature verification and delete test.
    expect(await trigger.webhookMethods.default.create.call(hookCtx)).toBe(true);

    const payload = JSON.stringify({ id: 'evt_1', type: 'post.published', data: { postId: 'p1' } });
    const nowSec = Math.floor(Date.now() / 1000);
    const validSig = createHmac('sha256', 'whsec_live_123')
      .update(`${nowSec}.${payload}`, 'utf8')
      .digest('hex');

    // Invalid signature -> writes HTTP 401 on response object and returns noWebhookResponse: true
    let writtenStatus = 0;
    let writtenBody: unknown;
    const badWebhookCtx: IWebhookFunctions = {
      getRequestObject: () => ({
        rawBody: payload,
        headers: { 'x-zumpo-signature': '0'.repeat(64), 'x-zumpo-timestamp': String(nowSec) },
      }),
      getResponseObject: () => ({
        status(code: number) {
          writtenStatus = code;
          return {
            json(body: unknown) {
              writtenBody = body;
            },
          };
        },
      }),
      getBodyData: () => JSON.parse(payload) as IDataObject,
      getHeaderData: () => ({
        'x-zumpo-signature': '0'.repeat(64),
        'x-zumpo-timestamp': String(nowSec),
      }),
      getNodeParameter: (_name, fallback) => fallback,
      getWorkflowStaticData: () => staticData,
      helpers: {
        returnJsonArray: (items) =>
          (Array.isArray(items) ? items : [items]).map((json) => ({ json })),
      },
    };
    const badRes = await trigger.webhook.call(badWebhookCtx);
    expect(badRes.workflowData).toBeUndefined();
    expect(badRes.noWebhookResponse).toBe(true);
    expect(writtenStatus).toBe(401);
    expect(writtenBody).toEqual({ error: 'invalid_signature' });

    // Valid signature -> emits workflowData
    const okWebhookCtx: IWebhookFunctions = {
      ...badWebhookCtx,
      getRequestObject: () => ({
        rawBody: payload,
        headers: { 'x-zumpo-signature': validSig, 'x-zumpo-timestamp': String(nowSec) },
      }),
      getHeaderData: () => ({
        'x-zumpo-signature': validSig,
        'x-zumpo-timestamp': String(nowSec),
      }),
    };
    const okRes = await trigger.webhook.call(okWebhookCtx);
    expect(okRes.workflowData?.[0]?.[0]?.json).toMatchObject({ type: 'post.published' });

    // Stale timestamp (>5 min) rejected
    expect(
      verifyZumpoTriggerSignature({
        secret: 'whsec_live_123',
        rawBody: payload,
        headers: { 'x-zumpo-signature': validSig, 'x-zumpo-timestamp': String(nowSec) },
        nowSeconds: nowSec + 600,
      }),
    ).toBe(false);

    // A v2 override must take priority over the registration secret, and a
    // missing override must keep signature verification active.
    const overridden = await trigger.webhook.call({
      ...okWebhookCtx,
      getNodeParameter: (name, fallback) => name === 'additionalFields'
        ? { webhookSecret: randomBytes(32).toString('hex') } : fallback,
    });
    expect(overridden.workflowData).toBeUndefined();
    expect(overridden.noWebhookResponse).toBe(true);

    // Delete cleans staticData
    expect(await trigger.webhookMethods.default.delete.call(hookCtx)).toBe(true);
    const deleteCall = hookCalls.find((call) => call.method === 'DELETE');
    expect(deleteCall).toMatchObject({
      method: 'DELETE',
      url: 'https://api.example.test/v1/webhooks/wh_99',
    });
    expect(staticData).toEqual({});
  });

  it('sets usableAsTool and executes every declared resource operation cleanly', async () => {
    const node = new Zumpo();
    const trigger = new ZumpoTrigger();
    expect(node.description.usableAsTool).toBe(true);

    const sampleParams: Array<{
      label: string;
      params: Record<string, unknown>;
    }> = [
      {
        label: 'post:create (publishNow)',
        params: {
          resource: 'post',
          operation: 'create',
          content: 'Launch day',
          platformsJson: '[{"platform":"twitter","accountId":"65f000000000000000000002"}]',
          scheduleMode: 'publishNow',
        },
      },
      {
        label: 'post:create (queue)',
        params: {
          resource: 'post',
          operation: 'create',
          content: 'Queued post',
          platformsJson: '[{"platform":"twitter","accountId":"65f000000000000000000002"}]',
          scheduleMode: 'queue',
          queuedFromProfile: '65f000000000000000000001',
          queueId: '65f000000000000000000003',
        },
      },
      { label: 'post:get', params: { resource: 'post', operation: 'get', postId: '65f000000000000000000010' } },
      { label: 'post:list', params: { resource: 'post', operation: 'list', profileId: '65f000000000000000000001', limit: 20 } },
      { label: 'post:update', params: { resource: 'post', operation: 'update', postId: '65f000000000000000000010', content: 'Updated' } },
      { label: 'post:delete', params: { resource: 'post', operation: 'delete', postId: '65f000000000000000000010' } },
      { label: 'post:retry', params: { resource: 'post', operation: 'retry', postId: '65f000000000000000000010' } },
      { label: 'account:list', params: { resource: 'account', operation: 'list', profileId: '65f000000000000000000001', limit: 20 } },
      { label: 'account:get', params: { resource: 'account', operation: 'get', accountId: '65f000000000000000000002' } },
      { label: 'account:getHealth', params: { resource: 'account', operation: 'getHealth', accountId: '65f000000000000000000002' } },
      { label: 'account:disconnect', params: { resource: 'account', operation: 'disconnect', accountId: '65f000000000000000000002' } },
      { label: 'profile:list', params: { resource: 'profile', operation: 'list', limit: 20 } },
      { label: 'profile:create', params: { resource: 'profile', operation: 'create', name: 'Acme' } },
      { label: 'profile:get', params: { resource: 'profile', operation: 'get', profileId: '65f000000000000000000001' } },
      { label: 'profile:delete', params: { resource: 'profile', operation: 'delete', profileId: '65f000000000000000000001' } },
      { label: 'inbox:listConversations', params: { resource: 'inbox', operation: 'listConversations', limit: 20 } },
      { label: 'inbox:getMessages', params: { resource: 'inbox', operation: 'getMessages', conversationId: 'conv_1', accountId: '65f000000000000000000002', limit: 20 } },
      { label: 'inbox:sendMessage', params: { resource: 'inbox', operation: 'sendMessage', conversationId: 'conv_1', accountId: '65f000000000000000000002', messageText: 'Hi' } },
      { label: 'inbox:addReaction', params: { resource: 'inbox', operation: 'addReaction', conversationId: 'conv_1', messageId: 'msg_1', accountId: '65f000000000000000000002', emoji: 'thumbsup' } },
      { label: 'inbox:markRead', params: { resource: 'inbox', operation: 'markRead', conversationId: 'conv_1', accountId: '65f000000000000000000002' } },
      { label: 'comment:list (all)', params: { resource: 'comment', operation: 'list', profileId: '65f000000000000000000001', accountId: '65f000000000000000000002', platform: 'instagram', limit: 20 } },
      { label: 'comment:list (post)', params: { resource: 'comment', operation: 'list', postId: 'post_1', accountId: '65f000000000000000000002', limit: 20 } },
      { label: 'comment:reply', params: { resource: 'comment', operation: 'reply', postId: 'post_1', commentId: 'cmt_1', accountId: '65f000000000000000000002', messageText: 'Thanks' } },
      { label: 'comment:hide', params: { resource: 'comment', operation: 'hide', postId: 'post_1', commentId: 'cmt_1', accountId: '65f000000000000000000002' } },
      { label: 'comment:delete', params: { resource: 'comment', operation: 'delete', postId: 'post_1', commentId: 'cmt_1', accountId: '65f000000000000000000002' } },
      { label: 'comment:privateReply', params: { resource: 'comment', operation: 'privateReply', postId: 'post_1', commentId: 'cmt_1', accountId: '65f000000000000000000002', messageText: 'DM' } },
      { label: 'review:list', params: { resource: 'review', operation: 'list', profileId: '65f000000000000000000001', accountId: '65f000000000000000000002', platform: 'googlebusiness', minRating: 4, limit: 10 } },
      { label: 'review:reply', params: { resource: 'review', operation: 'reply', reviewId: 'rev_1', accountId: '65f000000000000000000002', messageText: 'Thank you' } },
      { label: 'media:prepare', params: { resource: 'media', operation: 'prepare', mediaUrl: 'https://cdn.example.com/a.jpg', mediaTarget: 'instagram' } },
      { label: 'media:presign', params: { resource: 'media', operation: 'presign', mediaMime: 'image/jpeg', mediaSizeBytes: 1024 } },
      { label: 'tool:validatePostLength', params: { resource: 'tool', operation: 'validatePostLength', text: 'Hello' } },
      { label: 'tool:validateMedia', params: { resource: 'tool', operation: 'validateMedia', mediaUrl: 'https://cdn.example.com/a.jpg' } },
      { label: 'analytics:getDashboard', params: { resource: 'analytics', operation: 'getDashboard', profileId: '65f000000000000000000001', fromDate: '2026-08-01', toDate: '2026-08-31' } },
      { label: 'analytics:getDailyMetrics', params: { resource: 'analytics', operation: 'getDailyMetrics', profileId: '65f000000000000000000001', fromDate: '2026-08-01', toDate: '2026-08-31' } },
      { label: 'analytics:getBestTime', params: { resource: 'analytics', operation: 'getBestTime', profileId: '65f000000000000000000001' } },
      { label: 'usage:getUsage', params: { resource: 'usage', operation: 'getUsage', usageRange: '30d', usageGranularity: 'day', fromDate: '2026-08-01', toDate: '2026-08-31' } },
      { label: 'usage:listLogs', params: { resource: 'usage', operation: 'listLogs', profileId: '65f000000000000000000001', accountId: '65f000000000000000000002', platform: 'google_business', logStatus: 'failed', logType: 'publishing', limit: 20 } },
      { label: 'event:send', params: { resource: 'event', operation: 'send', profileId: '65f000000000000000000001', eventName: 'Purchase', eventId: 'evt_1', eventValue: 10, currency: 'USD', userEmail: 'a@b.com' } },
      { label: 'event:list', params: { resource: 'event', operation: 'list', profileId: '65f000000000000000000001', limit: 20 } },
      { label: 'webhook:list', params: { resource: 'webhook', operation: 'list', limit: 20, cursor: 'cur_1' } },
      { label: 'webhook:create', params: { resource: 'webhook', operation: 'create', webhookUrl: 'https://hooks.example.com/z', webhookEventsJson: '["post.published"]' } },
      { label: 'webhook:delete', params: { resource: 'webhook', operation: 'delete', webhookId: '65f000000000000000000099' } },
      { label: 'queue:list', params: { resource: 'queue', operation: 'list', profileId: '65f000000000000000000001', limit: 20 } },
      { label: 'queue:create', params: { resource: 'queue', operation: 'create', profileId: '65f000000000000000000001', name: 'Main', slotsJson: '[{"id":"s1","dayOfWeek":1,"time":"09:00"}]', timezone: 'UTC' } },
    ];

    sampleParams.push({
      label: 'custom:request',
      params: { resource: 'custom', operation: 'request', customPath: '/profiles', customMethod: 'POST', customBodyJson: '{"name":"Demo"}' },
    });
    // Compare both node versions with the same clock for conversion timestamps.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    // Every declared resource and operation must have a request comparison.
    const declaredPairs = new Set<string>();
    for (const prop of node.description.properties) {
      if (prop.name !== 'operation') continue;
      const res = (prop.displayOptions?.show?.resource as string[] | undefined)?.[0];
      if (!res) continue;
      for (const opt of prop.options ?? []) {
        if ('value' in opt && typeof opt.value === 'string') {
          declaredPairs.add(`${res}:${opt.value}`);
        }
      }
    }
    const testedPairs = new Set(
      sampleParams.map((s) => `${String(s.params.resource)}:${String(s.params.operation)}`),
    );
    expect([...declaredPairs].sort()).toEqual([...testedPairs].sort());

    const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
    for (const sample of sampleParams) {
      const run = createExecuteMock(sample.params);
      await node.execute.call(run.ctx);
      expect(run.calls.length, sample.label).toBe(1);
      const call = run.calls[0]!;
      const legacy = createExecuteMock(editorParams(node, sample.params, 1));
      await node.execute.call(legacy.ctx);
      const current: IDataObject = { ...sample.params };
      const fields: IDataObject = {};
      const collection = node.description.properties.find((prop) => prop.type === 'collection' &&
        NodeHelpers.displayParameter(current as import('n8n-workflow').INodeParameters,
          prop as N8nProperty, { typeVersion: 2 }, null));
      for (const field of collection?.options ?? []) {
        if (field.name in current) {
          fields[field.name] = current[field.name];
          delete current[field.name];
        }
      }
      if (collection) current.additionalFields = fields;
      if (typeof current.platformsJson === 'string') {
        current.targets = { target: JSON.parse(current.platformsJson) };
        delete current.platformsJson;
      }
      if (typeof current.webhookEventsJson === 'string') {
        current.webhookEvents = JSON.parse(current.webhookEventsJson);
        delete current.webhookEventsJson;
      }
      if (current.customBodyJson) current.bodyMode = 'json';
      const resolved = editorParams(node, current, 2);
      expect(resolved, sample.label).toMatchObject(current);
      const modern = createExecuteMock(resolved, undefined, 2);
      await node.execute.call(modern.ctx);
      expect(modern.calls, sample.label).toEqual(legacy.calls);
      expect(modern.calls, sample.label).toEqual(run.calls);
      const parsed = new URL(call.url);
      expect(allowedMethods.has(call.method), `${sample.label}: invalid HTTP method ${call.method}`).toBe(true);
      expect(parsed.pathname.startsWith('/v1/'), `${sample.label}: expected /v1/ path, got ${parsed.pathname}`).toBe(true);
    }

    // Ensure prev-cycle is not offered in usageRange
    const usageRangeProp = node.description.properties.find((p) => p.name === 'usageRange');
    const usageRangeValues = (usageRangeProp?.options ?? []).map((o) => ('value' in o ? o.value : ''));
    expect(usageRangeValues).not.toContain('prev-cycle');

    // Ensure ZumpoTrigger exposes all expected webhook event options
    const triggerEventsProp = trigger.description.properties.find((p) => p.name === 'events');
    const triggerEventValues = (triggerEventsProp?.options ?? [])
      .filter((opt): opt is { name: string; value: string } => 'value' in opt)
      .map((opt) => String(opt.value));
    expect(triggerEventValues).toEqual([
      'account.connected',
      'account.disconnected',
      'ad.status_changed',
      'comment.received',
      'conversion.received',
      'lead.received',
      'message.received',
      'post.failed',
      'post.published',
      'post.scheduled',
      'review.new',
    ]);
  });

  it('only shows primary inputs, standard controls and collections on v2 forms', () => {
    const node = new Zumpo();
    const trigger = new ZumpoTrigger();
    const actions = node.description.properties.filter((prop) => prop.name === 'operation');
    const cases: Array<[Zumpo | ZumpoTrigger, IDataObject]> = [[trigger, {}]];
    for (const action of actions) {
      const resource = action.displayOptions?.show?.resource?.[0];
      for (const op of action.options ?? []) {
        if ('value' in op) cases.push([node, { resource, operation: op.value }]);
      }
    }
    for (const scheduleMode of ['queue', 'scheduledFor', 'publishNow']) {
      for (const targetFormat of ['accounts', 'json']) {
        cases.push([node, { resource: 'post', operation: 'create', scheduleMode, targetFormat }]);
      }
    }
    cases.push([node, { resource: 'custom', operation: 'request', customMethod: 'POST', bodyMode: 'json' }]);
    for (const [type, values] of cases) {
      const active = editorParams(type, values, 2);
      const names = new Set<string>();
      for (const prop of type.description.properties) {
        if (!NodeHelpers.displayParameter(active as import('n8n-workflow').INodeParameters,
          prop as N8nProperty, { typeVersion: 2 }, null)) continue;
        expect(names.has(prop.name), prop.name).toBe(false);
        names.add(prop.name);
        if (prop.type === 'collection') {
          expect(prop.name).toBe('additionalFields');
          expect(prop.options?.length).toBeGreaterThan(0);
          for (const child of prop.options ?? []) {
            expect('type' in child && child.type !== 'json').toBe(true);
          }
        } else if (!['resource', 'operation', 'limit'].includes(prop.name)) {
          expect(prop.required, prop.name).toBe(true);
        }
      }
    }
  });

  it('keeps draft posts target-free and validates selections before sending a publish request', async () => {
    const node = new Zumpo();
    const base = { resource: 'post', operation: 'create', content: 'Demo' };
    const draft = createExecuteMock(editorParams(node, { ...base, targets: { target: [{}] } }, 2), undefined, 2);
    await node.execute.call(draft.ctx);
    expect(draft.calls[0]?.body).toEqual({ content: 'Demo', isDraft: true, platforms: [] });
    for (const target of [[], [{ platform: 'instagram' }], [{ accountId: 'account' }]]) {
      const invalid = createExecuteMock({ ...base, scheduleMode: 'publishNow', targets: { target } }, undefined, 2);
      await expect(node.execute.call(invalid.ctx)).rejects.toBeInstanceOf(NodeOperationError);
      expect(invalid.calls).toHaveLength(0);
    }
    const targets = [{ platform: 'instagram', accountId: 'account', customContent: 'Custom' }];
    const advanced = createExecuteMock(editorParams(node, {
      ...base, scheduleMode: 'scheduledFor', scheduledFor: '2031-03-01T12:00:00Z',
      targetFormat: 'json', platformsJson: JSON.stringify(targets),
    }, 2), undefined, 2);
    await node.execute.call(advanced.ctx);
    expect(advanced.calls[0]?.body).toMatchObject({ scheduledFor: '2031-03-01T12:00:00Z', platforms: targets });
  });

  it('uses nested filters per item and ignores stale optional IDs on write operations', async () => {
    const node = new Zumpo();
    const run = createExecuteMock({ resource: 'review', operation: 'list' }, undefined, 2);
    const read = run.ctx.getNodeParameter;
    run.ctx.getInputData = () => [{ json: {} }, { json: {} }];
    run.ctx.getNodeParameter = (name, i, fallback) => name === 'additionalFields'
      ? { profileId: 'p' + i, minRating: i + 1, cursor: 'c' + i } : read(name, i, fallback);
    await node.execute.call(run.ctx);
    expect(run.calls.map((request) => request.qs)).toEqual([
      { profileId: 'p0', minRating: 1, cursor: 'c0' },
      { profileId: 'p1', minRating: 2, cursor: 'c1' },
    ]);
    const write = createExecuteMock({
      resource: 'comment', operation: 'reply', postId: 'post', accountId: 'selected', messageText: 'Reply',
      additionalFields: { accountId: 'stale', commentId: 'comment' },
    }, undefined, 2);
    await node.execute.call(write.ctx);
    expect(write.calls[0]?.body).toMatchObject({ accountId: 'selected', commentId: 'comment' });
    const lookup = createLoadOptionsMock({ additionalFields: { profileId: 'nested' } }, { accounts: [] });
    await node.methods.loadOptions.getAccounts.call(lookup.ctx);
    expect(lookup.calls[0]?.qs?.profileId).toBe('nested');
  });

  it('guards custom bodies and typed webhook subscriptions before the HTTP call', async () => {
    const node = new Zumpo();
    const params = { resource: 'custom', operation: 'request', customPath: '/profiles', customBodyJson: 'stale' };
    for (const customMethod of ['POST', 'GET']) {
      const run = createExecuteMock({ ...params, customMethod, bodyMode: customMethod === 'GET' ? 'json' : 'none' }, undefined, 2);
      await node.execute.call(run.ctx);
      expect(run.calls[0]).not.toHaveProperty('body');
    }
    for (const invalid of [
      { ...params, customMethod: 'POST', bodyMode: 'json' },
      { ...params, customMethod: 'POST', bodyMode: 'json', customBodyJson: '' },
      { resource: 'webhook', operation: 'create', webhookEvents: [] },
      { resource: 'webhook', operation: 'create', webhookEvents: ['invalid'] },
    ]) {
      const run = createExecuteMock(invalid, undefined, 2);
      await expect(node.execute.call(run.ctx)).rejects.toBeInstanceOf(NodeOperationError);
      expect(run.calls).toHaveLength(0);
    }
    const trigger = new ZumpoTrigger();
    expect(editorParams(trigger, {}, 1)).toHaveProperty('webhookSecret');
    expect(editorParams(trigger, {}, 2)).toEqual({ events: ['post.published'], additionalFields: {} });
  });

  it('shows the right identity selectors in the n8n editor', () => {
    const props = new Zumpo().description.properties;
    const count = (resource: string, operation: string, name: string) =>
      props.filter((prop) => prop.name === name && NodeHelpers.displayParameter(
        { resource, operation }, prop as N8nProperty, { typeVersion: 1 }, null,
      )).length;
    for (const op of ['get', 'delete']) expect(count('profile', op, 'profileId')).toBe(1);
    for (const op of ['list', 'create']) expect(count('profile', op, 'profileId')).toBe(0);
    expect(count('queue', 'create', 'profileId')).toBe(1);
    expect(count('event', 'send', 'profileId')).toBe(1);
    for (const op of ['get', 'getHealth', 'disconnect']) expect(count('account', op, 'accountId')).toBe(1);
    expect(count('account', 'list', 'accountId')).toBe(0);
    for (const resource of ['comment', 'review']) expect(count(resource, 'list', 'accountId')).toBe(1);
  });

  it('classifies parameter and request errors and continues only when requested', async () => {
    const node = new Zumpo();
    const invalid = createExecuteMock({ resource: 'post', operation: 'create', platformsJson: '{' });
    await expect(node.execute.call(invalid.ctx)).rejects.toBeInstanceOf(NodeOperationError);
    expect(invalid.calls).toHaveLength(0);

    const run = createExecuteMock({ resource: 'profile', operation: 'list' });
    run.ctx.helpers.httpRequestWithAuthentication = async () => { throw new Error('Request failed'); };
    await expect(node.execute.call(run.ctx)).rejects.toBeInstanceOf(NodeApiError);
    run.ctx.continueOnFail = () => true;
    expect(await node.execute.call(run.ctx)).toEqual([
      [{ json: { error: 'Request failed' }, pairedItem: { item: 0 } }],
    ]);
  });

  it('maps the published node and credential paths to repository sources for n8n review', () => {
    const root = resolve(__dirname, '..');
    const { n8n } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const path of [...n8n.credentials, ...n8n.nodes]) {
      expect(path).toMatch(/^dist\/(credentials|nodes)\/.+\.js$/);
      const source = path.slice('dist/'.length, -3) + '.ts';
      expect(existsSync(join(root, source)), `missing source ${source}`).toBe(true);
    }
  });

  it('packs valid CommonJS n8n community node tarball via pnpm pack', () => {
    const pkgRoot = resolve(__dirname, '..');
    const packDir = mkdtempSync(join(tmpdir(), 'zumpo-n8n-pack-'));
    tempDirs.push(packDir);
    execFileSync('pnpm', ['pack', '--pack-destination', packDir], { cwd: pkgRoot, stdio: 'pipe' });
    const tgz = readdirSync(packDir).find((f) => f.endsWith('.tgz'));
    expect(tgz).toBeDefined();
    execFileSync('tar', ['-xzf', join(packDir, tgz!), '-C', packDir]);
    const pkgDir = join(packDir, 'package');
    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
      type?: string;
      engines?: Record<string, string>;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      publishConfig?: { access?: string; provenance?: boolean };
      n8n: { n8nNodesApiVersion: number; strict: boolean; credentials: string[]; nodes: string[] };
    };
    expect(manifest.name).toBe('n8n-nodes-zumpo');
    const source = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(manifest.version).toBe(source.version);
    expect(manifest).toMatchObject({ author: source.author });
    expect(source.author.name).toBeTruthy();
    expect(source.author.email).toMatch(/^[^@]+@[^@]+$/);
    expect(manifest.type).toBeUndefined();
    expect(manifest.engines).toEqual({ node: '>=22' });
    expect(manifest.dependencies).toBeUndefined();
    expect(manifest.peerDependencies).toEqual({ 'n8n-workflow': '*' });
    expect(manifest.publishConfig).toEqual({ access: 'public', provenance: true });
    expect(manifest.n8n.n8nNodesApiVersion).toBe(1);
    expect(manifest.n8n.strict).toBe(true);

    // Every declared credential/node file + SVG icon must exist and load via CJS require().
    // n8n provides its peer to installed nodes. Recreate that host in the isolated tarball directory.
    mkdirSync(join(packDir, 'node_modules'));
    symlinkSync(join(pkgRoot, 'node_modules', 'n8n-workflow'), join(packDir, 'node_modules', 'n8n-workflow'), 'dir');
    const cjsRequire = createRequire(join(pkgDir, 'package.json'));
    for (const rel of [...manifest.n8n.credentials, ...manifest.n8n.nodes]) {
      const abs = join(pkgDir, rel);
      expect(existsSync(abs), `missing ${rel}`).toBe(true);
      const loaded = cjsRequire(abs) as Record<string, unknown>;
      expect(Object.keys(loaded).length).toBeGreaterThan(0);
    }
    const credentialModule = cjsRequire(join(pkgDir, manifest.n8n.credentials[0])) as { ZumpoApi: typeof ZumpoApi };
    const packaged = new credentialModule.ZumpoApi();
    expect(packaged.test).toEqual(new ZumpoApi().test);
    expect(packaged.authenticate).toEqual(new ZumpoApi().authenticate);
    const zumpoMod = cjsRequire(join(pkgDir, 'dist/nodes/Zumpo/Zumpo.node.js')) as {
      Zumpo: new () => { methods: { loadOptions: Record<string, unknown> } };
    };
    const zumpoInstance = new zumpoMod.Zumpo();
    expect(typeof zumpoInstance.methods.loadOptions.getProfiles).toBe('function');
    expect(typeof zumpoInstance.methods.loadOptions.getAccounts).toBe('function');
    expect(typeof zumpoInstance.methods.loadOptions.getQueues).toBe('function');
    expect(existsSync(join(pkgDir, 'dist/nodes/Zumpo/zumpo.svg'))).toBe(true);
  }, 120_000);
});

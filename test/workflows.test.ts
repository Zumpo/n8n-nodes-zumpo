import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { IExecuteFunctions, IHttpRequestOptions, INodeProperties, INodePropertyOptions } from '../n8n-types';
import { Zumpo } from '../nodes/Zumpo/Zumpo.node';
import { ZumpoTrigger } from '../nodes/Zumpo/ZumpoTrigger.node';

interface WorkflowNode {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  credentials?: Record<string, { id: string; name: string }>;
  webhookId?: string;
}

interface ConnectionTarget {
  node: string;
  type: string;
  index: number;
}

interface WorkflowDefinition {
  name: string;
  nodes: WorkflowNode[];
  connections: Record<string, Record<string, ConnectionTarget[][]>>;
  settings: Record<string, unknown>;
  active?: boolean;
  pinData?: Record<string, unknown>;
}

const WORKFLOWS_DIR = resolve(__dirname, '..', 'workflows');

const EXPECTED_WORKFLOW_FILES = [
  '01-rss-blog-to-multi-platform-social.json',
  '02-schedule-short-video-tiktok-reels-shorts.json',
  '03-unified-inbox-webhook-auto-triage.json',
  '04-server-side-capi-conversion-relay.json',
  '05-social-lead-capture-to-crm-and-slack.json',
] as const;

const SECRET_TOKEN_RE = /sk_(?:live|test)_/i;
const NON_ASCII_RE = /[^\x09\x0A\x0D\x20-\x7E]/;

function isPropertyOption(entry: INodePropertyOptions | INodeProperties): entry is INodePropertyOptions {
  return 'value' in entry;
}

function isPropertyVisible(prop: INodeProperties, params: Record<string, unknown>): boolean {
  const show = prop.displayOptions?.show;
  if (show) {
    for (const [depName, allowed] of Object.entries(show)) {
      if (!allowed.includes(params[depName])) return false;
    }
  }
  const hide = prop.displayOptions?.hide;
  if (hide) {
    let allHiddenMatch = true;
    for (const [depName, disallowed] of Object.entries(hide)) {
      if (!disallowed.includes(params[depName])) {
        allHiddenMatch = false;
        break;
      }
    }
    if (allHiddenMatch && Object.keys(hide).length > 0) return false;
  }
  return true;
}

function resolveSampleParamValue(paramName: string, raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw.startsWith('=')) return raw;
  if (paramName === 'fromDate') return '2026-12-01';
  if (paramName === 'toDate') return '2026-12-08';
  if (paramName === 'scheduledFor') return '2026-12-20T15:00:00Z';
  if (paramName === 'mediaUrl') return 'https://cdn.example.com/clip.mp4';
  if (paramName === 'eventValue') return 49.99;
  if (paramName === 'currency') return 'USD';
  if (paramName === 'userEmail') return 'buyer@example.com';
  return `sample_${paramName}`;
}

function createRuntimeMock(params: Record<string, unknown>): {
  ctx: IExecuteFunctions;
  calls: IHttpRequestOptions[];
} {
  const resolved: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    resolved[key] = resolveSampleParamValue(key, value);
  }
  const calls: IHttpRequestOptions[] = [];
  const ctx: IExecuteFunctions = {
    getNode: () => ({
      id: 'zumpo', name: 'Zumpo', type: 'n8n-nodes-zumpo.zumpo',
      typeVersion: 1, parameters: {}, position: [0, 0],
    }),
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name: string, _idx: number, fallback?: unknown) =>
      name in resolved ? resolved[name] : fallback,
    getCredentials: async () => ({
      apiKey: 'placeholder-test-credential',
      baseUrl: 'https://api.example.test/v1',
    }),
    continueOnFail: () => false,
    helpers: {
      async httpRequestWithAuthentication(_cred, options) {
        calls.push(options);
        return { ok: true };
      },
      returnJsonArray: (items) => (Array.isArray(items) ? items : [items]).map((json) => ({ json })),
    },
  };
  return { ctx, calls };
}

function loadWorkflows(): Array<{ file: string; raw: string; workflow: WorkflowDefinition }> {
  const files = readdirSync(WORKFLOWS_DIR)
    .filter((entry) => entry.endsWith('.json'))
    .sort();
  return files.map((file) => {
    const raw = readFileSync(join(WORKFLOWS_DIR, file), 'utf8');
    const workflow = JSON.parse(raw) as WorkflowDefinition;
    return { file, raw, workflow };
  });
}

describe('n8n-nodes-zumpo workflow templates', () => {
  const zumpoNode = new Zumpo();
  const zumpoTriggerNode = new ZumpoTrigger();
  const loaded = loadWorkflows();

  const zumpoProps = zumpoNode.description.properties;
  const triggerProps = zumpoTriggerNode.description.properties;

  const resourceProp = zumpoProps.find((p) => p.name === 'resource');
  const validResources = new Set(
    (resourceProp?.options ?? [])
      .filter(isPropertyOption)
      .map((opt) => String(opt.value)),
  );

  const validOperationsByResource = new Map<string, Set<string>>();
  for (const prop of zumpoProps) {
    if (prop.name !== 'operation') continue;
    const resources = prop.displayOptions?.show?.resource ?? [];
    const values = (prop.options ?? []).filter(isPropertyOption).map((opt) => String(opt.value));
    for (const res of resources) {
      const key = String(res);
      const bucket = validOperationsByResource.get(key) ?? new Set<string>();
      for (const value of values) bucket.add(value);
      validOperationsByResource.set(key, bucket);
    }
  }

  const allZumpoParamNames = new Set(zumpoProps.map((p) => p.name));
  const allTriggerParamNames = new Set(triggerProps.map((p) => p.name));

  const triggerEventsProp = triggerProps.find((p) => p.name === 'events');
  const validTriggerEvents = new Set(
    (triggerEventsProp?.options ?? [])
      .filter(isPropertyOption)
      .map((opt) => String(opt.value)),
  );

  it('ships all 5 expected workflow JSON template files', () => {
    expect(loaded.map((item) => item.file)).toEqual([...EXPECTED_WORKFLOW_FILES]);
  });

  it('contains zero hardcoded API key tokens and strictly ASCII text across all templates', () => {
    for (const { file, raw } of loaded) {
      expect(SECRET_TOKEN_RE.test(raw), `${file} must not contain sk_live_ or sk_test_ tokens`).toBe(false);
      expect(NON_ASCII_RE.test(raw), `${file} must contain only printable ASCII characters`).toBe(false);
    }
  });

  for (const { file, workflow } of loaded) {
    describe(file, () => {
      it('conforms to valid n8n workflow schema with documentation Sticky Note and valid connections', () => {
        expect(typeof workflow.name).toBe('string');
        expect(workflow.name.trim().length).toBeGreaterThan(0);
        expect(Array.isArray(workflow.nodes)).toBe(true);
        expect(workflow.nodes.length).toBeGreaterThanOrEqual(3);
        expect(typeof workflow.connections).toBe('object');
        expect(workflow.connections).not.toBeNull();
        expect(typeof workflow.settings).toBe('object');
        expect(workflow.settings).not.toBeNull();

        const nodeNames = new Set<string>();
        const nodeIds = new Set<string>();
        let stickyCount = 0;
        let zumpoRelatedCount = 0;

        for (const node of workflow.nodes) {
          expect(typeof node.id).toBe('string');
          expect(node.id.length).toBeGreaterThan(0);
          expect(nodeIds.has(node.id), `duplicate node id ${node.id}`).toBe(false);
          nodeIds.add(node.id);

          expect(typeof node.name).toBe('string');
          expect(node.name.length).toBeGreaterThan(0);
          expect(nodeNames.has(node.name), `duplicate node name ${node.name}`).toBe(false);
          nodeNames.add(node.name);

          expect(typeof node.type).toBe('string');
          expect(typeof node.typeVersion).toBe('number');
          expect(Array.isArray(node.position)).toBe(true);
          expect(node.position).toHaveLength(2);
          expect(typeof node.position[0]).toBe('number');
          expect(typeof node.position[1]).toBe('number');
          expect(typeof node.parameters).toBe('object');
          expect(node.parameters).not.toBeNull();

          if (node.type === 'n8n-nodes-base.stickyNote') {
            stickyCount += 1;
            expect(String(node.parameters.content ?? '').trim().length).toBeGreaterThan(40);
          }
          if (node.type === 'n8n-nodes-zumpo.zumpo' || node.type === 'n8n-nodes-zumpo.zumpoTrigger') {
            zumpoRelatedCount += 1;
          }
        }

        expect(stickyCount, `${file} must include a Sticky Note setup guide`).toBeGreaterThanOrEqual(1);
        expect(zumpoRelatedCount, `${file} must include at least one Zumpo node`).toBeGreaterThanOrEqual(1);

        const connectedNodes = new Set<string>();
        for (const [sourceName, outputMap] of Object.entries(workflow.connections)) {
          expect(nodeNames.has(sourceName), `connection source "${sourceName}" missing from nodes`).toBe(true);
          connectedNodes.add(sourceName);
          for (const outputGroups of Object.values(outputMap)) {
            expect(Array.isArray(outputGroups)).toBe(true);
            for (const targets of outputGroups) {
              expect(Array.isArray(targets)).toBe(true);
              for (const target of targets) {
                expect(
                  nodeNames.has(target.node),
                  `connection target "${target.node}" from "${sourceName}" missing from nodes`,
                ).toBe(true);
                expect(typeof target.type).toBe('string');
                expect(typeof target.index).toBe('number');
                connectedNodes.add(target.node);
              }
            }
          }
        }

        for (const node of workflow.nodes) {
          if (node.type === 'n8n-nodes-base.stickyNote') continue;
          expect(connectedNodes.has(node.name), `non-sticky node "${node.name}" is disconnected`).toBe(true);
        }
      });

      it('uses only real Zumpo resources, operations, parameters, and trigger events', async () => {
        for (const node of workflow.nodes) {
          if (node.type === 'n8n-nodes-zumpo.zumpo') {
            expect(node.typeVersion).toBe(zumpoNode.description.version);
            expect(node.credentials?.zumpoApi?.id).toBe('YOUR_ZUMPO_API_CREDENTIAL_ID');

            const resource = String(node.parameters.resource ?? '');
            const operation = String(node.parameters.operation ?? '');
            expect(validResources.has(resource), `invalid resource "${resource}" on node "${node.name}"`).toBe(true);

            const validOps = validOperationsByResource.get(resource);
            expect(
              validOps?.has(operation),
              `invalid operation "${operation}" for resource "${resource}" on node "${node.name}"`,
            ).toBe(true);

            const visibleProps = zumpoProps.filter((prop) => isPropertyVisible(prop, node.parameters));
            const visibleByName = new Map<string, INodeProperties[]>();
            for (const prop of visibleProps) {
              const list = visibleByName.get(prop.name) ?? [];
              list.push(prop);
              visibleByName.set(prop.name, list);
            }

            for (const [paramName, paramValue] of Object.entries(node.parameters)) {
              expect(
                allZumpoParamNames.has(paramName),
                `unknown parameter "${paramName}" on Zumpo node "${node.name}"`,
              ).toBe(true);
              const matchingVisible = visibleByName.get(paramName);
              expect(
                matchingVisible && matchingVisible.length > 0,
                `parameter "${paramName}" is not valid for ${resource}:${operation} on node "${node.name}"`,
              ).toBe(true);

              const propDef = matchingVisible![0]!;
              if (
                propDef.type === 'options' &&
                propDef.options &&
                !(typeof paramValue === 'string' && paramValue.startsWith('='))
              ) {
                const allowedOptions = new Set(
                  propDef.options.filter(isPropertyOption).map((opt) => opt.value),
                );
                expect(
                  allowedOptions.has(paramValue as string | number | boolean),
                  `invalid option "${String(paramValue)}" for parameter "${paramName}" on node "${node.name}"`,
                ).toBe(true);
              }

              if (
                propDef.type === 'json' &&
                typeof paramValue === 'string' &&
                !paramValue.startsWith('=') &&
                paramValue.trim() !== ''
              ) {
                expect(
                  () => JSON.parse(paramValue),
                  `invalid JSON in parameter "${paramName}" on node "${node.name}"`,
                ).not.toThrow();
              }
            }

            for (const prop of visibleProps) {
              if (!prop.required) continue;
              const supplied = node.parameters[prop.name];
              expect(
                supplied !== undefined && String(supplied).trim().length > 0,
                `missing required parameter "${prop.name}" for ${resource}:${operation} on node "${node.name}"`,
              ).toBe(true);
            }

            const runtimeMock = createRuntimeMock(node.parameters);
            const result = await zumpoNode.execute.call(runtimeMock.ctx);
            expect(result).toHaveLength(1);
            expect(runtimeMock.calls).toHaveLength(1);
          }

          if (node.type === 'n8n-nodes-zumpo.zumpoTrigger') {
            expect(node.typeVersion).toBe(zumpoTriggerNode.description.version);
            expect(node.credentials?.zumpoApi?.id).toBe('YOUR_ZUMPO_API_CREDENTIAL_ID');

            for (const paramName of Object.keys(node.parameters)) {
              expect(
                allTriggerParamNames.has(paramName),
                `unknown parameter "${paramName}" on ZumpoTrigger node "${node.name}"`,
              ).toBe(true);
            }

            const events = node.parameters.events;
            expect(Array.isArray(events), `events must be an array on node "${node.name}"`).toBe(true);
            expect((events as unknown[]).length, `events must be non-empty on node "${node.name}"`).toBeGreaterThan(0);

            for (const evt of events as unknown[]) {
              expect(typeof evt).toBe('string');
              expect(
                validTriggerEvents.has(String(evt)),
                `invalid trigger event "${String(evt)}" on node "${node.name}"`,
              ).toBe(true);
            }
          }
        }
      });
    });
  }
});

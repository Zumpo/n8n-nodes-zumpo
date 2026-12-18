export type IDataObject = Record<string, unknown>;

export interface INodePropertyOptions {
  name: string;
  value: string | number | boolean;
  description?: string;
  action?: string;
}

export interface INodeProperties {
  displayName: string;
  name: string;
  type:
    | 'string'
    | 'number'
    | 'boolean'
    | 'options'
    | 'multiOptions'
    | 'json'
    | 'dateTime'
    | 'collection';
  default: unknown;
  required?: boolean;
  noDataExpression?: boolean;
  description?: string;
  placeholder?: string;
  typeOptions?: Record<string, unknown>;
  displayOptions?: {
    show?: Record<string, unknown[]>;
    hide?: Record<string, unknown[]>;
  };
  options?: Array<INodePropertyOptions | INodeProperties>;
}

export interface ICredentialType {
  name: string;
  displayName: string;
  documentationUrl?: string;
  properties: INodeProperties[];
  authenticate?: {
    type: 'generic';
    properties: {
      headers?: Record<string, string>;
    };
  };
  test?: {
    request: {
      baseURL: string;
      url: string;
      method?: string;
    };
  };
}

export interface INodeExecutionData {
  json: IDataObject;
  pairedItem?: { item: number };
}

export interface IHttpRequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  qs?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  json?: boolean;
}

export interface IExecuteFunctions {
  getNode(): import('n8n-workflow').INode;
  getInputData(): INodeExecutionData[];
  getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown;
  getCredentials(name: string): Promise<IDataObject>;
  continueOnFail(): boolean;
  helpers: {
    httpRequestWithAuthentication(
      credentialType: string,
      options: IHttpRequestOptions,
    ): Promise<unknown>;
    returnJsonArray(items: IDataObject | IDataObject[]): INodeExecutionData[];
  };
}

export interface ILoadOptionsFunctions {
  getCurrentNodeParameter(name: string): unknown;
  getNodeParameter?(name: string, fallback?: unknown): unknown;
  getCredentials(name: string): Promise<IDataObject>;
  helpers: {
    httpRequestWithAuthentication(
      credentialType: string,
      options: IHttpRequestOptions,
    ): Promise<unknown>;
  };
}

export interface IHookFunctions {
  getNodeWebhookUrl(name: string): string | undefined;
  getNodeParameter(name: string, fallback?: unknown): unknown;
  getWorkflowStaticData(type: 'node' | 'global'): IDataObject;
  getCredentials(name: string): Promise<IDataObject>;
  helpers: {
    httpRequestWithAuthentication(
      credentialType: string,
      options: IHttpRequestOptions,
    ): Promise<unknown>;
  };
}

export interface IWebhookResponse {
  status?(code: number): {
    json?(body: unknown): unknown;
    send?(body: unknown): unknown;
    end?(body?: string): unknown;
  };
  writeHead?(statusCode: number, headers?: Record<string, string>): unknown;
  end?(body?: string): unknown;
}

export interface IWebhookFunctions {
  getRequestObject(): {
    rawBody?: Buffer | string;
    body?: unknown;
    headers: Record<string, string | string[] | undefined>;
  };
  getResponseObject(): IWebhookResponse;
  getBodyData(): IDataObject;
  getHeaderData(): Record<string, string | string[] | undefined>;
  getNodeParameter(name: string, fallback?: unknown): unknown;
  getWorkflowStaticData(type: 'node' | 'global'): IDataObject;
  helpers: {
    returnJsonArray(items: IDataObject | IDataObject[]): INodeExecutionData[];
  };
}

export interface IWebhookResponseData {
  workflowData?: INodeExecutionData[][];
  webhookResponse?: unknown;
  noWebhookResponse?: boolean;
}

export interface INodeTypeDescription {
  displayName: string;
  name: string;
  icon: string | { light: string; dark: string };
  group: string[];
  version: number;
  subtitle?: string;
  description: string;
  defaults: { name: string };
  inputs: string[];
  outputs: string[];
  usableAsTool?: boolean;
  credentials: Array<{ name: string; required: boolean }>;
  webhooks?: Array<{
    name: string;
    httpMethod: string;
    responseMode: string;
    path: string;
  }>;
  properties: INodeProperties[];
}

export interface INodeType {
  description: INodeTypeDescription;
  methods?: {
    loadOptions?: Record<
      string,
      (this: ILoadOptionsFunctions) => Promise<INodePropertyOptions[]>
    >;
  };
  execute?(this: IExecuteFunctions): Promise<INodeExecutionData[][]>;
  webhookMethods?: {
    default: {
      checkExists(this: IHookFunctions): Promise<boolean>;
      create(this: IHookFunctions): Promise<boolean>;
      delete(this: IHookFunctions): Promise<boolean>;
    };
  };
  webhook?(this: IWebhookFunctions): Promise<IWebhookResponseData>;
}

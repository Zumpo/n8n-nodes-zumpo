import type {
  IAuthenticateGeneric,
  Icon,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';

export class ZumpoApi implements ICredentialType {
  name = 'zumpoApi';
  icon: Icon = {
    light: 'file:../nodes/Zumpo/zumpo.svg',
    dark: 'file:../nodes/Zumpo/zumpo.svg',
  };
  displayName = 'Zumpo API';
  documentationUrl = 'https://docs.zumpo.io/authentication';

  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
      placeholder: 'sk_...',
      description: 'Zumpo API key (sk_...) from your dashboard.',
    },
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://api.zumpo.io/v1',
      required: true,
      description: 'Base URL of the Zumpo API.',
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials.apiKey}}',
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials.baseUrl}}',
      url: '/auth/verify',
      method: 'GET',
    },
  };
}

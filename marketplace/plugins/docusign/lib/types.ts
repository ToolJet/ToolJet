export type Environment = 'demo' | 'production';

export type SourceOptions = Record<string, unknown>;

export type TokenData = { user_id?: string; access_token?: string; refresh_token?: string };

export type RequestBody = Record<string, unknown>;

export type OperationSpec = {
  requestBody?: { content?: Record<string, { schema?: { properties?: Record<string, { type?: string }> } }> };
  responses?: Record<string, { content?: Record<string, unknown> }>;
};

export type QueryOptions = {
  operation?: string; // HTTP method, lowercase
  path?: string; // e.g. "/v2.1/accounts/{accountId}/envelopes"
  params?: {
    path?: Record<string, unknown>;
    query?: Record<string, unknown>;
    request?: RequestBody;
  };
  selectedOperation?: OperationSpec;
};

export type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number };

export type Account = { account_id: string; account_name?: string; is_default?: boolean; base_uri: string };

// Shape a File Picker file resolves to; file downloads are returned the same way.
export type FileObject = { name?: string; type?: string; base64Data: string };

export type HttpError = Error & {
  code?: string;
  response?: { statusCode?: number; body?: unknown; headers?: Record<string, string | string[] | undefined> };
};

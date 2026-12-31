export type SourceOptions = Record<string, unknown>;

export type TokenData = { user_id?: string; access_token?: string; refresh_token?: string };

export type FieldTypes = Record<string, { type?: string }>;

export type OperationSpec = {
  requestBody?: { content?: Record<string, { schema?: { properties?: FieldTypes } }> };
};

export type QueryOptions = {
  operation?: string; // HTTP method, lowercase
  path?: string; // e.g. "/v1/requests/{request_id}"
  params?: {
    path?: Record<string, unknown>;
    query?: Record<string, unknown>;
    request?: Record<string, unknown>;
  };
  selectedOperation?: OperationSpec;
};

export type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  error?: string;
  error_description?: string;
};

export type ZohoBody = { code?: number | string; message?: string; status?: string; error_param?: string };

// Shape a File Picker file resolves to; PDF downloads are returned the same way.
export type FileObject = { name?: string; type?: string; base64Data: string };

export type HttpError = Error & { code?: string; response?: { statusCode?: number; body?: unknown } };

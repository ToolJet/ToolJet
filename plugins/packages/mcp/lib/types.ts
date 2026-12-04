export type JsonSchema = Record<string, unknown>;
export type AuthType = 'none' | 'bearer' | 'headers';
export type SourceOptions = {
  url: string;
  auth_type?: AuthType;
  bearer_token?: string;
  headers?: Array<[string, string]>;
};
export type SavedTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema: JsonSchema;
  savedAt: string;
};
export type QueryOptions = { savedTool?: string; arguments?: Record<string, unknown>; modelArguments?: string };
export type ListedTool = { name: string; title?: string; description: string; inputSchema: JsonSchema };

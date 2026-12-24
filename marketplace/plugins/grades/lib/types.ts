export type SourceOptions = {
  api_key: string;
};

export type QueryOptions = {
  operation: string;
  company?: string;
  query?: string;
  needs_reply?: string;
  min_rating?: string | number;
  max_rating?: string | number;
  published_from?: string;
  published_to?: string;
  limit?: string | number;
  cursor?: string;
  from?: string;
  to?: string;
  review?: string;
  instructions?: string;
  email?: string;
  name?: string;
  external_ref?: string;
  delay_minutes?: string | number;
};

export type GradesResponse = {
  data?: unknown;
  meta?: Record<string, unknown>;
  detail?: string;
  title?: string;
};

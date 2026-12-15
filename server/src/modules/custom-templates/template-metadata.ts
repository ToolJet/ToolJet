// Pure helpers that turn an export bundle into gallery metadata and secret warnings. No I/O.

interface BundleApp {
  dataSources?: { id: string; kind: string }[];
  dataQueries?: { name?: string; dataSourceId?: string; options?: unknown }[];
  pages?: { id?: string; name?: string }[];
  components?: { type?: string; name?: string; pageId?: string }[];
}

export interface CustomTemplateBundle {
  tooljet_version?: string;
  tooljet_database?: { table_name?: string }[];
  app?: { definition?: { appV2?: BundleApp } }[];
}

export interface CustomTemplateMetadata {
  dataSources: string[];
  widgets: string[];
  pages: string[];
  tables: string[];
}

const unique = (values: (string | undefined)[]): string[] => [...new Set(values.filter(Boolean) as string[])].sort();

export function buildMetadata(bundle: CustomTemplateBundle): CustomTemplateMetadata {
  const apps = (bundle.app ?? []).map((entry) => entry.definition?.appV2 ?? {});
  const kindById = new Map(apps.flatMap((app) => app.dataSources ?? []).map((source) => [source.id, source.kind]));
  const queries = apps.flatMap((app) => app.dataQueries ?? []);

  return {
    dataSources: unique(queries.map((query) => kindById.get(query.dataSourceId))),
    widgets: unique(apps.flatMap((app) => app.components ?? []).map((component) => component.type)),
    pages: unique(apps.flatMap((app) => app.pages ?? []).map((page) => page.name)),
    tables: unique((bundle.tooljet_database ?? []).map((table) => table.table_name)),
  };
}

const SECRET_KEY = /(api[_-]?key|secret|token|password|authorization|bearer)/i;
const SECRET_LITERAL = /(Bearer\s+[A-Za-z0-9._-]{20,}|AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9]{10,})/;
const isDynamic = (value: string) => value.includes('{{') || value.includes('%%');

function scanValue(value: unknown, key: string, queryName: string, warnings: Set<string>): void {
  if (typeof value === 'string') {
    if (!value.trim() || isDynamic(value)) return;
    if (SECRET_KEY.test(key) || SECRET_LITERAL.test(value)) {
      warnings.add(`Query "${queryName}": "${key}" looks like a hard-coded secret`);
    }
  } else if (Array.isArray(value)) {
    value.forEach((item) => scanValue(item, key, queryName, warnings));
  } else if (value && typeof value === 'object') {
    for (const [childKey, child] of Object.entries(value)) scanValue(child, childKey, queryName, warnings);
  }
}

/** Heuristic only: it warns, it never blocks the save, and it can miss things. */
export function findSecretWarnings(bundle: CustomTemplateBundle): string[] {
  const warnings = new Set<string>();
  for (const { definition } of bundle.app ?? []) {
    for (const query of definition?.appV2?.dataQueries ?? []) {
      scanValue(query.options, 'options', query.name ?? 'Unnamed query', warnings);
    }
  }
  return [...warnings];
}

export const toHandle = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'template';

export interface TemplateOutline {
  pages: { name: string; components: { name: string; type: string }[] }[];
  queries: { name: string; dataSourceKind: string | null }[];
  tables: string[];
}

const OUTLINE_COMPONENTS_PER_PAGE = 40;

/**
 * Compact summary of a bundle for the AI: names and types only. Query options, component properties and table rows
 * are left out, so no hard-coded secret and no large payload ever reaches the model.
 */
export function buildOutline(bundle: CustomTemplateBundle): TemplateOutline {
  const apps = (bundle.app ?? []).map((entry) => entry.definition?.appV2 ?? {});
  const kindById = new Map(apps.flatMap((app) => app.dataSources ?? []).map((source) => [source.id, source.kind]));
  const components = apps.flatMap((app) => app.components ?? []);

  return {
    pages: apps
      .flatMap((app) => app.pages ?? [])
      .map((page) => ({
        name: page.name ?? 'Unnamed page',
        components: components
          .filter((component) => component.pageId === page.id)
          .slice(0, OUTLINE_COMPONENTS_PER_PAGE)
          .map((component) => ({ name: component.name ?? '', type: component.type ?? '' })),
      })),
    queries: apps
      .flatMap((app) => app.dataQueries ?? [])
      .map((query) => ({
        name: query.name ?? 'Unnamed query',
        dataSourceKind: (query.dataSourceId && kindById.get(query.dataSourceId)) || null,
      })),
    tables: unique((bundle.tooljet_database ?? []).map((table) => table.table_name)),
  };
}

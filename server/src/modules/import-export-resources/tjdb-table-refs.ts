import { ImportAppDto } from '@dto/import-resources.dto';
import { addTablesInJoinOperation } from '@modules/tooljet-db/repository';

interface ExportedJoinTable {
  from?: { name?: string };
  joins?: unknown;
  fields?: unknown;
  order_by?: unknown;
  aggregates?: unknown;
  group_by?: unknown;
}

interface ExportedQuery {
  kind?: string;
  dataSourceId?: string;
  options?: { table_id?: string; tableId?: string; join_table?: ExportedJoinTable };
}

interface ExportedAppDefinition {
  dataSources?: { id?: string; kind?: string }[];
  dataQueries?: ExportedQuery[];
}

export const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? value : []);
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

// Every table id a ToolJet DB query of the imported apps names, in the places
// AppImportExportService.replaceTooljetDbTableIds rewrites. A module's queries are left out: an export
// lists only the tables the app's own queries name, so a module's tables are never in the file.
// Reads whatever shape the file has - it runs on every import that carries tables, so it must not throw.
export function collectTjdbTableRefs(apps: ImportAppDto[]): Set<string> {
  const refs = new Set<string>();

  for (const app of apps) {
    const definition: ExportedAppDefinition | undefined = app?.definition?.appV2;
    const tjdbDataSourceIds = new Set(
      asArray<{ id?: string; kind?: string }>(definition?.dataSources)
        .filter((dataSource) => dataSource?.kind === 'tooljetdb')
        .map((dataSource) => dataSource.id)
    );
    for (const query of asArray<ExportedQuery>(definition?.dataQueries)) {
      const options = query?.options;
      // Older exports give a query no kind, only its data source.
      if (!options || (query.kind !== 'tooljetdb' && !tjdbDataSourceIds.has(query.dataSourceId))) continue;
      const tableId = options.table_id ?? options.tableId;
      if (tableId) refs.add(tableId);
      const { from, joins, fields, order_by, aggregates, group_by } = asRecord(options.join_table) as ExportedJoinTable;
      if (from?.name) refs.add(from.name);
      addTablesInJoinOperation(refs, asArray<Record<string, unknown>>(joins).filter(Boolean));
      for (const column of [...asArray<{ table?: string }>(fields), ...asArray<{ table?: string }>(order_by)])
        if (column?.table) refs.add(column.table);
      for (const aggregate of Object.values(asRecord(aggregates))) {
        const aggregateTableId = asRecord(aggregate).table_id;
        if (typeof aggregateTableId === 'string') refs.add(aggregateTableId);
      }
      Object.keys(asRecord(group_by)).forEach((groupTableId) => refs.add(groupTableId));
    }
  }
  return refs;
}

import { QueryRunner } from 'typeorm';
import { buildTableSchemaSnapshot } from './table-schema-snapshot';
import { buildForeignKeyDdl } from './baseline-synthesis';

export type ForeignKeyClonePlan = { ddl: string; refs: Record<string, string> };

/** The source relation's foreign keys as `{{self}}`/`{{ref_N}}` DDL, `refs` keyed to co_relation_ids. Null when it has none. */
export async function planForeignKeyClone(
  appQuery: Pick<QueryRunner, 'query'>,
  tjdbQueryRunner: QueryRunner,
  schema: string,
  sourceRelationId: string
): Promise<ForeignKeyClonePlan | null> {
  const { foreign_keys: foreignKeys } = await buildTableSchemaSnapshot(tjdbQueryRunner, schema, sourceRelationId, {});
  if (!foreignKeys.length) return null;
  const refs: Record<string, string> = {};
  const ddl = await buildForeignKeyDdl(appQuery, schema, foreignKeys, refs);
  return { ddl, refs };
}

/** Substitutes the copy and its referenced tables' same-environment relations; null when a referenced table has none. */
export function resolveForeignKeyClone(
  plan: ForeignKeyClonePlan,
  selfRelationId: string,
  relationIdByCoRelationId: Map<string, string>
): string | null {
  let ddl = plan.ddl.split('{{self}}').join(selfRelationId);
  for (const [placeholder, coRelationId] of Object.entries(plan.refs)) {
    const relationId = relationIdByCoRelationId.get(coRelationId);
    if (!relationId) return null;
    ddl = ddl.split(`{{${placeholder}}}`).join(relationId);
  }
  return ddl;
}

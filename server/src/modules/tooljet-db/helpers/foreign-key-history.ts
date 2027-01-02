import { isEqual } from 'lodash';
import type { TableSchemaSnapshot, TableSchemaSnapshotForeignKey } from './table-schema-snapshot';

export interface KeyHistoryLine {
  id: string;
  /** The line it was made on top of. */
  baseId: string | null;
  kind: string;
  payload: unknown;
  schema: TableSchemaSnapshot | null;
}

/** What a line records about a key it takes away: constraint names differ per branch, these don't. */
export type RemovedKey = Pick<
  TableSchemaSnapshotForeignKey,
  'column_names' | 'referenced_table' | 'referenced_column_names'
>;

export interface KeyChange {
  /**
   * Keys the line takes away. For a removal or change it is the key the line names, under the column names the table
   * has here, whether or not the history still holds it. Empty when that key can't be told.
   */
  removed: TableSchemaSnapshotForeignKey[];
  /** Keys the line itself makes. */
  added: TableSchemaSnapshotForeignKey[];
  before: TableSchemaSnapshotForeignKey[];
  after: TableSchemaSnapshotForeignKey[];
}

interface HeldKey {
  key: TableSchemaSnapshotForeignKey;
  uuids: string[];
}

const uuidsOf = (names: string[], ...schemas: (TableSchemaSnapshot | null | undefined)[]) =>
  names.map((name) => schemas.flatMap((schema) => schema?.columns ?? []).find((column) => column.name === name)?.uuid);

const keysOf = (schema: TableSchemaSnapshot | null | undefined): HeldKey[] =>
  (schema?.foreign_keys ?? []).map((key) => ({ key, uuids: uuidsOf(key.column_names, schema) }));

/** A recorded line in co_relation_id terms, which hold across branches and workspaces. */
export const keyHistoryLine = (
  migration: {
    id: string;
    parentMigrationId: string | null;
    kind: string;
    payload: unknown;
    resultingSchema: unknown;
  },
  coRelationIdOf: (id: string) => string | undefined
): KeyHistoryLine => {
  const schema = migration.resultingSchema as TableSchemaSnapshot | null;
  return {
    id: migration.id,
    baseId: migration.parentMigrationId,
    kind: migration.kind,
    payload: migration.payload,
    // Two relations of one parent are the same parent.
    schema: schema && {
      ...schema,
      foreign_keys: (schema.foreign_keys ?? []).map((key) => ({
        ...key,
        referenced_table: coRelationIdOf(key.referenced_table) ?? key.referenced_table,
      })),
    },
  };
};

// By column id too: a renamed column keeps its key. Constraint names differ per branch.
const isSame = (a: HeldKey, b: HeldKey) =>
  a.key.referenced_table === b.key.referenced_table &&
  (isEqual(a.key.column_names, b.key.column_names) || (a.uuids.every(Boolean) && isEqual(a.uuids, b.uuids)));

/**
 * The keys of one table as its history builds them up, line by line. A line's recorded schema can't say this: made on
 * a branch that hadn't seen a key removed, it still lists that key. So each line counts only for what it changes: the
 * keys its request makes, or for SQL and baselines those its base line lacks; and those it removes: the ones it
 * records, else the one its request names, else those its base has and it doesn't.
 * `lines` in replay order; `all` also holds base lines that aren't part of this history.
 */
export function foreignKeyHistory(lines: KeyHistoryLine[], all: KeyHistoryLine[] = lines): Map<string, KeyChange> {
  const byId = new Map(all.map((line) => [line.id, line]));
  const history = new Map<string, KeyChange>();
  let current: HeldKey[] = [];
  for (const [index, line] of lines.entries()) {
    const before = current;
    const here = keysOf(line.schema);
    // Without a base line to compare with, its schema is all there is to go by.
    const baseLine = byId.get(line.baseId);
    const base = !line.schema ? [] : baseLine ? keysOf(baseLine.schema) : before;
    const { action, request, removes } = (line.payload ?? {}) as {
      action?: string;
      request?: {
        foreign_keys?: Pick<TableSchemaSnapshotForeignKey, 'column_names' | 'referenced_column_names'>[];
        foreign_key_id?: string;
        foreign_key_id_to_delete?: string;
        column?: { column_name: string; new_column_name?: string };
      };
      removes?: RemovedKey[];
    };
    const added = here.filter((held) =>
      line.kind === 'structured'
        ? request?.foreign_keys?.some(
            (key) =>
              isEqual(key.column_names, held.key.column_names) &&
              isEqual(key.referenced_column_names, held.key.referenced_column_names)
          )
        : !base.some((key) => isSame(key, held))
    );
    const { column_name, new_column_name } = (action === 'edit_column' && request?.column) || {};
    // By name too: a rename may have been recorded without the column's id.
    const renamed = ({ key, uuids }: HeldKey): HeldKey => ({
      key: {
        ...key,
        column_names: key.column_names.map((name) =>
          new_column_name && name === column_name ? new_column_name : name
        ),
      },
      uuids,
    });
    const nowHere = (held: HeldKey) =>
      here.find((key) => isSame(key, held)) ?? here.find((key) => isSame(key, renamed(held)));

    const requested =
      action === 'edit_column'
        ? request?.foreign_key_id_to_delete
        : action === 'delete_foreign_key' || action === 'update_foreign_key'
          ? request?.foreign_key_id
          : undefined;
    let named: HeldKey[] | undefined = removes?.map((key) => ({
      key: { name: requested, ...key },
      uuids: uuidsOf(key.column_names, baseLine?.schema, line.schema),
    }));
    // Lines that don't record what they remove: the name is in an earlier schema of the branch they came from.
    for (let i = index - 1; !named && requested && i >= 0; i--) {
      const found = keysOf(lines[i].schema).find(({ key }) => key.name === requested);
      if (found) named = [found];
    }
    const removed = named
      ? named.map((key) => before.find((held) => isSame(held, key)) ?? key)
      : before.filter((held) => {
          const inBase = base.find((key) => isSame(key, held));
          return inBase && !nowHere(inBase);
        });

    const kept = before.flatMap((held) => {
      if (removed.includes(held)) return [];
      const inBase = base.find((key) => isSame(key, held));
      const now = inBase && nowHere(inBase);
      if (inBase && !now) return [];
      // Only a line that renames the column changes the name the key goes by.
      return now && !isEqual(now.key.column_names, inBase.key.column_names) ? now : held;
    });
    current =
      action === 'drop_table' ? [] : [...kept.filter((held) => !added.some((key) => isSame(key, held))), ...added];
    const plain = (keys: HeldKey[]) => keys.map(({ key }) => key);
    history.set(line.id, {
      removed: plain(removed),
      added: plain(added),
      before: plain(before),
      after: plain(current),
    });
  }
  return history;
}

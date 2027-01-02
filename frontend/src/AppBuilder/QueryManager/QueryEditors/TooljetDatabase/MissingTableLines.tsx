import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

interface TableField {
  table?: string;
}

interface Condition {
  leftField?: TableField;
  rightField?: TableField;
}

interface StoredOptions {
  operation?: string;
  table_id?: string;
  join_table?: {
    from?: { name?: string };
    joins?: Array<{ table?: string; conditions?: { conditionsList?: Condition[] } }>;
    conditions?: { conditionsList?: Condition[] };
  };
}

interface MissingTable {
  id: string;
  co_relation_id: string;
  name: string;
  is_dummy: boolean;
  // No branch has the table any more.
  is_deleted: boolean;
}

// The tables a stored query reads that the loaded list doesn't have, each once.
export function unlistedTableIds(options: StoredOptions, tables: Array<{ table_id: string }>): string[] {
  // A join left over on a query that now does something else isn't run.
  const join = options.operation === 'join_tables' ? options.join_table : undefined;
  const conditions = [
    ...(join?.joins ?? []).flatMap((entry) => entry.conditions?.conditionsList ?? []),
    ...(join?.conditions?.conditionsList ?? []),
  ];
  const named = [
    options.table_id,
    join?.from?.name,
    ...(join?.joins ?? []).map((entry) => entry.table),
    ...conditions.flatMap((condition) => [condition.leftField?.table, condition.rightField?.table]),
  ];
  const listed = new Set(tables.map((table) => table.table_id));
  return [...new Set(named)].filter((id): id is string => !!id && !listed.has(id));
}

export function MissingTableLines({ organizationId, tableIds }: { organizationId: string; tableIds: string[] }) {
  const { t } = useTranslation();
  const isGitSyncConfigured = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncConfigured);
  // null until the server answers: the names would otherwise change under the reader.
  const [answer, setAnswer] = useState<MissingTable[] | null>(null);
  const needed = tableIds.length > 0;

  useEffect(() => {
    if (!needed) return;
    let current = true;
    tooljetDatabaseService
      .getMissingTables(organizationId)
      // A refused or failed read still leaves the id to show.
      .then((response: { error?: unknown; data?: { result?: MissingTable[] } }) =>
        response.error ? [] : (response.data?.result ?? [])
      )
      .catch(() => [])
      .then((result: MissingTable[]) => current && setAnswer(result));
    return () => {
      current = false;
    };
  }, [needed, organizationId]);

  if (!needed || !answer) return null;

  const line = (id: string) => {
    const table = answer.find((missing) => missing.id === id);
    if (!table) {
      return t('editor.queryManager.tableUnavailable', "Table #{{id}} isn't available here", { id });
    }
    if (table.is_dummy) {
      return t(
        'editor.queryManager.tableMissingPullFromGit',
        'Table #{{id}} is missing, pull from git to resolve this',
        {
          id: table.co_relation_id,
        }
      );
    }
    if (table.is_deleted) {
      const deleted = t('editor.queryManager.tableDeleted', 'Table "{{name}}" was deleted here', { name: table.name });
      if (!isGitSyncConfigured) return deleted;
      return `${deleted}${t('editor.queryManager.pullIfGitHasIt', ', pull from git if git has it')}`;
    }
    return t(
      'editor.queryManager.tableNotOnBranch',
      'Table "{{name}}" isn\'t on this branch, pull from git if git has it',
      { name: table.name }
    );
  };

  return (
    <div>
      {tableIds.map((id) => (
        <div
          key={id}
          className="tw-text-editor-text-danger tw-mt-1 tw-font-body-small tw-pointer-events-auto tw-select-text tw-cursor-text"
          data-cy="tooljetdb-missing-table-warning"
        >
          {line(id)}
        </div>
      ))}
    </div>
  );
}

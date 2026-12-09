// A table action needs its own group permission, and schema changes run only on Development.
export const tableActionState = (hasPermission, isDevelopmentEnvironment) => ({
  enabled: hasPermission && isDevelopmentEnvironment,
  blockedByEnvironment: hasPermission && !isDevelopmentEnvironment,
});

export const DISABLED_TABLE_ACTION = tableActionState(false, false);

// created_by covers a table made after the session loaded.
export const canEditTooljetDbTable = (session, table) => {
  if (!table) return false;
  if (session?.admin) return true;
  if (table.created_by && table.created_by === session?.current_user?.id) return true;
  const permissions = session?.tooljet_db_group_permissions;
  return !!permissions && (permissions.is_all_editable || !!permissions.editable_tables_id?.includes(table.id));
};

// One pass over the tables, so each list item's check is a lookup.
export const tableEditChecker = (session, tables = []) => {
  const editableIds = new Set(tables.filter((table) => canEditTooljetDbTable(session, table)).map(({ id }) => id));
  return (tableId) => editableIds.has(tableId);
};

// The Database page hides tables without Edit; Delete still needs to see every table it may drop.
export const visibleTables = (session, tables = []) =>
  session?.admin || session?.user_permissions?.tjdb_delete
    ? tables
    : tables.filter((table) => canEditTooljetDbTable(session, table));

// Edit and creator already folded into usable_tables_id.
export const canUseTooljetDbTable = (session, tableId) => {
  if (session?.admin) return true;
  const permissions = session?.tooljet_db_group_permissions;
  return !!permissions && (permissions.is_all_usable || !!permissions.usable_tables_id?.includes(tableId));
};

// The server lets a builder edit what it created; the session catches up without a reload.
export const withCreatedTable = (permissions, tableId) =>
  permissions && {
    ...permissions,
    editable_tables_id: [...(permissions.editable_tables_id ?? []), tableId],
    usable_tables_id: [...(permissions.usable_tables_id ?? []), tableId],
  };

// A foreign key needs Build with on the table it points at.
export const linkableTables = (session, tables = [], tableName) =>
  tables.filter(
    (table) =>
      table?.table_name !== tableName &&
      (canUseTooljetDbTable(session, table.id) ||
        (!!table.created_by && table.created_by === session?.current_user?.id))
  );

// SQL mode is skipped: its tables live in free text, so the editor cannot know them.
const tooljetDbQueryTableIds = (options) => {
  if (!options || options.activeTab === 'SQL mode') return [];
  const ids = [options.table_id];
  if (options.operation === 'join_tables') {
    const { from, joins = [] } = options.join_table || {};
    ids.push(from?.name);
    joins.forEach(({ table, conditions }) => {
      ids.push(table);
      conditions?.conditionsList?.forEach(({ leftField, rightField }) => ids.push(leftField?.table, rightField?.table));
    });
  }
  return ids.filter(Boolean);
};

export const canBuildWithTooljetDbQuery = (session, options) =>
  tooljetDbQueryTableIds(options).every((tableId) => canUseTooljetDbTable(session, tableId));

// Same lock as a data source query without Build with: the query still runs in the app.
export const isTooljetDbQueryLocked = (session, query) =>
  query?.kind === 'tooljetdb' && !canBuildWithTooljetDbQuery(session, query.options);

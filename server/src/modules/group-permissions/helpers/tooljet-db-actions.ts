import { TooljetDbTablesGroupPermissionsActions } from '../types/granular_permissions';

type TooljetDbAccess = Partial<TooljetDbTablesGroupPermissionsActions> | null | undefined;

// Edit or Build with is builder-level; a Restrict-only row is end-user safe.
export const isTooljetDbBuilderLevel = (actions: TooljetDbAccess): boolean => !!(actions?.canEdit || actions?.canUse);

// Edit includes Build with, so only one of the two is stored.
export const toStoredTooljetDbAccess = (actions: TooljetDbAccess) => ({
  canEdit: !!actions?.canEdit,
  canUse: !actions?.canEdit && !!actions?.canUse,
});

type TjdbWorkspaceFlags = { tjdbCRUD?: boolean; tjdbCreate?: boolean; tjdbDelete?: boolean };

// tjdbCRUD is the pre-split flag: old clients still send it alone, and an older image reads only it after a rollback.
export const syncTjdbWorkspaceFlags = (current: TjdbWorkspaceFlags, update: TjdbWorkspaceFlags): TjdbWorkspaceFlags => {
  const { tjdbCRUD, tjdbCreate, tjdbDelete } = update;
  if (tjdbCreate === undefined && tjdbDelete === undefined) {
    return typeof tjdbCRUD === 'boolean' ? { tjdbCreate: tjdbCRUD, tjdbDelete: tjdbCRUD } : {};
  }
  return { tjdbCRUD: !!(tjdbCreate ?? current.tjdbCreate) || !!(tjdbDelete ?? current.tjdbDelete) };
};

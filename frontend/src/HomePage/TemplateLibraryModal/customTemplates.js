// Custom templates (saved from apps) are shown in the same gallery as built-in ones. Each is mapped to the built-in
// manifest shape so search, the data-source filter and the grid work on both without a second code path. They have no
// category: the "Custom template" filter group (workspace / instance) takes its place.

export const CUSTOM_SCOPES = [
  { id: 'workspace', label: 'This workspace' },
  { id: 'instance', label: 'Instance' },
];

export const scopeLabel = (scope) => CUSTOM_SCOPES.find((option) => option.id === scope)?.label ?? scope;

// Apps saved before the server recorded the build mode were all visual
export const BUILD_MODE_LABELS = { visual: 'Visual mode', code: 'Code mode (React)' };

const EMPTY_METADATA = { dataSources: [], widgets: [], pages: [], tables: [] };

export const toGalleryTemplate = (row) => {
  const metadata = { ...EMPTY_METADATA, ...(row.metadata ?? {}) };
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    category: null,
    scope: row.visibility === 'instance' ? 'instance' : 'workspace',
    buildMode: metadata.buildMode === 'code' ? 'code' : 'visual',
    // Data source kinds are all the server stores; the kind doubles as the label
    sources: metadata.dataSources.map((kind) => ({ id: kind, name: kind })),
    isCustom: true,
    canManage: !!row.can_manage,
    createdByName: row.created_by_name ?? null,
    updatedAt: row.updated_at,
    metadata,
  };
};

export const mergeTemplates = (builtIn, customRows) => [...customRows.map(toGalleryTemplate), ...builtIn];

// Custom templates (saved from apps) are shown in the same gallery as built-in ones. Each is mapped to the built-in
// manifest shape, filed under one of two extra categories, so search and filters work on both without a second code path.

export const CUSTOM_CATEGORY = { workspace: 'custom-workspace', instance: 'custom-instance' };

export const CUSTOM_CATEGORY_TITLES = {
  [CUSTOM_CATEGORY.workspace]: 'This workspace',
  [CUSTOM_CATEGORY.instance]: 'Instance templates',
};

const EMPTY_METADATA = { dataSources: [], widgets: [], pages: [], tables: [] };

export const toGalleryTemplate = (row) => {
  const metadata = { ...EMPTY_METADATA, ...(row.metadata ?? {}) };
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    category: row.visibility === 'instance' ? CUSTOM_CATEGORY.instance : CUSTOM_CATEGORY.workspace,
    // Data source kinds are all the server stores; the kind doubles as the label
    sources: metadata.dataSources.map((kind) => ({ id: kind, name: kind })),
    isCustom: true,
    canManage: !!row.can_manage,
    createdByName: row.created_by_name ?? null,
    updatedAt: row.updated_at,
    metadata,
  };
};

export const mergeTemplates = (builtIn, categoryTitles, customRows) => {
  if (!customRows.length) return { templates: builtIn, categoryTitles };
  return {
    templates: [...customRows.map(toGalleryTemplate), ...builtIn],
    categoryTitles: { ...categoryTitles, ...CUSTOM_CATEGORY_TITLES },
  };
};

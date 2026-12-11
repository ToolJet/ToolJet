import { CUSTOM_CATEGORY, CUSTOM_CATEGORY_TITLES, mergeTemplates, toGalleryTemplate } from '../customTemplates';

const row = (overrides = {}) => ({
  id: 'c1',
  name: 'Sales Dashboard',
  handle: 'sales-dashboard',
  description: 'Weekly numbers',
  visibility: 'workspace',
  created_by_name: 'Dana Lee',
  can_manage: true,
  updated_at: '2026-12-01T00:00:00.000Z',
  metadata: { dataSources: ['restapi'], widgets: ['Table'], pages: ['Home'], tables: ['orders'] },
  ...overrides,
});

describe('toGalleryTemplate', () => {
  it('files a workspace template under the workspace group and keeps what the gallery needs', () => {
    expect(toGalleryTemplate(row())).toMatchObject({
      id: 'c1',
      name: 'Sales Dashboard',
      description: 'Weekly numbers',
      category: CUSTOM_CATEGORY.workspace,
      isCustom: true,
      canManage: true,
      createdByName: 'Dana Lee',
      sources: [{ id: 'restapi', name: 'restapi' }],
      metadata: { pages: ['Home'], widgets: ['Table'], tables: ['orders'] },
    });
  });

  it('files an instance template under the instance group', () => {
    expect(toGalleryTemplate(row({ visibility: 'instance' })).category).toBe(CUSTOM_CATEGORY.instance);
  });

  it('tolerates missing metadata and description', () => {
    const template = toGalleryTemplate(row({ metadata: undefined, description: null }));

    expect(template.sources).toEqual([]);
    expect(template.metadata).toEqual({ dataSources: [], widgets: [], pages: [], tables: [] });
    expect(template.description).toBe('');
  });
});

describe('mergeTemplates', () => {
  it('puts custom templates first and adds titles for their groups', () => {
    const builtIn = [{ id: 'b1', name: 'Built-in', category: 'cat-a' }];

    const merged = mergeTemplates(builtIn, { 'cat-a': 'Cat A' }, [row()]);

    expect(merged.templates.map((t) => t.id)).toEqual(['c1', 'b1']);
    expect(merged.categoryTitles).toEqual({ 'cat-a': 'Cat A', ...CUSTOM_CATEGORY_TITLES });
  });

  it('leaves built-in templates untouched when there are no custom ones', () => {
    const builtIn = [{ id: 'b1', name: 'Built-in', category: 'cat-a' }];

    const merged = mergeTemplates(builtIn, { 'cat-a': 'Cat A' }, []);

    expect(merged.templates).toEqual(builtIn);
    expect(merged.categoryTitles).toEqual({ 'cat-a': 'Cat A' });
  });
});

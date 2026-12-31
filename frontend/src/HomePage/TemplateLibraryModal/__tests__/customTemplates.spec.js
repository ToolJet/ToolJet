import { mergeTemplates, scopeLabel, toGalleryTemplate } from '../customTemplates';

const row = (overrides = {}) => ({
  id: 'c1',
  name: 'Sales Dashboard',
  handle: 'sales-dashboard',
  description: 'Weekly numbers',
  created_by_name: 'Dana Lee',
  can_manage: true,
  updated_at: '2026-12-01T00:00:00.000Z',
  metadata: { dataSources: ['restapi'], widgets: ['Table'], pages: ['Home'], tables: ['orders'] },
  ...overrides,
});

describe('toGalleryTemplate', () => {
  it('keeps what the gallery needs and files the template by scope, not category', () => {
    expect(toGalleryTemplate(row())).toMatchObject({
      id: 'c1',
      name: 'Sales Dashboard',
      description: 'Weekly numbers',
      category: null,
      scope: 'workspace',
      buildMode: 'visual',
      isCustom: true,
      canManage: true,
      createdByName: 'Dana Lee',
      updatedByName: null,
      sources: [{ id: 'restapi', name: 'restapi' }],
      metadata: { pages: ['Home'], widgets: ['Table'], tables: ['orders'] },
    });
  });

  it('names built-in data sources as the built-in templates do', () => {
    const template = toGalleryTemplate(row({ metadata: { dataSources: ['runjs', 'tooljetdb'] } }));

    expect(template.sources.map((source) => source.name)).toEqual(['Run JavaScript', 'ToolJet Database']);
  });

  it('keeps who last updated the template', () => {
    expect(toGalleryTemplate(row({ updated_by_name: 'Sam Roy' })).updatedByName).toBe('Sam Roy');
  });

  it('tags a Code mode template as code, and anything else as visual', () => {
    const withMode = (buildMode) => toGalleryTemplate(row({ metadata: { buildMode } })).buildMode;

    expect(withMode('code')).toBe('code');
    expect(withMode('visual')).toBe('visual');
    expect(withMode(undefined)).toBe('visual');
  });

  it('tolerates missing metadata and description', () => {
    const template = toGalleryTemplate(row({ metadata: undefined, description: null }));

    expect(template.sources).toEqual([]);
    expect(template.metadata).toEqual({ dataSources: [], widgets: [], pages: [], tables: [] });
    expect(template.description).toBe('');
  });
});

describe('mergeTemplates', () => {
  it('puts custom templates first', () => {
    const builtIn = [{ id: 'b1', name: 'Built-in', category: 'cat-a' }];

    expect(mergeTemplates(builtIn, [row()]).map((t) => t.id)).toEqual(['c1', 'b1']);
  });

  it('leaves built-in templates untouched when there are no custom ones', () => {
    const builtIn = [{ id: 'b1', name: 'Built-in', category: 'cat-a' }];

    expect(mergeTemplates(builtIn, [])).toEqual(builtIn);
  });
});

describe('scopeLabel', () => {
  it('names the scope', () => {
    expect(scopeLabel('workspace')).toBe('This workspace');
  });
});

import { categoryOptions, facetCounts, filterTemplates } from '../filterTemplates';

const builtIn = { id: 'b1', name: 'Inventory', category: 'cat-a', sources: [{ id: 'x', name: 'X' }] };
const workspace = { id: 'c1', name: 'Sales', category: null, scope: 'workspace', isCustom: true, sources: [] };
const instance = { id: 'c2', name: 'Starter', category: null, scope: 'instance', isCustom: true, sources: [] };
const all = [workspace, instance, builtIn];
const none = { query: '', categories: new Set(), sources: new Set(), scopes: new Set() };

describe('filtering by custom template scope', () => {
  it('keeps only templates of the ticked scope, which drops built-in ones', () => {
    const result = filterTemplates(all, { ...none, scopes: new Set(['workspace']) });

    expect(result.map((t) => t.id)).toEqual(['c1']);
  });

  it('treats several ticked scopes as OR', () => {
    const result = filterTemplates(all, { ...none, scopes: new Set(['workspace', 'instance']) });

    expect(result.map((t) => t.id)).toEqual(['c1', 'c2']);
  });

  it('shows everything when no scope is ticked', () => {
    expect(filterTemplates(all, none)).toHaveLength(3);
  });
});

describe('facetCounts', () => {
  it('counts custom templates by scope and keeps them out of the category counts', () => {
    const counts = facetCounts(all, none);

    expect(counts.scope).toEqual({ workspace: 1, instance: 1 });
    expect(counts.category).toEqual({ 'cat-a': 1 });
  });
});

describe('categoryOptions', () => {
  it('lists no option for templates without a category', () => {
    expect(categoryOptions(all, { 'cat-a': 'Cat A' })).toEqual([{ id: 'cat-a', label: 'Cat A' }]);
  });
});

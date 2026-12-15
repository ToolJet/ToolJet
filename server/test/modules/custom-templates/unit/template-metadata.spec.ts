import { buildMetadata, buildOutline, findSecretWarnings, toHandle } from '@modules/custom-templates/template-metadata';

const bundle = {
  tooljet_database: [{ table_name: 'orders' }],
  app: [
    {
      definition: {
        appV2: {
          dataSources: [{ id: 'ds1', kind: 'restapi' }],
          dataQueries: [
            {
              name: 'getOrders',
              dataSourceId: 'ds1',
              options: { headers: [['Authorization', 'Bearer abcdefghijklmnopqrstuvwxyz']] },
            },
            { name: 'safe', dataSourceId: 'ds1', options: { apiKey: '{{constants.key}}', url: 'https://x.dev' } },
          ],
          pages: [{ id: 'p1', name: 'Home' }],
          components: [
            { type: 'Table', name: 'orders', pageId: 'p1' },
            { type: 'Table', name: 'other', pageId: 'p2' },
            { type: 'Button', name: 'save', pageId: 'p1' },
          ],
        },
      },
    },
  ],
};

describe('custom template metadata', () => {
  it('should list data sources, components, pages and tables once each', () => {
    expect(buildMetadata(bundle)).toEqual({
      dataSources: ['restapi'],
      widgets: ['Button', 'Table'],
      pages: ['Home'],
      tables: ['orders'],
    });
  });

  it('should warn about literal secrets but not dynamic values', () => {
    expect(findSecretWarnings(bundle)).toEqual(['Query "getOrders": "headers" looks like a hard-coded secret']);
  });

  it('should slugify names into handles', () => {
    expect(toHandle('  Sales Dashboard v2! ')).toBe('sales-dashboard-v2');
    expect(toHandle('!!!')).toBe('template');
  });

  it('should outline pages, queries and tables without query options', () => {
    const outline = buildOutline(bundle);
    expect(outline).toEqual({
      pages: [
        {
          name: 'Home',
          components: [
            { name: 'orders', type: 'Table' },
            { name: 'save', type: 'Button' },
          ],
        },
      ],
      queries: [
        { name: 'getOrders', dataSourceKind: 'restapi' },
        { name: 'safe', dataSourceKind: 'restapi' },
      ],
      tables: ['orders'],
    });
    expect(JSON.stringify(outline)).not.toContain('Bearer');
  });
});

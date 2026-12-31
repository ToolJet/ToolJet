import { buildMetadata, findSecretWarnings, toHandle } from '@modules/custom-templates/template-metadata';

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
          pages: [{ name: 'Home' }],
          components: [{ type: 'Table' }, { type: 'Table' }, { type: 'Button' }],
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
    expect(findSecretWarnings(bundle)).toEqual(['Query "getOrders": "Authorization" looks like a hard-coded secret']);
  });

  it('should read the names of header and parameter pairs, and spot OpenAI keys', () => {
    const queries = [
      {
        name: 'rest',
        options: {
          headers: [
            ['x-api-key', 'abc123'],
            ['', ''],
          ],
          url_params: [['access_token', 't1']],
        },
      },
      { name: 'js', options: { code: "const key = 'sk-proj-abcdefghijklmnopqrstuvwx';" } },
      {
        name: 'ok',
        options: {
          headers: [
            ['x-api-key', '{{constants.key}}'],
            ['accept', 'json'],
          ],
        },
      },
    ];

    expect(findSecretWarnings({ app: [{ definition: { appV2: { dataQueries: queries } } }] })).toEqual([
      'Query "rest": "x-api-key" looks like a hard-coded secret',
      'Query "rest": "access_token" looks like a hard-coded secret',
      'Query "js": "code" looks like a hard-coded secret',
    ]);
  });

  it('should slugify names into handles', () => {
    expect(toHandle('  Sales Dashboard v2! ')).toBe('sales-dashboard-v2');
    expect(toHandle('!!!')).toBe('template');
    expect(toHandle('Продажи 10')).toBe('продажи-10');
  });
});

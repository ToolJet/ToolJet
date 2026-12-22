import { useTjdbStore, tableNameInEnvironment } from '../_stores/tjdbStore';

describe('tableNameInEnvironment', () => {
  beforeAll(() => {
    useTjdbStore.setState({
      environments: [
        { id: 'dev', priority: 1 },
        { id: 'prod', priority: 3 },
      ],
      tables: [{ table_name: 'purchases', environments: [{ environment_id: 'prod', table_name: 'orders' }] }],
    });
  });

  it('should return the name the table still has above development', () => {
    expect(tableNameInEnvironment('purchases', 'prod')).toBe('orders');
  });

  it('should return the given name in development, without an environment, or for an unlisted table', () => {
    expect(tableNameInEnvironment('purchases', 'dev')).toBe('purchases');
    expect(tableNameInEnvironment('purchases', undefined)).toBe('purchases');
    expect(tableNameInEnvironment('customers', 'prod')).toBe('customers');
  });
});

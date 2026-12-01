import { canUseDataSource } from '@modules/data-queries/ability/data-source/can-use-data-source';

const base = {
  usableDataSourcesId: [] as string[],
  isAllUsable: false,
  configurableDataSourceId: [] as string[],
  isAllConfigurable: false,
};

describe('canUseDataSource', () => {
  it('denies when permissions are missing', () => {
    expect(canUseDataSource(undefined, 'ds-1')).toBe(false);
  });

  it('allows any data source when all are configurable', () => {
    expect(canUseDataSource({ ...base, isAllConfigurable: true }, 'ds-1')).toBe(true);
  });

  it('allows any data source when all are usable', () => {
    expect(canUseDataSource({ ...base, isAllUsable: true }, undefined)).toBe(true);
  });

  it('allows a configurable data source id only', () => {
    const permissions = { ...base, configurableDataSourceId: ['ds-1'] };
    expect(canUseDataSource(permissions, 'ds-1')).toBe(true);
    expect(canUseDataSource(permissions, 'ds-2')).toBe(false);
  });

  it('allows a usable data source id only', () => {
    const permissions = { ...base, usableDataSourcesId: ['ds-1'] };
    expect(canUseDataSource(permissions, 'ds-1')).toBe(true);
    expect(canUseDataSource(permissions, 'ds-2')).toBe(false);
  });

  it('denies with no grants or a non-string id', () => {
    expect(canUseDataSource(base, 'ds-1')).toBe(false);
    expect(canUseDataSource({ ...base, usableDataSourcesId: ['ds-1'] }, undefined)).toBe(false);
  });
});

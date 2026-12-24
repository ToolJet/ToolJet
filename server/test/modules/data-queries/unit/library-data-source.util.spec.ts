import { isLibraryDefaultDataSource } from '@modules/data-queries/library/library-data-source.util';

describe('isLibraryDefaultDataSource', () => {
  it('is true only for the librarydefault source of kind library', () => {
    expect(isLibraryDefaultDataSource({ name: 'librarydefault', kind: 'library' })).toBe(true);
  });

  it('is false for a data source that only shares the name', () => {
    expect(isLibraryDefaultDataSource({ name: 'librarydefault', kind: 'restapi' })).toBe(false);
  });

  it('is false for a library kind under another name', () => {
    expect(isLibraryDefaultDataSource({ name: 'other', kind: 'library' })).toBe(false);
  });
});

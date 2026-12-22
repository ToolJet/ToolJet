import { LIBRARY_KIND } from './library-query.util';

// The workspace's static library consumer source. A user's own source that only shares the name is not it.
export const LIBRARY_DEFAULT_NAME = 'librarydefault';

export function isLibraryDefaultDataSource(source: { name?: string; kind?: string }): boolean {
  return source?.name === LIBRARY_DEFAULT_NAME && source?.kind === LIBRARY_KIND;
}

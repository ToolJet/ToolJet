/**
 * A file import into a git-enabled workspace keeps one version. Export files carry no createdAt,
 * so the pick used to fall back to the last row in the file, which can be a page-less stub; the
 * imported module then had no pages and its editor failed with "Error fetching module data".
 */

import { AppImportExportService } from '@modules/apps/services/app-import-export.service';

type Version = { id: string; versionType?: string; status?: string; isStub?: boolean };
type Picker = { pickLatestVersionFromImport(versions: Version[]): Version | null };
const pick = (versions: Version[]) =>
  (Object.create(AppImportExportService.prototype) as Picker).pickLatestVersionFromImport(versions);

describe('app import: picking the version to keep', () => {
  it('should pick the main version over branch rows and a trailing stub', () => {
    const picked = pick([
      { id: 'feature', versionType: 'branch', status: 'DRAFT', isStub: false },
      { id: 'main', versionType: 'version', status: 'DRAFT', isStub: false },
      { id: 'stub', versionType: 'branch', status: 'DRAFT', isStub: true },
    ]);

    expect(picked.id).toBe('main');
  });

  it('should pick a real branch row over a stub when there is no main version', () => {
    const picked = pick([
      { id: 'feature', versionType: 'branch', status: 'DRAFT', isStub: false },
      { id: 'stub', versionType: 'branch', status: 'DRAFT', isStub: true },
    ]);

    expect(picked.id).toBe('feature');
  });

  it('should keep a lone stub rather than import nothing', () => {
    expect(pick([{ id: 'stub', isStub: true }]).id).toBe('stub');
  });
});

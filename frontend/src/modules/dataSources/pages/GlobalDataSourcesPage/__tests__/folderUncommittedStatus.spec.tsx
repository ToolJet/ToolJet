// Folder changes reload only the folder list, so each one must also re-read the branch's
// uncommitted status, or the header's git status tag stays stale until the next navigation.
import '@/test/setupMsw';
import React from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { authenticationService } from '@/_services';
import { useWorkspaceBranchesStore as store } from '@/_stores/workspaceBranchesStore';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import { GlobalDataSourcesPage } from '..';

let page: any;

jest.mock('@/_ui/Layout', () => ({ children }: { children: React.ReactNode }) => <>{children}</>);
// Stands in for the sidebar: hands the page's folder actions to the test.
jest.mock('../../../components/GlobalDataSources', () => ({
  GlobalDataSources: () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    page = require('react').useContext(require('..').GlobalDataSourcesContext);
    return null;
  },
}));

const FEATURE = { id: 'branch-feature', name: 'feat-branch-1', is_default: false };
const FOLDER = { id: 'folder-1', name: 'folder-1', folder_data_sources: [{ data_source_id: 'ds-1' }] };

const changes: Array<[string, () => Promise<unknown>]> = [
  ['renaming a folder', () => page.renameDataSourceFolder('renamed', 'folder-1')],
  ['deleting a folder', () => page.deleteDataSourceFolder('folder-1')],
  ['moving a data source into a folder', () => page.addDataSourcesToFolder('ds-1', 'folder-1')],
  ['moving several data sources into a folder', () => page.addDataSourcesToFolder(['ds-1', 'ds-2'], 'folder-1')],
  ['moving a data source out of a folder', () => page.removeDataSourceFromFolder('ds-1', 'folder-1')],
  ['moving a selection out of its folders', () => page.removeDataSourcesFromFolder(['ds-1'])],
];

describe('data sources page | git status after a folder change', () => {
  beforeEach(() => {
    jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue({ admin: true } as any);
    server.use(
      http.get('*/folder-data-sources', () => HttpResponse.json({ folders: [FOLDER] })),
      http.get('*/workspace-branches/:id/uncommitted-status', () =>
        HttpResponse.json({ has_uncommitted_changes: true })
      ),
      // Last, so it only takes what the handlers above don't.
      http.all('*', () => HttpResponse.json({}))
    );
    store.getState().actions.reset();
    store.setState({ branches: [FEATURE], activeBranchId: FEATURE.id, currentBranch: FEATURE } as any);
  });

  it.each(changes)('should show uncommitted changes after %s', async (_name, change) => {
    render(
      <MemoryRouter>
        <BreadCrumbContext.Provider value={{ updateSidebarNAV: jest.fn() } as any}>
          <GlobalDataSourcesPage />
        </BreadCrumbContext.Provider>
      </MemoryRouter>
    );
    await act(() => page.fetchFolders());

    await act(async () => {
      await change();
    });

    await waitFor(() => expect(store.getState().branchHasUncommittedChanges).toBe(true));
  });
});

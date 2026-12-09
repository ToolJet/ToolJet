import '@testing-library/jest-dom';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'react-hot-toast';

import ItemActionsMenu from '../ItemActionsMenu';

const mockSetAppDialogState = jest.fn();

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn() } }));
jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: { super_admin: true, admin: true } },
}));
jest.mock('@/_stores/appsStore', () => ({
  useAppsStore: (selector) =>
    selector({
      setAppDialogState: mockSetAppDialogState,
      setFolderDialogState: jest.fn(),
      toggleSwitchBranchModal: jest.fn(),
    }),
}));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ orgGitConfig: null, isInitialized: true, currentBranch: null }),
}));
jest.mock('@/modules/common/helpers/utils', () => ({
  ...jest.requireActual('@/modules/common/helpers/utils'),
  fetchEdition: () => 'ce',
}));

const app = (git = null) => ({
  kind: 'app',
  id: 'a1',
  name: 'Orders',
  slug: 'orders',
  folder: null,
  released_version: null,
  git,
  actions: { edit: true, delete: true, launch: null, pin: true },
});

const clickExport = async (appType, git) => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <ItemActionsMenu appType={appType} itemKind="app" itemDetails={app(git)} />
    </MemoryRouter>
  );
  await user.click(screen.getByRole('button', { name: /more actions for orders/i }));
  await user.click(await screen.findByRole('menuitem', { name: /^export/i }));
};

describe('ItemActionsMenu export', () => {
  beforeEach(() => jest.clearAllMocks());

  test('opens the export dialog for a regular app', async () => {
    await clickExport('front-end', { synced: true, version_synced: true, stub: false, push_version_id: null });

    expect(mockSetAppDialogState).toHaveBeenCalledWith(expect.objectContaining({ type: 'export' }));
    expect(toast.error).not.toHaveBeenCalled();
  });

  test('shows the syncing toast instead of the dialog for a stub app', async () => {
    await clickExport('front-end', { synced: true, version_synced: true, stub: true, push_version_id: null });

    expect(toast.error).toHaveBeenCalledWith(
      'App contents are still syncing from Git. Open the app to finish loading, then try again.',
      { position: 'top-center' }
    );
    expect(mockSetAppDialogState).not.toHaveBeenCalled();
  });

  test('words the toast for a workflow', async () => {
    await clickExport('workflow', { synced: true, version_synced: true, stub: true, push_version_id: null });

    expect(toast.error).toHaveBeenCalledWith(
      'Workflow contents are still syncing from Git. Open the app to finish loading, then try again.',
      { position: 'top-center' }
    );
  });
});

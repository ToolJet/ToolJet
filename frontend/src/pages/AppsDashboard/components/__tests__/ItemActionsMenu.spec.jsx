import '@testing-library/jest-dom';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'react-hot-toast';

import { useLicenseStore } from '@/_stores/licenseStore';
import ItemActionsMenu from '../ItemActionsMenu';

const mockSetAppDialogState = jest.fn();
const mockPin = jest.fn();
const mockUnpin = jest.fn();
let mockIsPinning = false;
let mockBranchState = { orgGitConfig: null, isInitialized: true, currentBranch: null };
let mockIsGitSyncLicenseLocked = false;
const mockToggleSwitchBranchModal = jest.fn();
const mockSetFolderDialogState = jest.fn();

jest.mock('@/_services/hooks/appsServiceHooks', () => ({
  usePinResources: () => ({ mutate: mockPin }),
  useUnpinResource: () => ({ mutate: mockUnpin }),
  useIsPinning: () => mockIsPinning,
}));

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn() } }));
jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: { super_admin: true, admin: true } },
}));
jest.mock('@/_stores/appsStore', () => ({
  useAppsStore: (selector) =>
    selector({
      setAppDialogState: mockSetAppDialogState,
      setFolderDialogState: mockSetFolderDialogState,
      toggleSwitchBranchModal: mockToggleSwitchBranchModal,
    }),
}));
jest.mock('../../hooks/useIsWorkspaceBranchLocked', () => ({
  useIsWorkspaceBranchLocked: () => ({ isGitSyncLicenseLocked: mockIsGitSyncLicenseLocked }),
}));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector(mockBranchState),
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
      'Workflow contents are still syncing from Git. Open the workflow to finish loading, then try again.',
      { position: 'top-center' }
    );
  });
});

describe('ItemActionsMenu pin', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPinning = false;
  });

  const openMenu = async (props) => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ItemActionsMenu appType="front-end" {...props} />
      </MemoryRouter>
    );
    await user.click(screen.getByRole('button', { name: /more actions for/i }));
    return user;
  };
  const folder = (extra = {}) => ({
    kind: 'folder',
    id: 'f1',
    name: 'Sales',
    pinned: false,
    actions: { rename: true, delete: true, pin: true },
    ...extra,
  });

  test('pins an unpinned app', async () => {
    const user = await openMenu({ itemKind: 'app', itemDetails: { ...app(), pinned: false } });
    await user.click(await screen.findByRole('menuitem', { name: 'Pin app' }));

    expect(mockPin).toHaveBeenCalledWith({ resourceType: 'app', resourceIds: ['a1'], appType: 'front-end' });
  });

  test('unpins a pinned app', async () => {
    const user = await openMenu({ itemKind: 'app', itemDetails: { ...app(), pinned: true } });
    await user.click(await screen.findByRole('menuitem', { name: 'Unpin app' }));

    expect(mockUnpin).toHaveBeenCalledWith({ resourceType: 'app', resourceId: 'a1', appType: 'front-end' });
  });

  test('pins and unpins a folder', async () => {
    const user = await openMenu({ itemKind: 'folder', itemDetails: folder() });
    await user.click(await screen.findByRole('menuitem', { name: 'Pin folder' }));

    expect(mockPin).toHaveBeenCalledWith({ resourceType: 'folder', resourceIds: ['f1'], appType: 'front-end' });
  });

  test('omits the item when the user cannot pin', async () => {
    await openMenu({
      itemKind: 'folder',
      itemDetails: folder({ actions: { rename: true, delete: true, pin: false } }),
    });

    expect(await screen.findByRole('menuitem', { name: 'Rename folder' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /pin/i })).not.toBeInTheDocument();
  });

  test('disables the item while a pin request for it is running', async () => {
    mockIsPinning = true;
    const user = await openMenu({ itemKind: 'app', itemDetails: { ...app(), pinned: false } });
    const item = await screen.findByRole('menuitem', { name: 'Pin app' });

    expect(item).toHaveAttribute('aria-disabled', 'true');
    await user.click(item);
    expect(mockPin).not.toHaveBeenCalled();
  });
});

describe('ItemActionsMenu modules lock', () => {
  const renderModuleMenu = () =>
    render(
      <MemoryRouter>
        <ItemActionsMenu appType="module" itemKind="app" itemDetails={app()} />
      </MemoryRouter>
    );

  afterEach(() => useLicenseStore.setState({ featureAccess: {} }));

  test('disables the trigger while the license does not include modules', () => {
    useLicenseStore.setState({ featureAccess: { modulesEnabled: false } });
    renderModuleMenu();

    expect(screen.getByRole('button', { name: /more actions for orders/i })).toBeDisabled();
  });

  test('does not open the menu even when `disabled` is removed from the DOM', async () => {
    useLicenseStore.setState({ featureAccess: { modulesEnabled: false } });
    renderModuleMenu();
    const trigger = screen.getByRole('button', { name: /more actions for orders/i });
    trigger.removeAttribute('disabled');

    await userEvent.setup().click(trigger);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('opens the menu once modules are enabled', async () => {
    useLicenseStore.setState({ featureAccess: { modulesEnabled: true } });
    renderModuleMenu();

    await userEvent.setup().click(screen.getByRole('button', { name: /more actions for orders/i }));

    expect(await screen.findByRole('menu')).toBeInTheDocument();
  });
});

describe('ItemActionsMenu folder moves on a locked branch', () => {
  const lockedBranch = {
    orgGitConfig: { is_branching_enabled: true },
    isInitialized: true,
    currentBranch: { is_default: true },
  };
  const appInFolder = (synced) => ({ ...app({ synced }), folder: { id: 'f1', name: 'Sales' } });

  beforeEach(() => {
    jest.clearAllMocks();
    mockBranchState = lockedBranch;
  });
  afterAll(() => {
    mockBranchState = { orgGitConfig: null, isInitialized: true, currentBranch: null };
  });

  const clickItem = async (itemDetails, name) => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ItemActionsMenu appType="front-end" itemKind="app" itemDetails={itemDetails} />
      </MemoryRouter>
    );
    await user.click(screen.getByRole('button', { name: /more actions for/i }));
    await user.click(await screen.findByRole('menuitem', { name }));
  };

  test.each([
    ['Move to folder', 'add-to-folder'],
    ['Remove from folder', 'remove-app-from-folder'],
  ])('%s on a synced app opens the switch branch modal and resumes the folder dialog', async (name, type) => {
    await clickItem(appInFolder(true), name);
    expect(mockSetFolderDialogState).not.toHaveBeenCalled();
    expect(mockToggleSwitchBranchModal).toHaveBeenCalledWith({
      open: true,
      postSwitchFolderDialog: expect.objectContaining({ type }),
    });
  });

  test('an unsynced app opens the folder dialog directly', async () => {
    await clickItem(appInFolder(false), 'Move to folder');
    expect(mockToggleSwitchBranchModal).not.toHaveBeenCalled();
    expect(mockSetFolderDialogState).toHaveBeenCalledWith(expect.objectContaining({ type: 'add-to-folder' }));
  });
});

describe('ItemActionsMenu git license lock', () => {
  beforeEach(() => {
    mockIsGitSyncLicenseLocked = true;
  });
  afterAll(() => {
    mockIsGitSyncLicenseLocked = false;
  });

  const renderMenu = (itemKind, itemDetails) =>
    render(
      <MemoryRouter>
        <ItemActionsMenu appType="front-end" itemKind={itemKind} itemDetails={itemDetails} />
      </MemoryRouter>
    );

  test('disables an app row menu and keeps it closed even if `disabled` is removed', async () => {
    renderMenu('app', app());
    const trigger = screen.getByRole('button', { name: /more actions for orders/i });
    expect(trigger).toBeDisabled();
    trigger.removeAttribute('disabled');
    await userEvent.click(trigger);
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  });

  test('leaves a folder row menu enabled', () => {
    renderMenu('folder', {
      kind: 'folder',
      id: 'f1',
      name: 'Sales',
      pinned: false,
      actions: { rename: true, delete: true, pin: true },
    });
    expect(screen.getByRole('button', { name: /more actions for sales/i })).toBeEnabled();
  });
});

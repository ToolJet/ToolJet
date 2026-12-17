import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import DataSourceSelectionBar from '../DataSourceSelectionBar';

const mockPin = jest.fn();
const mockClearSelection = jest.fn();
let mockIsBranchLocked = false;
let mockIsGitSyncLicenseLocked = false;
let mockSession = { role: { name: 'builder' } };

jest.mock('@/_services/authentication.service', () => ({
  authenticationService: {
    get currentSessionValue() {
      return mockSession;
    },
  },
}));
jest.mock('@/_services/globalDatasource.mutations', () => ({
  usePinDataSourceResources: () => ({ mutate: mockPin, isPending: false }),
}));
jest.mock('@/_stores/dataSourcesDashboardStore', () => ({
  useDataSourcesDashboardStore: (selector) => selector({ clearSelection: mockClearSelection }),
}));
jest.mock('@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked', () => ({
  useIsWorkspaceBranchLocked: () => ({
    isBranchLocked: mockIsBranchLocked,
    isGitSyncLicenseLocked: mockIsGitSyncLicenseLocked,
  }),
}));
// The dialogs have their own specs; here only whether the bar opens them matters.
jest.mock('../DataSourceBulkDeleteDialog', () => ({ kind }) => <div role="dialog" aria-label={`Delete ${kind}`} />);
jest.mock('../DataSourceBulkFolderActionDialog', () => ({ action }) => <div role="dialog" aria-label={action} />);
jest.mock('@/components/ui/Rocket/DropdownMenu', () => ({ trigger, sections }) => (
  <div>
    {trigger}
    {sections[0].items.map((item) => (
      <button key={item.id} type="button" disabled={item.disabled} onClick={item.onSelect}>
        {item.label}
      </button>
    ))}
  </div>
));

const renderBar = (props = {}) =>
  render(
    <DataSourceSelectionBar
      kind="data_source"
      selectedRowIds={['data_source:d-1', 'data_source:d-2']}
      pageState="some"
      {...props}
    />
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockIsBranchLocked = false;
  mockIsGitSyncLicenseLocked = false;
  mockSession = { role: { name: 'builder' } };
});

describe('DataSourceSelectionBar', () => {
  test('counts the selection and pins it, clearing the selection after', async () => {
    renderBar();
    expect(screen.getByText('2 datasources selected')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Pin' }));
    expect(mockPin).toHaveBeenCalledWith(
      { resourceType: 'data_source', resourceIds: ['d-1', 'd-2'] },
      { onSuccess: mockClearSelection }
    );
  });

  test('says when the whole page is selected and hides Folder but keeps Pin', () => {
    renderBar({ pageState: 'all' });
    expect(screen.getByText('All 2 datasources on this page selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pin' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to folder' })).not.toBeInTheDocument();
  });

  test('hides Pin above 50 selected rows and keeps it at 50', () => {
    const ids = (n) => Array.from({ length: n }, (_, i) => `data_source:ds-${i}`);
    const { unmount } = renderBar({ selectedRowIds: ids(50) });
    expect(screen.getByRole('button', { name: 'Pin' })).toBeInTheDocument();
    unmount();
    renderBar({ selectedRowIds: ids(51) });
    expect(screen.queryByRole('button', { name: 'Pin' })).not.toBeInTheDocument();
  });

  test('offers folder moves only for data sources', () => {
    renderBar({ kind: 'folder', selectedRowIds: ['folder:f-1'] });
    expect(screen.getByText('1 folder selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to folder' })).not.toBeInTheDocument();
  });

  test('opens the move dialog and the delete dialog', async () => {
    renderBar();
    await userEvent.click(screen.getByRole('button', { name: 'Move to folder' }));
    expect(screen.getByRole('dialog', { name: 'move' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog', { name: 'Delete data_source' })).toBeInTheDocument();
  });

  test('disables Folder and Delete on a locked branch', () => {
    mockIsBranchLocked = true;
    renderBar();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Folder' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Move to folder' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pin' })).toBeEnabled();
  });

  test('disables Folder and Delete, and ignores clicks once `disabled` is removed, when the git license is locked', async () => {
    mockIsGitSyncLicenseLocked = true;
    renderBar();
    const folder = screen.getByRole('button', { name: 'Folder' });
    const del = screen.getByRole('button', { name: 'Delete' });
    expect(folder).toBeDisabled();
    expect(del).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Move to folder' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pin' })).toBeEnabled();

    del.removeAttribute('disabled');
    await userEvent.click(del);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test.each([
    ['an end user', { role: { name: 'end-user' } }, false],
    ['a builder', { role: { name: 'builder' } }, true],
    ['an admin', { admin: true, role: { name: 'admin' } }, false],
  ])('shows delete for %s: %s', (_label, session, visible) => {
    mockSession = session;
    renderBar();
    expect(screen.queryByRole('button', { name: 'Delete' }) !== null).toBe(visible);
  });
});

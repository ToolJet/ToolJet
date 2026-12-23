import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import SelectionBar from '../SelectionBar';

let mockLock = { isBranchLocked: false, isGitSyncLicenseLocked: false };

jest.mock('@/_services/hooks/appsServiceHooks', () => ({
  usePinResources: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/_stores/appsStore', () => ({
  useAppsStore: (selector) => selector({ clearSelection: jest.fn() }),
}));
jest.mock('@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked', () => ({
  useIsWorkspaceBranchLocked: () => mockLock,
}));
jest.mock('@/pages/AppsDashboard/hooks/useIsModulesLocked', () => ({ useIsModulesLocked: () => false }));
// The dialogs have their own specs; here only whether the bar opens them matters.
jest.mock('../BulkDeleteDialog', () => () => <div role="dialog" aria-label="Delete" />);
jest.mock('../BulkFolderActionDialog', () => () => <div role="dialog" aria-label="Folder" />);
jest.mock('@/components/ui/Rocket/DropdownMenu', () => ({ trigger, sections }) => (
  <div>
    {trigger}
    {sections[0].items.map((item) => (
      <button key={item.id} type="button" onClick={item.onSelect}>
        {item.label}
      </button>
    ))}
  </div>
));

const renderBar = () =>
  render(
    <SelectionBar kind="app" appType="front-end" selectedRowIds={['app:a1']} pageState="some" onClear={jest.fn()} />
  );

beforeEach(() => {
  mockLock = { isBranchLocked: false, isGitSyncLicenseLocked: false };
});

describe('SelectionBar bulk folder and delete locks', () => {
  test('enables Folder and Delete when nothing is locked', () => {
    renderBar();
    expect(screen.getByRole('button', { name: 'Folder' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Move to folder' })).toBeInTheDocument();
  });

  test.each([
    ['a locked branch', { isBranchLocked: true, isGitSyncLicenseLocked: false }],
    ['a locked git license', { isBranchLocked: false, isGitSyncLicenseLocked: true }],
  ])('disables Folder and Delete on %s, even if `disabled` is removed from the DOM', async (_label, lock) => {
    mockLock = lock;
    renderBar();
    const del = screen.getByRole('button', { name: 'Delete' });
    expect(screen.getByRole('button', { name: 'Folder' })).toBeDisabled();
    expect(del).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Move to folder' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pin' })).toBeEnabled();

    del.removeAttribute('disabled');
    await userEvent.click(del);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

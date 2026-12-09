// One row of the tables panel. The sync dot sits at the end of the row, after the name and before the hover menu.
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { TableRow } from '../TableRow';

let mockBranchState: {
  isGitSyncConfigured: boolean;
  isMultiBranchingEnabled: boolean;
  currentBranch: { is_default?: boolean; isDefault?: boolean } | null;
  actions: object;
};
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) => selector(mockBranchState),
}));
jest.mock('@ee/modules/Appbuilder/components/GitSyncManager/PushAppsModal', () => ({
  PushAppsModal: ({ resourceType }: { resourceType: string }) => <div data-testid="push-modal">{resourceType}</div>,
}));

import type { TjdbTable } from '../../TooljetDatabaseContext';

beforeEach(() => {
  mockBranchState = {
    isGitSyncConfigured: false,
    isMultiBranchingEnabled: false,
    currentBranch: { is_default: true },
    actions: {},
  };
});

const renderRow = (table: Partial<TjdbTable> = {}) =>
  render(
    <TableRow
      table={{ id: 't1', table_name: 'orders', ...table }}
      onSelect={() => {}}
      onAction={() => {}}
      canEditTjdb
      canEditSchema
    />
  );

describe('TableRow sync dot', () => {
  test('should show an orange dot for a table with changes pending from development', () => {
    renderRow({ migration_sync: 'pending_in_development' });

    expect(screen.getByRole('img', { name: 'Pending in dev' })).toHaveAttribute('data-cy', 'sync-dot-warning');
  });

  test('should show an orange dot for a table with changes pending from staging', () => {
    renderRow({ migration_sync: 'pending_in_staging' });

    expect(screen.getByRole('img', { name: 'Pending in staging' })).toHaveAttribute('data-cy', 'sync-dot-warning');
  });

  test('should show no dot for a table that is fully migrated', () => {
    renderRow({ migration_sync: null });

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  test('should show no dot for a table whose status the server did not send', () => {
    renderRow();

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  test('should put the dot after the table name and before the actions menu', () => {
    renderRow({ migration_sync: 'pending_in_development' });

    const name = screen.getByRole('button', { name: 'orders' });
    const dot = screen.getByRole('img', { name: 'Pending in dev' });
    const actions = screen.getByRole('button', { name: 'orders actions' });
    expect(name.compareDocumentPosition(dot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dot.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('TableRow git push icon', () => {
  const configure = (overrides: Partial<typeof mockBranchState> = {}) => {
    mockBranchState = { ...mockBranchState, isGitSyncConfigured: true, ...overrides };
  };

  test('should show the icon for an unsynced table when git sync is on in single-branch mode', () => {
    configure();
    renderRow({ is_synced: false });

    expect(screen.getByRole('button', { name: 'Push orders to git' })).toBeInTheDocument();
  });

  test.each([
    ['the table is synced', {}, { is_synced: true }],
    ['the server sent no status', {}, {}],
    ['multi-branching is enabled', { isMultiBranchingEnabled: true }, { is_synced: false }],
    ['git sync is not configured', { isGitSyncConfigured: false }, { is_synced: false }],
    ['no workspace branch is loaded', { currentBranch: null }, { is_synced: false }],
    ['the workspace is not on the default branch', { currentBranch: { is_default: false } }, { is_synced: false }],
  ])('should hide the icon when %s', (_name, state, table) => {
    configure(state);
    renderRow(table);

    expect(screen.queryByRole('button', { name: 'Push orders to git' })).not.toBeInTheDocument();
  });

  test('should accept a camelCase default branch flag', () => {
    configure({ currentBranch: { isDefault: true } });
    renderRow({ is_synced: false });

    expect(screen.getByRole('button', { name: 'Push orders to git' })).toBeInTheDocument();
  });

  test('should tint the icon only while hovered, as the apps dashboard icon does', () => {
    configure();
    renderRow({ is_synced: false });
    const icon = screen.getByRole('button', { name: 'Push orders to git' });
    expect(icon).toHaveStyle({ width: '24px', height: '24px', backgroundColor: 'transparent' });

    fireEvent.mouseEnter(icon);
    expect(icon).toHaveStyle({ backgroundColor: '#FFEEF0' });

    fireEvent.mouseLeave(icon);
    expect(icon).toHaveStyle({ backgroundColor: 'transparent' });
  });

  test('should keep the icon between the table name and the actions menu', () => {
    configure();
    renderRow({ is_synced: false, migration_sync: 'pending_in_development' });

    const name = screen.getByRole('button', { name: 'orders' });
    const icon = screen.getByRole('button', { name: 'Push orders to git' });
    const dot = screen.getByRole('img', { name: 'Pending in dev' });
    expect(name.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(icon.compareDocumentPosition(dot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('should open the table push modal on click without opening the table', () => {
    configure();
    const onSelect = jest.fn();
    render(
      <TableRow
        table={{ id: 't1', table_name: 'orders', is_synced: false }}
        onSelect={onSelect}
        onAction={() => {}}
        canEditTjdb
        canEditSchema
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Push orders to git' }));

    expect(screen.getByTestId('push-modal')).toHaveTextContent('tooljetdb');
    expect(onSelect).not.toHaveBeenCalled();
  });
});

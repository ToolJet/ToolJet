// One row of the tables panel. The sync dot replaces the table icon at the start of the row.
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
jest.mock('@/pages/shared/components/GitSyncModals', () => ({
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

    expect(screen.getByRole('img', { name: 'Pending in staging' })).toHaveAttribute('data-cy', 'sync-dot-warning');
  });

  test('should show an orange dot for a table with changes pending from staging', () => {
    renderRow({ migration_sync: 'pending_in_staging' });

    expect(screen.getByRole('img', { name: 'Pending in production' })).toHaveAttribute('data-cy', 'sync-dot-warning');
  });

  test('should show no dot for a table that is fully migrated', () => {
    renderRow({ migration_sync: null });

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  test('should show no dot for a table whose status the server did not send', () => {
    renderRow();

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  test('should show the dot in place of the table icon, inside the name button', () => {
    const { container, rerender } = renderRow({ migration_sync: 'pending_in_development' });

    const nameButton = container.querySelector('button') as HTMLElement;
    expect(nameButton).toContainElement(screen.getByRole('img', { name: 'Pending in staging' }));
    expect(nameButton.querySelector('svg')).toBeNull();

    rerender(
      <TableRow
        table={{ id: 't1', table_name: 'orders', migration_sync: null }}
        onSelect={() => {}}
        onAction={() => {}}
        canEditTjdb
        canEditSchema
      />
    );
    expect(nameButton.querySelector('svg')).not.toBeNull();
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

  test('should show the icon on a feature branch with multi-branching', () => {
    configure({ isMultiBranchingEnabled: true, currentBranch: { is_default: false } });
    renderRow({ is_synced: false });

    expect(screen.getByRole('button', { name: 'Push orders to git' })).toBeInTheDocument();
  });

  test.each([
    ['the table is synced', {}, { is_synced: true }],
    ['the server sent no status', {}, {}],
    ['on the default branch with multi-branching', { isMultiBranchingEnabled: true }, { is_synced: false }],
    ['git sync is not configured', { isGitSyncConfigured: false }, { is_synced: false }],
    ['no workspace branch is loaded', { currentBranch: null }, { is_synced: false }],
    ['not on the default branch in single-branch mode', { currentBranch: { is_default: false } }, { is_synced: false }],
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

  test('should style the icon with design tokens, tinting on hover through CSS', () => {
    configure();
    renderRow({ is_synced: false });
    const icon = screen.getByRole('button', { name: 'Push orders to git' });
    expect(icon).toHaveClass('tw-size-6', 'hover:tw-bg-button-danger-secondary-hover');
    expect(icon).not.toHaveAttribute('style');
  });

  test('should keep the push icon after the table name, which carries the sync dot', () => {
    configure();
    renderRow({ is_synced: false, migration_sync: 'pending_in_development' });

    const name = screen.getByRole('button', { name: 'Pending in staging orders' });
    const icon = screen.getByRole('button', { name: 'Push orders to git' });
    const dot = screen.getByRole('img', { name: 'Pending in staging' });
    expect(name).toContainElement(dot);
    expect(name.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

describe('TableRow for a table git dropped', () => {
  const openMenu = async (props: { canEditSchema?: boolean } = {}) => {
    const onAction = jest.fn();
    render(
      <TableRow
        table={{ id: 't1', table_name: 'orders', dropped_in_git: true }}
        onSelect={() => {}}
        onAction={onAction}
        canEditTjdb
        canEditSchema={props.canEditSchema ?? true}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'orders actions' }));
    await screen.findByRole('menu');
    return onAction;
  };

  test('should say it was dropped in git', () => {
    renderRow({ dropped_in_git: true });

    expect(screen.getByText('Dropped in git')).toBeInTheDocument();
  });

  test('should offer no schema actions', async () => {
    await openMenu();

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Export data as CSV',
      'Delete table',
    ]);
  });

  test('should still delete outside development', async () => {
    const onAction = await openMenu({ canEditSchema: false });

    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete table' }));

    expect(onAction).toHaveBeenCalledWith('delete', expect.objectContaining({ id: 't1' }));
  });
});

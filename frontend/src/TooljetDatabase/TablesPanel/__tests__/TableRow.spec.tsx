// One row of the tables panel. The sync dot replaces the table icon at the start of the row.
import React from 'react';
import { render, screen } from '@testing-library/react';
import { TableRow } from '../TableRow';
import type { TjdbTable } from '../../TooljetDatabaseContext';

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

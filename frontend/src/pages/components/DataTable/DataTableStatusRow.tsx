import React from 'react';
import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { DOCKED_EDGE_SHADOW_CLASS, GUTTER_CLASS, OFFSET_DOCKED_COLUMN_CLASS } from './constants';
import { useDataTableContext } from './DataTableContext';

interface DataTableStatusRowProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Content of the first (Name) cell, docked like the name cell of a data row. */
  dockedContent: ReactNode;
  dockedCellClassName?: string;
  dockedCellProps?: HTMLAttributes<HTMLDivElement>;
  /** Cells for the remaining columns; they scroll sideways with the table. */
  cells?: ReactNode;
}

/**
 * Row frame for a folder's loading / empty / error states. It has the layout of a data row (selection gutter, column
 * grid, docked Name cell with its edge shadow), so every non-data state docks the same way as the rows around it.
 * Uses the transform-based dock because these rows can sit inside a folder's own scroll box, where `sticky` fails.
 */
export default function DataTableStatusRow({
  dockedContent,
  dockedCellClassName,
  dockedCellProps,
  cells,
  className,
  ...rowProps
}: DataTableStatusRowProps) {
  const { gridTemplateColumns } = useDataTableContext();

  return (
    <div role="row" className={cn('tw--ml-[70px] tw-flex tw-h-7 tw-items-center', className)} {...rowProps}>
      <div className={cn(GUTTER_CLASS, 'tw-h-full')} />
      <div className="tw-grid tw-h-full tw-flex-1 tw-items-center tw-pr-2" style={{ gridTemplateColumns }}>
        <div
          role="gridcell"
          {...dockedCellProps}
          className={cn(
            OFFSET_DOCKED_COLUMN_CLASS,
            DOCKED_EDGE_SHADOW_CLASS,
            'tw-flex tw-h-full tw-items-center',
            dockedCellClassName
          )}
        >
          {dockedContent}
        </div>
        {cells}
      </div>
    </div>
  );
}

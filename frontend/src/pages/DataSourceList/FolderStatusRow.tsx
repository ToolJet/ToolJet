import React from 'react';
import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import { Skeleton } from '@/components/ui/Rocket/Skeleton/Skeleton';
import { Spinner } from '@/components/ui/Rocket/Spinner/Spinner';
import { INFO_SKELETON_WIDTHS, SKELETON_BAR_CLASS } from '@/pages/AppsDashboard/ItemsList/FolderStatusRow';
import { useDataTableContext } from '@/pages/components/DataTable/DataTableContext';
import DataTableStatusRow from '@/pages/components/DataTable/DataTableStatusRow';

// The data source table has one info column fewer than the apps table, so it takes the first three bar widths.
const INFO_COLUMN_SKELETON_WIDTHS = INFO_SKELETON_WIDTHS.slice(0, 3);

// Placeholder for a folder's first page, in the layout of a data row.
export function FolderSkeletonRow() {
  return (
    <DataTableStatusRow
      aria-hidden
      className="tw-h-10"
      dockedCellClassName="tw-gap-2 tw-pl-[52px]"
      dockedContent={
        <>
          <Skeleton className={cn(SKELETON_BAR_CLASS, 'tw-w-3.5')} />
          <Skeleton className={cn(SKELETON_BAR_CLASS, 'tw-w-[280px]')} />
        </>
      }
      cells={INFO_COLUMN_SKELETON_WIDTHS.map((widthClass) => (
        <Skeleton key={widthClass} className={cn(SKELETON_BAR_CLASS, widthClass)} />
      ))}
    />
  );
}

export type FolderStatusVariant = 'loading' | 'empty' | 'error';

const MESSAGES: Record<FolderStatusVariant, string> = {
  loading: 'Loading..',
  empty: 'No data sources in this folder',
  error: "Couldn't load data sources.",
};

interface FolderStatusRowProps {
  variant: FolderStatusVariant;
  onRetry?: () => void;
  /** Position the row when it sits inside a virtualized list. */
  className?: string;
  style?: CSSProperties;
}

// One full-width row for a folder's loading / empty / error state.
export default function FolderStatusRow({ variant, onRetry, className, style }: FolderStatusRowProps) {
  const { columnCount } = useDataTableContext();

  return (
    <DataTableStatusRow
      className={className}
      style={style}
      data-cy={`folder-${variant}-row`}
      dockedCellProps={{ 'aria-colspan': columnCount, 'aria-live': 'polite' }}
      dockedCellClassName={cn(
        'tw-gap-1.5 tw-pl-[58px]',
        variant === 'loading'
          ? 'tw-font-title-default tw-text-text-accent'
          : 'tw-font-body-default tw-text-text-placeholder tw-italic'
      )}
      dockedContent={
        <>
          {variant === 'loading' && <Spinner aria-hidden className="tw-size-3.5 tw-text-icon-accent" />}
          {MESSAGES[variant]}
          {variant === 'error' && (
            <Button variant="ghostBrand" size="small" onClick={onRetry} data-cy="folder-retry-button">
              Retry
            </Button>
          )}
        </>
      }
    />
  );
}

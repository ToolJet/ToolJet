import React from 'react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import { Skeleton } from '@/components/ui/Rocket/Skeleton/Skeleton';
import { Spinner } from '@/components/ui/Rocket/Spinner/Spinner';
import { appTypeToDisplayNameMapping } from '@/pages/AppsDashboard/helper';
import DataTableStatusRow from '@/pages/components/DataTable/DataTableStatusRow';
import { useDataTableContext } from '@/pages/components/DataTable/DataTableContext';

export const SKELETON_BAR_CLASS = 'tw-h-3.5 tw-rounded tw-bg-interactive-default';
// Figma 1407-52207 varies the bar widths per info column so the placeholder doesn't look tiled.
export const INFO_SKELETON_WIDTHS = ['tw-w-[105px]', 'tw-w-[110px]', 'tw-w-[63px]', 'tw-w-[106px]'];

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
      cells={INFO_SKELETON_WIDTHS.map((widthClass) => (
        <Skeleton key={widthClass} className={cn(SKELETON_BAR_CLASS, widthClass)} />
      ))}
    />
  );
}

// The noun follows the dashboard: apps, modules or workflows.
const getMessage = (variant, appType) => {
  const noun = `${appTypeToDisplayNameMapping[appType]}s`;
  return { loading: 'Loading..', empty: `No ${noun} in this folder`, error: `Couldn't load ${noun}.` }[variant];
};

// One full-width row for a folder's loading / empty / error state; `className`/`style` position it when virtualized.
export function FolderStatusRow({ variant, appType, onRetry, className, style }) {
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
          {getMessage(variant, appType)}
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

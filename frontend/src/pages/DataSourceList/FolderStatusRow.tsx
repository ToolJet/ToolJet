import React from 'react';
import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import { Spinner } from '@/components/ui/Rocket/Spinner/Spinner';
import { useDataTableContext } from '@/pages/components/DataTable/DataTableContext';
import DataTableStatusRow from '@/pages/components/DataTable/DataTableStatusRow';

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
            <Button variant="ghostBrand" size="small" onClick={onRetry}>
              Retry
            </Button>
          )}
        </>
      }
    />
  );
}

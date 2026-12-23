import React from 'react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** Class overrides per part. Each one is merged over that part's default, so a conflicting utility wins. */
export interface HoverActionCardClasses {
  root?: string;
  /** The row holding `icon` and `headerEnd`. */
  header?: string;
  /** The wrapper around `icon`. */
  icon?: string;
  /** The wrapper around `headerEnd`. */
  headerEnd?: string;
  /** The wrapper around the title and description. */
  text?: string;
  title?: string;
  description?: string;
  /** The wrapper around `hoverContent`. */
  hoverContent?: string;
}

export interface HoverActionCardProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  /** Sits at the end of the header row, opposite `icon`, e.g. a status pill. Hidden with the icon on hover. */
  headerEnd?: ReactNode;
  /** Sits right after the title on the same line, e.g. a "Legacy" tag. The title truncates first. */
  titleEnd?: ReactNode;
  /** Revealed bottom-right on hover or keyboard focus, in place of the icon. Omit for a static card. */
  hoverContent?: ReactNode;
  classes?: HoverActionCardClasses;
  /** `li` for use inside a list, `div` otherwise. */
  as?: 'li' | 'div';
  'data-cy'?: string;
}

export default function HoverActionCard({
  icon,
  title,
  description,
  headerEnd,
  titleEnd,
  hoverContent,
  classes,
  as: Root = 'li',
  'data-cy': dataCy,
}: HoverActionCardProps) {
  return (
    <Root
      data-cy={dataCy}
      className={cn(
        'tw-group tw-relative tw-m-0 tw-flex tw-h-[8.75rem] tw-min-w-0 tw-flex-col tw-gap-2 tw-overflow-hidden tw-rounded-lg tw-p-4',
        'tw-border tw-border-solid tw-border-border-weak tw-bg-background-surface-layer-01 tw-shadow-elevation-100',
        'hover:tw-shadow-elevation-200 focus-within:tw-shadow-elevation-200',
        classes?.root
      )}
    >
      {(icon || headerEnd) && (
        // The whole row gives way to the hover content only when there is something to show instead.
        <div
          className={cn(
            'tw-flex tw-shrink-0 tw-items-center tw-justify-between tw-gap-2',
            hoverContent && 'group-hover:tw-hidden group-focus-within:tw-hidden',
            classes?.header
          )}
        >
          {icon && <span className={cn('tw-flex tw-size-4 tw-shrink-0', classes?.icon)}>{icon}</span>}

          {headerEnd && <div className={cn('tw-ml-auto', classes?.headerEnd)}>{headerEnd}</div>}
        </div>
      )}

      <div className={cn('tw-flex tw-min-w-0 tw-flex-col tw-gap-0.5', classes?.text)}>
        {titleEnd ? (
          <div className="tw-flex tw-min-w-0 tw-items-center tw-gap-2">
            <h3 className={cn('tw-m-0 tw-truncate tw-font-title-large tw-text-text-default', classes?.title)}>
              {title}
            </h3>
            {titleEnd}
          </div>
        ) : (
          <h3 className={cn('tw-m-0 tw-truncate tw-font-title-large tw-text-text-default', classes?.title)}>{title}</h3>
        )}

        {description && (
          <p
            className={cn('tw-m-0 tw-line-clamp-3 tw-font-body-default tw-text-text-placeholder', classes?.description)}
          >
            {description}
          </p>
        )}
      </div>

      {hoverContent && (
        <div
          className={cn(
            'tw-absolute tw-bottom-4 tw-right-4 tw-opacity-0 group-hover:tw-opacity-100 group-focus-within:tw-opacity-100',
            classes?.hoverContent
          )}
        >
          {hoverContent}
        </div>
      )}
    </Root>
  );
}

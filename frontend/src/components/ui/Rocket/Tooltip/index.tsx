import React, { type ReactElement, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from './Tooltip';

export interface TooltipProps {
  children: ReactElement;
  /** Nothing is shown when empty. */
  content?: ReactNode;
  classes?: { content?: string; trigger?: string };
  arrow?: boolean;
  /** Wraps the child so a disabled button can still trigger the tooltip. */
  isTooltipForInteractiveDisabledElement?: boolean;
  open?: boolean;
  /** Set on the tooltip bubble. */
  'data-cy'?: string;
}

export default function TooltipComp({
  children,
  classes,
  content,
  arrow = false,
  isTooltipForInteractiveDisabledElement = false,
  open,
  'data-cy': dataCy,
}: TooltipProps) {
  const darkMode = localStorage.getItem('darkMode') === 'true';

  if (content === undefined || content === null || content === '') {
    return children;
  }

  const triggerElement = isTooltipForInteractiveDisabledElement ? (
    <div className={cn('tw-inline-block tw-w-fit', classes?.trigger)}>{children}</div>
  ) : (
    children
  );

  return (
    <TooltipProvider>
      <Tooltip {...(open !== undefined && { open })}>
        <TooltipTrigger asChild>{triggerElement}</TooltipTrigger>

        <TooltipContent
          showArrow={arrow}
          className={cn(
            darkMode && 'dark-theme',
            // Size, padding and radius come from TooltipContent, so every tooltip shares one look.
            'tw-bg-background-inverse tw-text-text-inverse',
            classes?.content
          )}
          data-cy={dataCy}
        >
          {content}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

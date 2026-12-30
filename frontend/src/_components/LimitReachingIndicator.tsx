import React, { type ReactNode } from 'react';
import { Info } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import TooltipComp from '@/components/ui/Rocket/Tooltip';

interface LimitReachingIndicatorProps {
  current: number;
  total: number;
  /** Explains the limit on hover or focus; no tooltip when omitted. */
  tooltip?: ReactNode;
  /** The Upgrade button renders only when this is given. */
  onUpgrade?: () => void;
  upgradeLabel?: string;
  className?: string;
}

// Usage against a plan limit, e.g. "9/10 • Upgrade". Not tied to a resource, so apps, workspaces and others can use it.
export function LimitReachingIndicator({
  current,
  total,
  tooltip,
  onUpgrade,
  upgradeLabel = 'Upgrade',
  className,
}: LimitReachingIndicatorProps) {
  return (
    <TooltipComp arrow content={tooltip}>
      <div
        data-cy="limit-indicator"
        className={cn('tw-flex tw-items-center tw-gap-1 tw-font-body-default tw-text-text-placeholder', className)}
      >
        <p className="tw-m-0 tw-flex tw-items-center tw-gap-1" tabIndex={0}>
          <Info size={14} className="tw-text-icon-strong" aria-hidden />

          <span data-cy="limit-indicator-usage">
            {current}/{total}
          </span>
        </p>

        {onUpgrade && (
          <>
            <span aria-hidden>•</span>

            <Button
              variant="ghostBrand"
              className="tw-p-0 tw-h-auto"
              onClick={onUpgrade}
              data-cy="limit-indicator-upgrade-button"
            >
              {upgradeLabel}
            </Button>
          </>
        )}
      </div>
    </TooltipComp>
  );
}

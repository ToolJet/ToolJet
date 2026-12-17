import React, { forwardRef } from 'react';
import PropTypes from 'prop-types';
import { cn } from '@/lib/utils';
import {
  Tooltip as ShadcnTooltip,
  TooltipTrigger as ShadcnTooltipTrigger,
  TooltipProvider as ShadcnTooltipProvider,
} from '@/components/ui/Rocket/shadcn/tooltip';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';

// ── Re-exports (no visual tokens to override) ────────────────────────────
const TooltipProvider = ShadcnTooltipProvider;
const Tooltip = ShadcnTooltip;
const TooltipTrigger = ShadcnTooltipTrigger;

// ── TooltipContent ───────────────────────────────────────────────────────
const tooltipContentClasses = [
  // No overflow-hidden: it clips the arrow while the content animates in, so the arrow showed up after the box.
  'tw-z-50 tw-rounded-lg',
  'tw-bg-background-inverse tw-text-text-on-solid',
  'tw-px-3 tw-py-2.5 tw-text-xs tw-font-medium tw-leading-[18px]',
  'tw-shadow-[shadow:var(--elevation-300-box-shadow)]',
  // Grows out of the trigger (Radix publishes the origin), from a subtler 0.97 than a menu.
  'tw-origin-[var(--radix-tooltip-content-transform-origin)]',
  'tw-animate-in tw-fade-in-0 tw-zoom-in-[0.97]',
  'data-[state=closed]:tw-animate-out data-[state=closed]:tw-fade-out-0 data-[state=closed]:tw-zoom-out-[0.97]',
  'data-[state=closed]:tw-duration-100 data-[state=closed]:tw-ease-out',
  'data-[side=bottom]:tw-slide-in-from-top-2',
  'data-[side=left]:tw-slide-in-from-right-2',
  'data-[side=right]:tw-slide-in-from-left-2',
  'data-[side=top]:tw-slide-in-from-bottom-2',
].join(' ');

const TooltipContent = forwardRef(function TooltipContent(
  { className, sideOffset = 4, children, showArrow = true, ...props },
  ref
) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        className={cn(tooltipContentClasses, className)}
        {...props}
      >
        {children}
        {showArrow && <TooltipArrow />}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
});
TooltipContent.displayName = 'TooltipContent';

TooltipContent.propTypes = {
  className: PropTypes.string,
  sideOffset: PropTypes.number,
  showArrow: PropTypes.bool,
  children: PropTypes.node,
};

// ── TooltipArrow ─────────────────────────────────────────────────────────
const TooltipArrow = forwardRef(function TooltipArrow({ className, ...props }, ref) {
  return (
    <TooltipPrimitive.Arrow ref={ref} className={cn('tw-fill-[var(--background-inverse)]', className)} {...props} />
  );
});
TooltipArrow.displayName = 'TooltipArrow';

TooltipArrow.propTypes = {
  className: PropTypes.string,
};

// ── Exports ──────────────────────────────────────────────────────────────
export { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent, TooltipArrow, tooltipContentClasses };

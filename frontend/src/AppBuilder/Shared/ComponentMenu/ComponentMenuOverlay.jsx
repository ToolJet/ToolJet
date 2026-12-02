import React, { useEffect, useRef } from 'react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from '@/components/ui/Rocket/DropdownMenu/DropdownMenu';

export default function ComponentMenuOverlay({
  position,
  onClose,
  darkMode,
  children,
  trigger,
  open = true,
  onOpenChange,
}) {
  const root = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outsideScroll = (event) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) onClose();
    };
    window.addEventListener('scroll', outsideScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('scroll', outsideScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose, open]);
  return (
    <DropdownMenu
      key={position ? `${position.x},${position.y}` : undefined}
      open={open}
      modal={false}
      onOpenChange={onOpenChange || ((next) => !next && onClose())}
    >
      <DropdownMenuTrigger asChild>
        {trigger || (
          <span
            aria-hidden="true"
            style={{ position: 'fixed', left: position.x, top: position.y, width: 1, height: 1, pointerEvents: 'none' }}
          />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={root}
        align={position ? 'start' : 'end'}
        sideOffset={4}
        collisionPadding={8}
        className={`tw-z-[1100] ${darkMode ? 'dark-theme theme-dark' : ''}`}
        aria-label="Component options"
        data-cy="component-context-menu"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          root.current?.querySelector('[role=menuitem]:not([data-disabled])')?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (position) event.preventDefault();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Tab') onClose();
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

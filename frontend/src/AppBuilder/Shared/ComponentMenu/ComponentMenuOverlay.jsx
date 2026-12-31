import React, { useEffect, useRef } from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import './inspectorComponentMenu.scss';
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
  const dismissOnMouseUp = useRef(false);
  // Keep the Inspector's existing popover shell without Rocket surface/shadow
  // utilities competing with it. Both entries retain the same Radix lifecycle.
  const Content = position ? DropdownMenuContent : DropdownMenuPrimitive.Content;
  const Portal = position ? React.Fragment : DropdownMenuPrimitive.Portal;
  useEffect(() => {
    if (!open) return;
    const outsideScroll = (event) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) onClose();
    };
    window.addEventListener('scroll', outsideScroll, true);
    window.addEventListener('resize', onClose);
    const finishCanvasDismiss = () => {
      if (dismissOnMouseUp.current) {
        dismissOnMouseUp.current = false;
        onClose();
      }
    };
    // Canvas deselection runs on mouseup. Keep the semantic popup marker mounted
    // until that event has bubbled through the canvas, including a held click.
    window.addEventListener('mouseup', finishCanvasDismiss);
    window.addEventListener('pointercancel', finishCanvasDismiss);
    return () => {
      window.removeEventListener('scroll', outsideScroll, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('mouseup', finishCanvasDismiss);
      window.removeEventListener('pointercancel', finishCanvasDismiss);
      dismissOnMouseUp.current = false;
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
      <Portal>
        <Content
          ref={root}
          align={position ? 'start' : 'end'}
          sideOffset={4}
          collisionPadding={8}
          className={`component-options-menu tw-z-[1100] ${position ? '' : 'popover inspector-component-options'} ${darkMode ? 'dark-theme theme-dark' : ''}`}
          data-inspector-popover={position ? undefined : ''}
          aria-label="Component options"
          data-cy="component-context-menu"
          onPointerDownOutside={(event) => {
            if (
              !position &&
              event.detail.originalEvent.target?.matches?.(
                '#rm-container, #real-canvas, #modal, #app-canvas-container, .canvas-content'
              )
            ) {
              event.preventDefault();
              dismissOnMouseUp.current = true;
            }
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
        </Content>
      </Portal>
    </DropdownMenu>
  );
}

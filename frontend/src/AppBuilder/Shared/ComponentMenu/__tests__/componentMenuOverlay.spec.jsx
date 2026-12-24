import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ComponentMenuOverlay from '../ComponentMenuOverlay';
import { DropdownMenuItem } from '@/components/ui/Rocket/DropdownMenu/DropdownMenu';

const Menu = ({ darkMode = false, inspector = false }) => {
  const [open, setOpen] = useState(true);
  return (
    open && (
      <ComponentMenuOverlay
        position={inspector ? undefined : { x: 20, y: 30 }}
        trigger={inspector ? <button>Options</button> : undefined}
        onClose={() => setOpen(false)}
        darkMode={darkMode}
      >
        <DropdownMenuItem>Action</DropdownMenuItem>
      </ComponentMenuOverlay>
    )
  );
};

// Break this catches: scrolling within the menu dismisses it, or outside interaction leaves it open.
test.each(['outside', 'Escape', 'Tab', 'scroll', 'resize'])('CONTEXT-07 dismisses on %s', async (action) => {
  const user = userEvent.setup();
  render(<Menu />);
  const item = screen.getByRole('menuitem', { name: 'Action' });
  fireEvent.scroll(item);
  expect(item).toBeVisible();
  if (action === 'outside') await user.click(document.body);
  else if (action === 'scroll') fireEvent.scroll(window);
  else if (action === 'resize') fireEvent.resize(window);
  else await user.keyboard(`{${action}}`);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

// Break this catches: a body portal loses the editor's dark theme or renders below the sidebar.
test('CONTEXT-10 the shared Rocket menu carries the editor theme and overlay layer', () => {
  render(<Menu darkMode />);
  const menu = screen.getByRole('menu');
  expect(menu).toHaveClass('dark-theme', 'theme-dark', 'tw-z-[1100]', 'tw-bg-background-surface-layer-01');
  expect(menu).toHaveClass('tw-shadow-elevation-300');
});

// Break this catches: Inspector appearance leaks onto canvas or disappears from the right-side entry.
test.each([false, true])('CONTEXT-15 inspector=%s scopes appearance and dismissal marker', (inspector) => {
  render(<Menu inspector={inspector} />);
  const menu = screen.getByRole('menu');
  expect(menu.classList.contains('inspector-component-options')).toBe(inspector);
  expect(menu.hasAttribute('data-inspector-popover')).toBe(inspector);
});

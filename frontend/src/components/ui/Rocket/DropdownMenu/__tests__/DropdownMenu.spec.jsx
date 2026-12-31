import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Copy } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '../DropdownMenu';

// Break this catches: the optional icon is swallowed or replaces the action's accessible label.
test('menu items show optional decorative icons and retain text-only actions', async () => {
  const select = jest.fn();
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuContent>
        <DropdownMenuItem icon={<Copy data-testid="copy-icon" />} onSelect={select}>
          Copy
        </DropdownMenuItem>
        <DropdownMenuItem>Text only</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const item = screen.getByRole('menuitem', { name: 'Copy' });
  expect(item).toContainElement(screen.getByTestId('copy-icon'));
  expect(screen.getByTestId('copy-icon').parentElement).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('menuitem', { name: 'Text only' })).toBeVisible();
  await userEvent.click(item);
  expect(select).toHaveBeenCalledTimes(1);
});

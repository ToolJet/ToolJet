import React from 'react';
import { screen } from '@testing-library/react';
import { BaseLeftSidebar } from '@/AppBuilder/LeftSidebar/LeftSidebar';
import useStore from '@/AppBuilder/_stores/store';
import { render } from '@/test/test-utils';

test('the Code search button renders without a Beta badge', () => {
  useStore.getState().setCurrentMode('edit', 'canvas');

  render(<BaseLeftSidebar />);

  const codeSearch = screen.getByRole('button', { name: 'Code search' });
  expect(codeSearch).not.toHaveTextContent(/beta/i);
});

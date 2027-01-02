import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

import AddNewDataSourceButton from '../AddNewDataSourceButton';

jest.mock('@/_helpers/global-datasources', () => ({ canCreateDataSource: () => true }));
jest.mock('@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked', () => ({
  useIsWorkspaceBranchLocked: () => ({ isGitSyncLicenseLocked: false }),
}));
jest.mock('../SelectDataSourceDialog', () => ({ onCreated }) => (
  <button onClick={() => onCreated({ id: 'new-1' })}>finish create</button>
));

test('creating a data source drops the cached list, so going back does not show the old one', async () => {
  const client = new QueryClient();
  client.setQueryData(['dataSourcesV2', {}], { items: [] });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AddNewDataSourceButton />
      </MemoryRouter>
    </QueryClientProvider>
  );

  await userEvent.click(screen.getByRole('button', { name: 'finish create' }));

  expect(client.getQueryData(['dataSourcesV2', {}])).toBeUndefined();
});

import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { pluginsService } from '@/_services/plugins.service';

import DataSourceIcon from '../DataSourceIcon';

jest.mock('@/_services/plugins.service', () => ({ pluginsService: { findAll: jest.fn() } }));
// Echoes its arguments so the spec can see which icon the rule picked.
jest.mock('@/_helpers/appUtils', () => ({
  getSvgIcon: (key, height, width, iconFile) => (
    <span data-testid="icon" data-key={key} data-size={`${height}x${width}`} data-file={iconFile ?? ''} />
  ),
}));

const renderIcon = (props) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DataSourceIcon size={12} {...props} />
    </QueryClientProvider>
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  pluginsService.findAll.mockResolvedValue({
    data: [
      { id: 'p-1', name: 'Acme', kind: 'acme', iconFile: { data: 'BASE64SVG' } },
      { id: 'p-2', name: 'NoLogo', kind: 'nologo' },
    ],
  });
});

describe('DataSourceIcon', () => {
  test('uses the built-in icon for the lower-cased kind, without loading plugins', () => {
    renderIcon({ kind: 'PostgreSQL', pluginId: null });

    expect(screen.getByTestId('icon')).toHaveAttribute('data-key', 'postgresql');
    expect(screen.getByTestId('icon')).toHaveAttribute('data-size', '12x12');
    expect(screen.getByTestId('icon')).toHaveAttribute('data-file', '');
    expect(pluginsService.findAll).not.toHaveBeenCalled();
  });

  test('shows the ToolJet logo for the sample data source, whatever kind it is built on', () => {
    const { container } = renderIcon({ kind: 'postgresql', isSample: true });

    expect(screen.queryByTestId('icon')).toBeNull();
    expect(container.querySelector('img')).toHaveAttribute('src', 'assets/images/tj-logo.svg');
    expect(pluginsService.findAll).not.toHaveBeenCalled();
  });

  test('uses a logo the caller already has, without loading plugins', () => {
    renderIcon({ kind: 'acme', pluginId: 'p-1', iconData: 'GIVEN' });

    expect(screen.getByTestId('icon')).toHaveAttribute('data-file', 'GIVEN');
    expect(pluginsService.findAll).not.toHaveBeenCalled();
  });

  test('renders an empty key when the kind is unknown', () => {
    renderIcon({ kind: undefined });

    expect(screen.getByTestId('icon')).toHaveAttribute('data-key', '');
  });

  test("shows an installed plugin's uploaded logo once the plugins load", async () => {
    renderIcon({ kind: 'acme', pluginId: 'p-1' });

    expect(await screen.findByTestId('icon')).toBeInTheDocument();
    await screen.findByTestId('icon');
    await expect(screen.findByTestId('icon')).resolves.toHaveAttribute('data-file', 'BASE64SVG');
  });

  test('falls back to the kind icon for a plugin without a logo', async () => {
    renderIcon({ kind: 'nologo', pluginId: 'p-2' });

    await expect(screen.findByTestId('icon')).resolves.toHaveAttribute('data-key', 'nologo');
    expect(screen.getByTestId('icon')).toHaveAttribute('data-file', '');
  });
});

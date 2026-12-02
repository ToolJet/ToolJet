import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import DataSourceDetailHeader from '../components/DataSourceDetailHeader';

jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ isInitialized: false }),
}));
jest.mock('@/modules/dataSources/components/DataSourceManager/TestConnection', () => ({ TestConnection: () => null }));

const baseContext = {
  dataSourceId: 'ds-1',
  icon: <span data-testid="icon" />,
  name: 'graphql',
  isDummy: false,
  dummyMessage: '',
  isNameDisabled: false,
  onNameChange: jest.fn(),
  description: 'Query a GraphQL endpoint.',
  docLink: 'https://docs.example.com',
  isSampleDb: false,
  onCreateSampleApp: null,
  isCreatingSampleApp: false,
  environments: [],
  currentEnvironment: null,
  onEnvironmentChange: jest.fn(),
  testConnectionProps: null,
  onSave: null,
  isSaving: false,
  isSaveDisabled: false,
};

const renderHeader = (overrides = {}) =>
  render(
    <DataSourceDetailHeader
      context={{ ...baseContext, ...overrides }}
      onBack={jest.fn()}
      onActionsSlotChange={jest.fn()}
    />
  );

describe('DataSourceDetailHeader name field', () => {
  it('is editable and reports changes when the name is enabled', () => {
    const onNameChange = jest.fn();
    renderHeader({ onNameChange });

    const input = screen.getByLabelText('Data source name');
    expect(input).not.toBeDisabled();
    fireEvent.change(input, { target: { value: 'renamed' } });
    expect(onNameChange).toHaveBeenCalledWith('renamed');
    // The pen icon is the edit affordance.
    expect(input.closest('label').querySelector('svg')).not.toBeNull();
  });

  it('is read-only with no edit affordance or hover/focus box when the name is disabled', () => {
    renderHeader({ isNameDisabled: true });

    const input = screen.getByLabelText('Data source name');
    expect(input).toBeDisabled();
    const label = input.closest('label');
    expect(label.querySelector('svg')).toBeNull();
    expect(label.className).not.toMatch(/hover:/);
    expect(label.className).not.toMatch(/focus-within:/);
  });
});

describe('DataSourceDetailHeader sample data source', () => {
  it('hides the setup-guide helper text and shows the create-sample-app action', () => {
    const onCreateSampleApp = jest.fn();
    renderHeader({ isSampleDb: true, isNameDisabled: true, onCreateSampleApp });

    expect(screen.queryByText(/Query a GraphQL endpoint/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Read the setup guide.' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create sample application' }));
    expect(onCreateSampleApp).toHaveBeenCalled();
  });

  it("shows the data source's own description with the setup guide link for other data sources", () => {
    renderHeader();
    expect(screen.getByText(/Query a GraphQL endpoint\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read the setup guide.' })).toHaveAttribute(
      'href',
      'https://docs.example.com'
    );
  });

  it('shows only the setup guide link when the manifest has no description', () => {
    renderHeader({ description: undefined });
    expect(screen.queryByText(/Query a GraphQL endpoint/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Read the setup guide.' })).toBeInTheDocument();
  });
});

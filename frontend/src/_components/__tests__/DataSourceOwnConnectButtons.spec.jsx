import React from 'react';
import { render, screen, within } from '@testing-library/react';

import { DataSourcePageActionsContext } from '@/modules/dataSources/components/DataSourceManager/DataSourcePageActionsContext';
import Slack from '../Slack';
import Zendesk from '../Zendesk';
import Googlesheets from '../Googlesheets';

jest.mock('@/_services', () => ({
  datasourceService: { fetchOauth2BaseUrl: jest.fn() },
  authenticationService: { currentSessionValue: { current_organization_id: 'org-1' } },
}));
jest.mock('@white-label/whiteLabelling', () => ({ retrieveWhiteLabelText: () => Promise.resolve('ToolJet') }));
jest.mock('@/_helpers/routes', () => ({ getHostURL: () => 'http://localhost:8082' }));
jest.mock('@/_stores/appDataStore', () => ({ useAppDataStore: () => ({ tooljetVersion: '' }) }));
jest.mock('@/_helpers', () => ({ canDeleteDataSource: () => true, canUpdateDataSource: () => true }));

const baseProps = {
  optionchanged: jest.fn(() => Promise.resolve()),
  createDataSource: jest.fn(),
  options: { authentication_type: { value: 'oauth2' } },
  isSaving: false,
  isDisabled: false,
  selectedDataSource: { id: 'ds-1', kind: 'googlesheets' },
  currentAppEnvironmentId: 'env-1',
};

const CASES = [
  ['Slack', Slack, /Connect to Slack/],
  ['Zendesk', Zendesk, /Reconnect to Zendesk/],
  ['Google Sheets', Googlesheets, /Reconnect\s+to Google Sheets/],
];

describe.each(CASES)('%s own connect button', (_name, Component, label) => {
  it('renders in the page actions slot when there is one', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const { container } = render(
      <DataSourcePageActionsContext.Provider value={slot}>
        <Component {...baseProps} />
      </DataSourcePageActionsContext.Provider>
    );

    expect(within(slot).getByRole('button', { name: label })).toBeInTheDocument();
    expect(within(container).queryByRole('button', { name: label })).not.toBeInTheDocument();
    slot.remove();
  });

  it('keeps the in-form button when there is no slot (modal)', () => {
    const { container } = render(<Component {...baseProps} />);

    expect(within(container).getByRole('button', { name: label })).toBeInTheDocument();
  });
});

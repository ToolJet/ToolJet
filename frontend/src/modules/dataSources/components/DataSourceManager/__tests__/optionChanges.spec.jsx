import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { DataSourceManagerComponent } from '../DataSourceManager';

let mockForm;

jest.mock('@/_services', () => ({
  globalDatasourceService: { create: jest.fn(), save: jest.fn() },
  datasourceService: {},
  pluginsService: { findAll: () => Promise.resolve({ data: [] }) },
  libraryAppService: {},
  authenticationService: { currentSessionValue: {} },
}));
jest.mock('@/_helpers', () => ({ canUpdateDataSource: () => true }));
jest.mock('@/_helpers/appUtils', () => ({ getSvgIcon: () => null }));
jest.mock('@/_components', () => ({
  ConfirmDialog: () => null,
  ToolTip: () => null,
}));
jest.mock('@/_stores/appVersionStore', () => ({
  useAppVersionStore: { getState: () => ({}) },
}));
jest.mock('@/_stores/dataSourcesStore', () => ({
  useDataSourcesStore: jest.fn(),
}));
jest.mock('@/_hooks/useGlobalDatasourceUnsavedChanges', () => () => ({}));
jest.mock('@/LicenseTooltip', () => ({ LicenseTooltip: () => null }));
jest.mock('../TestConnection', () => ({ TestConnection: () => null }));
jest.mock('../MultiEnvTabs', () => () => null);
jest.mock('../SampleDataSourceBody', () => () => null);
// Stands in for the plugin form and hands the test the same props the OAuth form gets.
jest.mock('@/modules/common/components/DataSourceComponents', () => ({
  DataSourceTypes: [{ kind: 'labsheets', options: {} }],
  SourceComponents: {},
  SourceComponent: (props) => {
    mockForm = props;
    return <div data-testid="form" />;
  },
}));
jest.mock('@/_hoc/withRouter', () => ({
  withRouter: (component) => component,
}));
jest.mock('react-i18next', () => ({
  withTranslation: () => (component) => component,
  useTranslation: () => ({ t: (_key, fallback) => fallback }),
}));
jest.mock('react-hot-toast', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1, enabled: true };
const SOURCE = {
  id: 'sheets-source',
  name: 'Sheets',
  kind: 'labsheets',
  scope: 'global',
  options: { client_id: { value: 'CLIENT-ID' } },
};

describe('Data source form: changing options', () => {
  it('keeps both options when two change in the same tick', async () => {
    render(
      <DataSourceManagerComponent
        scope="global"
        showDataSourceManagerModal
        environments={[DEVELOPMENT]}
        currentEnvironment={DEVELOPMENT}
        selectedDataSource={SOURCE}
        environmentLoading={false}
        hideModal={jest.fn()}
        dataSourcesChanged={jest.fn()}
        setGlobalDataSourceStatus={jest.fn()}
        handleActions={(action) => action()}
        environmentChanged={jest.fn()}
        t={(_key, fallback) => fallback}
      />
    );
    await screen.findByTestId('form');

    await act(async () => {
      mockForm.optionchanged('oauth2', true);
      mockForm.optionchanged('plugin_id', 'plugin-1');
    });

    expect(mockForm.options).toEqual({
      client_id: { value: 'CLIENT-ID' },
      oauth2: { value: true },
      plugin_id: { value: 'plugin-1' },
    });
  });
});

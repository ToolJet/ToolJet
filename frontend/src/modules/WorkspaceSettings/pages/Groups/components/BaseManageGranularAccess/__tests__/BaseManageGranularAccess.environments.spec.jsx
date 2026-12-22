import React from 'react';
import { render, screen, userEvent, configure, waitFor, within } from '@/test/test-utils';
import { appEnvironmentService, groupPermissionV2Service } from '@/_services';
import ManageGranularAccess from '../BaseManageGranularAccess';
import { getEnvironmentOptions, getEnvironmentPermissions } from '@/_ui/Modal/EnvironmentSelect';

configure({ testIdAttribute: 'data-cy' });

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

jest.mock('@/_services', () => ({
  groupPermissionV2Service: {
    fetchAddableApps: jest.fn(() => Promise.resolve([])),
    createGranularPermission: jest.fn(() => Promise.resolve()),
    fetchGranularPermissions: jest.fn(() =>
      Promise.resolve([
        {
          id: 'permission-1',
          name: 'Apps',
          type: 'app',
          isAll: true,
          appsGroupPermissions: {
            canEdit: true,
            canView: false,
            hideFromDashboard: false,
            canAccessDevelopment: true,
            canAccessStaging: false,
            canAccessProduction: true,
            canAccessReleased: true,
            groupApps: [],
          },
        },
      ])
    ),
  },
  appEnvironmentService: { getAllEnvironments: jest.fn() },
  authenticationService: { currentSessionValue: { admin: true } },
}));

jest.mock('@/modules/common/helpers/utils', () => ({
  ...jest.requireActual('@/modules/common/helpers/utils'),
  fetchEdition: () => 'ee',
  isWorkflowsFeatureEnabled: () => true,
}));

const LICENSED = { multiEnvironment: true, licenseStatus: { isExpired: false, isLicenseValid: true } };
const FREE = { multiEnvironment: false, licenseStatus: { isExpired: false, isLicenseValid: false } };
const EXPIRED = { multiEnvironment: false, licenseStatus: { isExpired: true, isLicenseValid: true } };

const serveEnvironments = ({ development = true, staging = true, production = true }) =>
  appEnvironmentService.getAllEnvironments.mockResolvedValue({
    environments: [
      { id: 'dev', name: 'development', priority: 1, is_default: false, enabled: development },
      { id: 'stg', name: 'staging', priority: 2, is_default: false, enabled: staging },
      { id: 'prod', name: 'production', priority: 3, is_default: true, enabled: production },
    ],
  });

const mount = (featureAccess) =>
  render(
    <ManageGranularAccess
      groupPermissionId="group-1"
      groupPermission={{ id: 'group-1', name: 'builder', type: 'default', isBuilderLevel: true }}
      resourcesOptions={['Apps']}
      isBasicPlan={featureAccess !== LICENSED}
      isFeatureEnabled={featureAccess === LICENSED}
      featureAccess={featureAccess}
    />
  );

describe('BaseManageGranularAccess environments', () => {
  afterEach(() => jest.clearAllMocks());

  test('shows the environment column on a licensed workspace', async () => {
    serveEnvironments({});
    mount(LICENSED);
    await screen.findByTestId('env-tag-dev');
    expect(screen.getByTestId('environment-header')).toBeInTheDocument();
  });

  test.each([
    ['free', FREE],
    ['expired', EXPIRED],
  ])('%s plan lists only Production and Released app', async (_, featureAccess) => {
    serveEnvironments({ development: false, staging: false });
    mount(featureAccess);
    await screen.findByTestId('env-tag-prod');
    expect(screen.getByTestId('environment-header')).toBeInTheDocument();
    expect(screen.getByTestId('env-tag-released')).toBeInTheDocument();
    expect(screen.queryByTestId('env-tag-dev')).not.toBeInTheDocument();
  });

  test.each([
    ['free', 'workflow', FREE, ['Production', 'Released workflow']],
    ['free', 'module', FREE, ['Production', 'Released module']],
    ['expired', 'workflow', EXPIRED, ['Production', 'Released workflow']],
    ['expired', 'module', EXPIRED, ['Production', 'Released module']],
    ['licensed', 'workflow', LICENSED, ['Development', 'Released workflow']],
    ['licensed', 'module', LICENSED, ['Development', 'Released module']],
    ['expired', 'data_source', EXPIRED, ['Production']],
    ['licensed', 'data_source', LICENSED, ['All environments']],
  ])('%s plan: %s row environment column', async (_, type, featureAccess, expected) => {
    serveEnvironments({});
    groupPermissionV2Service.fetchGranularPermissions.mockResolvedValueOnce([
      {
        id: `permission-${type}`,
        name: type,
        type,
        isAll: true,
        appsGroupPermissions: { groupApps: [], canAccessDevelopment: true, canAccessReleased: true },
      },
    ]);
    mount(featureAccess);
    await screen.findByText(expected[0]);
    const tags = screen.getAllByTestId(/^env-tag-/).map((el) => el.textContent);
    expect(tags).toEqual(expected);
  });

  test('licensed: greys out a permission for a disabled environment, with a tooltip', async () => {
    const user = userEvent.setup();
    serveEnvironments({ development: false, staging: false });
    mount(LICENSED);

    const devTag = await screen.findByTestId('env-tag-dev');
    expect(devTag).toHaveClass('environment-tag-disabled');
    expect(screen.getByTestId('env-tag-prod')).not.toHaveClass('environment-tag-disabled');

    await user.hover(devTag);
    expect(
      await screen.findByText('This permission is not applicable since the environment is disabled')
    ).toBeInTheDocument();
  });

  test('greys out the whole row only when every environment it grants is disabled', async () => {
    serveEnvironments({ development: false });
    const { unmount } = mount(LICENSED);
    expect(await screen.findByTestId('app-view-radio')).toBeEnabled();
    unmount();

    serveEnvironments({ development: false, production: false });
    mount(LICENSED);
    await screen.findByTestId('apps-granular-access');
    await waitFor(() => expect(screen.getByTestId('app-view-radio')).toBeDisabled());
    expect(screen.getByTestId('app-edit-radio')).toBeDisabled();
    expect(screen.getByTestId('app-hide-from-dashboard-radio')).toBeDisabled();
  });

  test('with one environment the environment select is read-only and lists only it', async () => {
    const user = userEvent.setup();
    serveEnvironments({ staging: false, production: false });
    mount(LICENSED);
    await screen.findByTestId('env-tag-dev');

    await user.click(screen.getByTestId('apps-granular-access'));

    const container = await screen.findByTestId('environment-selection-container');
    expect(container.querySelector('[aria-disabled="true"]')).toBeInTheDocument();
    expect(within(container).getByText('Development')).toBeInTheDocument();
    expect(within(container).queryByText('Production')).not.toBeInTheDocument();
    expect(within(container).queryByText('Released app')).not.toBeInTheDocument();
  });

  test('lists only enabled environments, plus Released app while Production is enabled', async () => {
    const user = userEvent.setup();
    serveEnvironments({ development: false, staging: false });
    mount(LICENSED);
    await screen.findByTestId('env-tag-dev');

    await user.click(screen.getByTestId('apps-granular-access'));

    const container = await screen.findByTestId('environment-selection-container');
    const combobox = within(container).getByRole('combobox');
    expect(container.querySelector('[aria-disabled="true"]')).not.toBeInTheDocument();
    await user.click(combobox);
    const options = screen.getAllByTestId(/^environment-check-/).map((el) => el.getAttribute('data-cy'));
    expect(options).toEqual([
      'environment-check-*',
      'environment-check-canAccessProduction',
      'environment-check-canAccessReleased',
    ]);
  });

  test('production-only workspace: a new data source Configure permission starts on Production and stays editable', async () => {
    const user = userEvent.setup();
    serveEnvironments({ development: false, staging: false });
    render(
      <ManageGranularAccess
        groupPermissionId="group-1"
        groupPermission={{ id: 'group-1', name: 'builder', type: 'default', isBuilderLevel: true }}
        resourcesOptions={['app', 'data_source']}
        isBasicPlan={false}
        isFeatureEnabled={true}
        featureAccess={LICENSED}
      />
    );
    await screen.findByTestId('env-tag-prod');

    await user.click(screen.getByTestId('add-permission-button'));
    await user.click(await screen.findByTestId('add-data_source-button'));
    await user.click(await screen.findByTestId('configure-permission-radio'));

    const container = await screen.findByTestId('environment-selection-container');
    expect(container.querySelector('[aria-disabled="true"]')).not.toBeInTheDocument();
    expect(within(container).getByText('Production')).toBeInTheDocument();
  });

  test('a new app folder permission saves the environments picked on it', async () => {
    const user = userEvent.setup();
    serveEnvironments({});
    render(
      <ManageGranularAccess
        groupPermissionId="group-1"
        groupPermission={{ id: 'group-1', name: 'builder', type: 'default', isBuilderLevel: true }}
        resourcesOptions={['app', 'folder']}
        isBasicPlan={false}
        isFeatureEnabled={true}
        featureAccess={LICENSED}
      />
    );
    await screen.findByTestId('env-tag-dev');

    await user.click(screen.getByTestId('add-permission-button'));
    await user.click(await screen.findByTestId('add-folder-button'));
    const container = await screen.findByTestId('environment-selection-container');
    expect(container.querySelector('[aria-disabled="true"]')).not.toBeInTheDocument();
    await user.type(screen.getByTestId('permission-name-input'), 'HR folders');
    await user.click(screen.getByTestId('confirm-button'));

    await waitFor(() => expect(groupPermissionV2Service.createGranularPermission).toHaveBeenCalled());
    expect(
      groupPermissionV2Service.createGranularPermission.mock.calls[0][1].createResourcePermissionObject
    ).toMatchObject({
      canViewApps: true,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: false,
      canAccessReleased: true,
    });
  });
});

describe('getEnvironmentPermissions', () => {
  test('keeps the stored flag of an environment that is not offered', () => {
    const options = getEnvironmentOptions([
      { name: 'development', priority: 1, is_default: false, enabled: false },
      { name: 'production', priority: 3, is_default: true, enabled: true },
    ]);
    const selected = options.filter((option) => option.value === 'canAccessProduction');

    expect(
      getEnvironmentPermissions(selected, options, { canAccessDevelopment: true, canAccessReleased: true })
    ).toEqual({
      canAccessDevelopment: true,
      canAccessStaging: false,
      canAccessProduction: true,
      canAccessReleased: false,
    });
  });
});

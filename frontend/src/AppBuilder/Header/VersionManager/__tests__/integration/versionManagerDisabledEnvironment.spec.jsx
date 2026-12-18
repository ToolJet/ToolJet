import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import config from 'config';
import { AppBuilderTestSession } from '@/test/app-builder';
import { authenticationService } from '@/_services';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import VersionManagerDropdown from '../../VersionManagerDropdown';

const API = config.apiUrl;
const production = {
  id: 'env-prod',
  name: 'production',
  priority: 3,
  isDefault: true,
  enabled: true,
  allowEdit: false,
};
const development = { id: 'env-dev', name: 'development', priority: 1, enabled: true, allowEdit: true };
const staging = { id: 'env-staging', name: 'staging', priority: 2, enabled: false, allowEdit: false };

const licensedTest = process.env.TOOLJET_EDITION === 'ce' ? it.skip : it;

licensedTest('hides versions from an environment disabled in paid workspace settings', async () => {
  const productionDraft = {
    id: 'production-draft',
    name: 'prod-draft',
    status: 'DRAFT',
    versionType: 'version',
    currentEnvironmentId: production.id,
    app: { id: 'app-1', user_id: 'user-1' },
  };
  const developmentSaved = {
    id: 'development-saved',
    name: 'dev-saved',
    status: 'PUBLISHED',
    versionType: 'version',
    currentEnvironmentId: development.id,
  };
  const productionSaved = {
    id: 'production-saved',
    name: 'prod-saved',
    status: 'PUBLISHED',
    versionType: 'version',
    currentEnvironmentId: production.id,
  };
  const stagingSaved = {
    id: 'staging-saved',
    name: 'staging-only-version',
    status: 'PUBLISHED',
    versionType: 'version',
    currentEnvironmentId: staging.id,
  };
  const environments = [development, staging, production];
  const sessionInfo = authenticationService.currentSessionValue;
  authenticationService.updateCurrentSession({
    ...sessionInfo,
    current_user: { ...sessionInfo?.current_user, id: 'user-1' },
    app_group_permissions: {
      is_all_editable: true,
      environment_access: { development: true, staging: true, production: true },
    },
  });

  const testSession = new AppBuilderTestSession({
    scenario: {
      surface: 'app-editor',
      capabilities: {
        network: [
          {
            url: `${API}/license/access`,
            json: {
              multiEnvironment: true,
              licenseStatus: { isLicenseValid: true, isExpired: false, licenseType: 'enterprise' },
            },
          },
          {
            url: `${API}/app-environments/init`,
            json: {
              environments,
              editorEnvironment: production,
              appVersionEnvironment: production,
              editorVersion: productionDraft,
            },
          },
          {
            url: `${API}/app-environments/${development.id}/versions`,
            json: { appVersions: [developmentSaved] },
          },
          {
            url: `${API}/app-environments/${production.id}/versions`,
            json: { appVersions: [productionDraft, productionSaved] },
          },
          {
            url: `${API}/app-environments/${staging.id}/versions`,
            json: { appVersions: [stagingSaved] },
          },
        ],
      },
    },
  });

  await testSession.store.act(
    'setApp',
    {
      appId: 'app-1',
      appName: 'Environment visibility',
      slug: 'environment-visibility',
      organizationId: 'org-1',
    },
    'canvas'
  );
  await testSession.store.act('updateFeatureAccess');
  await waitFor(() =>
    expect(testSession.store.read((state) => state.license.featureAccess?.multiEnvironment)).toBe(true)
  );
  await testSession.store.act('init', productionDraft.id);
  await testSession.store.act('setCurrentVersionId', productionDraft.id);
  await testSession.store.act('fetchDevelopmentVersions', 'app-1');
  testSession.render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <VersionManagerDropdown />
    </ModuleProvider>
  );

  const switcher = await screen.findByRole('button', { name: /prod-draft.*Production/i });
  await testSession.user.click(switcher);
  const list = await screen.findByRole('tooltip');
  expect(within(list).getByRole('button', { name: 'Development' })).toBeInTheDocument();
  expect(within(list).queryByRole('button', { name: 'Staging' })).not.toBeInTheDocument();
  expect(within(list).getByRole('button', { name: 'Production' })).toBeInTheDocument();
  expect(within(list).getByText('prod-saved')).toBeInTheDocument();
  expect(within(list).queryByText('staging-only-version')).not.toBeInTheDocument();

  await testSession.user.click(within(list).getByRole('button', { name: 'Create draft version' }));
  const modal = await screen.findByRole('dialog');
  await testSession.user.click(within(modal).getByRole('combobox'));
  const options = await screen.findAllByRole('option');
  expect(options.map((option) => option.textContent)).not.toContain('staging-only-version');
});

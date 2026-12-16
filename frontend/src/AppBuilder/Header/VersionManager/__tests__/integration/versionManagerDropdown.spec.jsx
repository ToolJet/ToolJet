/**
 * Editor header version dropdown: the version switcher button opens a popover listing the app's
 * versions, picking one switches the editor to it, and Escape or a click outside closes the list.
 * The environment tabs above the list exist only in the enterprise edition.
 */
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { act, screen, waitFor, within } from '@testing-library/react';
import { server } from '@/test/msw/server';
import { authenticationService } from '@/_services';
import useStore from '@/AppBuilder/_stores/store';
import VersionManagerDropdown from '@/AppBuilder/Header/VersionManager/VersionManagerDropdown';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render, userEvent } from '@/test/test-utils';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

const API = 'http://localhost:3000/api';
const controls = createAppBuilderControls();
const state = () => useStore.getState();

const development = {
  id: 'env-dev',
  name: 'development',
  priority: 1,
  enabled: true,
  allowEdit: true,
  appVersionsCount: 2,
};
const staging = { id: 'env-staging', name: 'staging', priority: 2, enabled: true, appVersionsCount: 1 };
const draft = { id: 'version-1', name: 'v1', status: 'DRAFT', versionType: 'version', currentEnvironmentId: 'env-dev' };
const saved = {
  id: 'version-2',
  name: 'v2',
  status: 'PUBLISHED',
  versionType: 'version',
  currentEnvironmentId: 'env-dev',
};

const session = authenticationService.currentSessionValue;
const eeTest = process.env.TOOLJET_EDITION === 'ce' ? test.skip : test;

let versionRequests;

const switcher = () => screen.getByRole('button', { name: /^v\d\s*Development$/ });
const versionList = () => screen.findByRole('tooltip');
const open = async (user) => {
  await user.click(switcher());
  return versionList();
};

beforeEach(async () => {
  controls.observers.install();
  versionRequests = [];
  server.use(
    http.get(`${API}/app-environments/init`, () =>
      HttpResponse.json({
        environments: [development, staging],
        editorEnvironment: development,
        appVersionEnvironment: development,
        editorVersion: draft,
      })
    ),
    http.get(`${API}/app-environments/env-dev/versions`, () => HttpResponse.json({ appVersions: [draft, saved] })),
    http.get(`${API}/app-environments/env-staging/versions`, () => HttpResponse.json({ appVersions: [saved] })),
    http.get(`${API}/v2/apps/app-1/versions/:versionId`, ({ params }) => {
      versionRequests.push(params.versionId);
      return HttpResponse.json({ editing_version: [draft, saved].find((version) => version.id === params.versionId) });
    })
  );
  await act(async () => {
    state().setApp({ appId: 'app-1', appName: 'Orders', slug: 'orders' }, 'canvas');
    state().setCurrentVersionId('version-1');
    await state().init('version-1');
  });
  render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <VersionManagerDropdown />
    </ModuleProvider>
  );
  await waitFor(() => expect(state().developmentVersions).toHaveLength(2));
});

afterEach(() => {
  controls.restore();
  authenticationService.updateCurrentSession(session);
});

test('the version switcher button names the version and environment being edited', () => {
  expect(switcher()).toHaveTextContent('v1');
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

test('clicking the version switcher button lists the versions of the app', async () => {
  const list = await open(userEvent.setup());

  expect(await within(list).findByText('v2')).toBeInTheDocument();
  expect(within(list).getByText('v1')).toBeInTheDocument();
  expect(within(list).getByRole('button', { name: 'Create draft version' })).toBeInTheDocument();
});

test('Create draft version is not offered when no environment is editable', async () => {
  act(() => useStore.setState({ environments: [{ ...development, allowEdit: false }, staging] }));
  const list = await open(userEvent.setup());

  expect(await within(list).findByText('v2')).toBeInTheDocument();
  expect(within(list).queryByRole('button', { name: 'Create draft version' })).toBeNull();
});

test('picking another version switches the editor to it and closes the list', async () => {
  const user = userEvent.setup();
  const list = await open(user);

  await user.click(await within(list).findByText('v2'));

  await waitFor(() => expect(state().currentVersionId).toBe('version-2'));
  expect(versionRequests).toEqual(['version-2']);
  expect(state().selectedVersion).toMatchObject({ id: 'version-2', name: 'v2' });
  expect(switcher()).toHaveTextContent('v2');
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

test('picking the version already being edited closes the list without reloading it', async () => {
  const user = userEvent.setup();
  const list = await open(user);
  await within(list).findByText('v2');

  await user.click(within(list).getByText('v1'));

  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  expect(versionRequests).toEqual([]);
  expect(state().currentVersionId).toBe('version-1');
});

test('Escape closes the list', async () => {
  const user = userEvent.setup();
  await open(user);

  await user.keyboard('{Escape}');

  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
});

test('a click outside closes the list', async () => {
  const user = userEvent.setup();
  await open(user);

  await user.click(document.body);

  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
});

eeTest('picking another environment tab lists the versions of that environment', async () => {
  server.use(
    http.get(`${API}/license/access`, () =>
      HttpResponse.json({ multiEnvironment: true, licenseStatus: { isLicenseValid: true, isExpired: false } })
    )
  );
  act(() => {
    authenticationService.updateCurrentSession({
      ...session,
      app_group_permissions: { is_all_editable: true, environment_access: { development: true, staging: true } },
    });
    state().updateFeatureAccess();
  });
  await waitFor(() => expect(state().license.featureAccess?.multiEnvironment).toBe(true));
  const user = userEvent.setup();
  const list = await open(user);
  await within(list).findByText('v1');

  await user.click(within(list).getByRole('button', { name: 'Staging' }));

  await waitFor(() => expect(within(list).queryByText('v1')).not.toBeInTheDocument());
  expect(within(list).getByText('v2')).toBeInTheDocument();
  expect(state().selectedEnvironment).toMatchObject({ id: 'env-dev' });
});

describe('environment tabs follow the enabled environments', () => {
  const production = {
    id: 'env-prod',
    name: 'production',
    priority: 3,
    isDefault: true,
    enabled: true,
    appVersionsCount: 0,
  };
  const anySwitcher = () => screen.getByRole('button', { name: /^v\d/ });
  const tabs = (list) =>
    within(list)
      .queryAllByRole('button', { name: /^(Development|Staging|Production)$/ })
      .map((tab) => tab.textContent);

  async function reinit({ environments, editorEnvironment, editorVersion = draft, multiEnvironment }) {
    server.use(
      http.get(`${API}/license/access`, () =>
        HttpResponse.json({ multiEnvironment, licenseStatus: { isLicenseValid: true, isExpired: false } })
      ),
      http.get(`${API}/app-environments/init`, () =>
        HttpResponse.json({ environments, editorEnvironment, appVersionEnvironment: editorEnvironment, editorVersion })
      ),
      http.get(`${API}/app-environments/env-prod/versions`, () => HttpResponse.json({ appVersions: [] })),
      http.get(`${API}/v2/apps/app-1/versions/:versionId/promote/missing-tables`, () =>
        HttpResponse.json({ tables: [] })
      )
    );
    act(() => {
      authenticationService.updateCurrentSession({
        ...session,
        user_permissions: { ...session?.user_permissions, app_promote: true },
        app_group_permissions: {
          is_all_editable: true,
          environment_access: { development: true, staging: true, production: true },
        },
      });
      state().updateFeatureAccess();
    });
    await waitFor(() => expect(state().license.featureAccess?.multiEnvironment).toBe(multiEnvironment));
    await act(async () => {
      state().setCurrentVersionId(editorVersion.id);
      await state().init(editorVersion.id);
    });
  }

  eeTest('a licensed workspace with one enabled environment gets no tab strip', async () => {
    await reinit({
      environments: [development, { ...staging, enabled: false }, { ...production, enabled: false }],
      editorEnvironment: development,
      multiEnvironment: true,
    });
    const user = userEvent.setup();
    await user.click(anySwitcher());
    const list = await versionList();
    await within(list).findByText('v1');

    expect(tabs(list)).toEqual([]);
  });

  eeTest('an unlicensed workspace browses a locked environment without opening or acting on its versions', async () => {
    await reinit({
      environments: [{ ...development, enabled: false, allowEdit: false }, { ...staging, enabled: false }, production],
      editorEnvironment: production,
      multiEnvironment: false,
    });
    const user = userEvent.setup();
    await user.click(anySwitcher());
    const list = await versionList();

    expect(tabs(list)).toEqual(['Development', 'Staging', 'Production']);
    const developmentTab = within(list).getByRole('button', { name: 'Development' });
    expect(developmentTab).toBeEnabled();
    expect(developmentTab.querySelector('[data-cy="locked-environment-icon"]')).toBeInTheDocument();

    await user.click(developmentTab);
    await user.click(await within(list).findByText('v2'));

    expect(within(list).queryByRole('button', { name: /Save version|Promote|Release|options/ })).toBeNull();
    expect(versionRequests).toEqual([]);
    expect(state().selectedEnvironment).toMatchObject({ id: 'env-prod' });
  });

  eeTest(
    'a draft left in a locked environment is labelled with that environment, with Production reachable',
    async () => {
      await reinit({
        environments: [
          { ...development, enabled: false, allowEdit: false },
          { ...staging, enabled: false },
          { ...production, allowEdit: true },
        ],
        editorEnvironment: { ...production, allowEdit: true },
        editorVersion: { ...draft, currentEnvironmentId: 'env-staging' },
        multiEnvironment: false,
      });

      expect(anySwitcher()).toHaveTextContent('Staging');
      await userEvent.setup().click(anySwitcher());
      const list = await versionList();
      expect(within(list).getByRole('button', { name: 'Production' })).toBeEnabled();
    }
  );

  eeTest('git refresh is offered in the editable environment, wherever it sits', async () => {
    act(() => useWorkspaceBranchesStore.setState({ orgGitConfig: { is_git_sync_configured: true } }));
    try {
      await reinit({
        environments: [
          { ...development, enabled: false, allowEdit: false },
          { ...staging, enabled: false },
          { ...production, allowEdit: true },
        ],
        editorEnvironment: { ...production, allowEdit: true },
        editorVersion: { ...draft, currentEnvironmentId: 'env-prod' },
        multiEnvironment: false,
      });
      server.use(
        http.get(`${API}/app-environments/env-prod/versions`, () => HttpResponse.json({ appVersions: [draft] }))
      );
      await act(() => state().fetchDevelopmentVersions('app-1'));
      const user = userEvent.setup();
      await user.click(anySwitcher());
      const list = await versionList();

      expect(await within(list).findByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    } finally {
      act(() => useWorkspaceBranchesStore.setState({ orgGitConfig: null }));
    }
  });

  eeTest('promote skips a disabled environment and is hidden when no enabled environment follows', async () => {
    const promotable = (environments) => ({
      environments,
      editorEnvironment: development,
      editorVersion: saved,
      multiEnvironment: true,
    });
    const user = userEvent.setup();
    await reinit(promotable([development, { ...staging, enabled: false }, production]));
    await user.click(anySwitcher());
    let list = await versionList();
    await user.click(await within(list).findByRole('button', { name: 'Promote' }));
    await waitFor(() => expect(document.querySelector('[data-cy="target-env-name"]')).toHaveTextContent('Production'));

    await user.keyboard('{Escape}');
    await reinit(promotable([development, { ...staging, enabled: false }, { ...production, enabled: false }]));
    await user.click(anySwitcher());
    list = await versionList();
    await within(list).findByText('v2');
    expect(within(list).queryByRole('button', { name: 'Promote' })).toBeNull();
  });
});

const productionEnv = { id: 'env-prod', name: 'production', priority: 3, enabled: true, allowEdit: true };
const lockedVersions = [
  { ...saved, id: 'version-3', name: 'v3', currentEnvironmentId: 'env-staging' },
  { ...saved, id: 'version-4', name: 'v4', currentEnvironmentId: 'env-dev' },
];
const openDraftWithLockedVersions = async () => {
  const productionDraft = { ...draft, id: 'production-draft', currentEnvironmentId: 'env-prod' };
  authenticationService.updateCurrentSession({
    ...session,
    app_group_permissions: {
      is_all_editable: true,
      environment_access: { development: true, staging: true, production: true },
    },
  });
  server.use(
    http.get(`${API}/app-environments/init`, () =>
      HttpResponse.json({
        environments: [
          { ...development, enabled: false, allowEdit: false },
          { ...staging, enabled: false },
          productionEnv,
        ],
        editorEnvironment: productionEnv,
        appVersionEnvironment: productionEnv,
        editorVersion: productionDraft,
      })
    ),
    http.get(`${API}/app-environments/env-prod/versions`, () => HttpResponse.json({ appVersions: [productionDraft] })),
    http.get(`${API}/app-environments/env-dev/versions`, () =>
      HttpResponse.json({
        appVersions: [
          productionDraft,
          ...lockedVersions,
          { ...draft, id: 'version-5', name: 'v5', currentEnvironmentId: 'env-staging' },
        ],
      })
    )
  );
  await act(async () => {
    state().setCurrentVersionId(productionDraft.id);
    await state().init(productionDraft.id);
    await state().fetchDevelopmentVersions('app-1');
  });
};

test('every saved version in a locked environment is offered as a draft source', async () => {
  await openDraftWithLockedVersions();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /^v1/ }));
  await user.click(await within(await versionList()).findByRole('button', { name: /Create draft version/ }));

  const modal = await screen.findByRole('dialog');
  await user.click(within(modal).getByRole('combobox'));

  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['v3', 'v4']);
});

eeTest('a licensed workspace does not offer versions of a disabled environment', async () => {
  server.use(
    http.get(`${API}/license/access`, () =>
      HttpResponse.json({ multiEnvironment: true, licenseStatus: { isLicenseValid: true, isExpired: false } })
    )
  );
  act(() => state().updateFeatureAccess());
  await waitFor(() => expect(state().license.featureAccess?.multiEnvironment).toBe(true));
  await openDraftWithLockedVersions();
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: /^v1/ }));
  const list = await versionList();
  await within(list).findByText('v1');

  expect(within(list).queryByRole('button', { name: /Create draft version/ })).toBeNull();
});

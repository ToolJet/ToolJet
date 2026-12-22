/**
 * Behaviour the shared version lifecycle hook must keep for the workflow editor and the environment tabs.
 * The real store and services run; HTTP goes through MSW. Edition and the toast adapter are the only controlled parts.
 */
import '@/test/setupMsw';
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import config from 'config';
import { toast } from 'react-hot-toast';
import useStore from '@/AppBuilder/_stores/store';
import { authenticationService } from '@/_services';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { useAppVersionLifecycle } from '../../useAppVersionLifecycle';

jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.error = jest.fn();
  toast.success = jest.fn();
  return { __esModule: true, default: toast, toast };
});
jest.mock('@/modules/common/helpers/utils', () => ({
  ...jest.requireActual('@/modules/common/helpers/utils'),
  fetchEdition: () => 'ee',
}));

const API = config.apiUrl;
const dev = { id: 'env-dev', name: 'development', priority: 1, appVersionsCount: 2 };
const staging = { id: 'env-staging', name: 'staging', priority: 2, appVersionsCount: 1 };
const prod = { id: 'env-prod', name: 'production', priority: 3, appVersionsCount: 1 };
const devRow = { id: 'v-dev', name: 'v1', status: 'PUBLISHED', currentEnvironmentId: dev.id };

const wrapper = ({ children }) => <ModuleProvider moduleId="canvas">{children}</ModuleProvider>;
const seed = (overrides = {}) =>
  useStore.setState((s) => ({
    appId: 'app-1',
    environments: [dev, staging, prod],
    selectedEnvironment: dev,
    appVersionEnvironment: dev,
    selectedVersion: devRow,
    currentVersionId: devRow.id,
    developmentVersions: [devRow],
    versionsPromotedToEnvironment: [],
    fetchDevelopmentVersions: jest.fn(),
    license: { featureAccess: { multiEnvironment: true } },
    ...overrides,
  }));
const withModule = (id, app) =>
  useStore.setState((s) => ({
    appStore: { ...s.appStore, modules: { ...s.appStore.modules, [id]: { ...s.appStore.modules[id], app } } },
  }));

describe('useAppVersionLifecycle', () => {
  // the workflow editor has no ModuleProvider, so moduleId is 'canvas'; the workflow app lives under 'workflow'.
  it('ignores app permissions in a workflow app: a Development-only app builder keeps the workflow environments', () => {
    authenticationService.updateCurrentSession({
      ...authenticationService.currentSessionValue,
      app_group_permissions: { is_all_editable: true, environment_access: { development: true } },
      workflow_group_permissions: {
        is_all_editable: true,
        environment_access: { development: true, staging: true, production: true, released: true },
      },
    });
    seed({ appId: 'wf-1' });
    withModule('workflow', { appId: 'wf-1' });

    const { result } = renderHook(() => useAppVersionLifecycle(), { wrapper });

    const options = result.current.capabilities.environmentOptions;
    expect(options.map((o) => o.environment.name)).toEqual(['development', 'staging', 'production']);
    options.forEach((o) => expect(o.tooltipMessage).not.toMatch(/restricted/));
    expect(options.every((o) => !o.disabled)).toBe(true);
  });

  it('restricts a workflow to the environments its workflow permissions give', () => {
    authenticationService.updateCurrentSession({
      ...authenticationService.currentSessionValue,
      app_group_permissions: {
        is_all_editable: true,
        environment_access: { development: true, staging: true, production: true },
      },
      workflow_group_permissions: { is_all_editable: true, environment_access: { development: true } },
    });
    seed({ appId: 'wf-1' });
    withModule('workflow', { appId: 'wf-1' });

    const { result } = renderHook(() => useAppVersionLifecycle(), { wrapper });

    const disabled = result.current.capabilities.environmentOptions
      .filter((o) => o.disabled)
      .map((o) => o.environment.name);
    expect(disabled).toEqual(['staging', 'production']);
  });

  // the workflow editor keeps the correlation id on the store, not on modules.canvas.app.
  it('refreshes git versions in a workflow with the correlation id from the store', async () => {
    seed({
      appId: 'wf-1',
      appCoRelationId: 'wf-co-1',
      orgGit: { git_https: { is_enabled: true, github_branch: 'main' } },
    });
    withModule('workflow', { appId: 'wf-1' });
    const requested = [];
    server.use(
      http.get(`${API}/workspace-branches/entity-tags`, ({ request }) => {
        requested.push(new URL(request.url).searchParams.get('coRelationId'));
        return HttpResponse.json([]);
      })
    );

    const { result } = renderHook(() => useAppVersionLifecycle(), { wrapper });
    await act(() => result.current.actions.refreshFromGit());

    expect(requested).toEqual(['wf-co-1']);
  });

  // an environment with no versions must list none, not the development rows.
  it('lists no versions for an environment whose fetch returns an empty list', async () => {
    let asked = false;
    server.use(
      http.get(`${API}/app-environments/${prod.id}/versions`, () => {
        asked = true;
        return HttpResponse.json({ appVersions: [] });
      })
    );
    seed({ selectedEnvironment: prod });
    withModule('canvas', { appId: 'app-1' });

    const { result } = renderHook(() => useAppVersionLifecycle({ loadVersions: true }), { wrapper });

    await waitFor(() => {
      expect(asked).toBe(true);
      expect(result.current.loading).toBe(false);
      expect(result.current.capabilities.visibleVersionIds).toEqual([]);
    });
  });

  // the slice already toasts when the environment switch fails; selecting the version must not reject
  // (the dropdown toasts on a rejection) and must not go on to switch the version.
  it('shows exactly one toast and stops when switching to another environment fails', async () => {
    const changeEditorVersionAction = jest.fn();
    server.use(
      http.get(`${API}/app-environments/${prod.id}/versions`, () => HttpResponse.json({ appVersions: [] })),
      http.post(`${API}/app-environments/post-action/environment_changed`, () =>
        HttpResponse.json({ message: 'boom' }, { status: 500 })
      )
    );
    seed({ changeEditorVersionAction });
    withModule('canvas', { appId: 'app-1' });
    const { result } = renderHook(() => useAppVersionLifecycle(), { wrapper });
    await act(() => result.current.actions.selectEnvironment(prod.id));

    await act(async () => {
      await expect(result.current.actions.selectVersion('v-prod')).resolves.toBeUndefined();
    });

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(changeEditorVersionAction).not.toHaveBeenCalled();
  });
});

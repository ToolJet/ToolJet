import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { act, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import LifecycleCTAButton from '@/AppBuilder/Header/LifecycleCTAButton';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { render } from '@/test/test-utils';

const env = (id, priority, enabled = true) => ({ id, name: id, priority, enabled, allowEdit: false });
const savedVersion = { id: 'v1', status: 'PUBLISHED', versionType: 'version', isSynced: true };

const renderButton = (environments, selectedId) => {
  server.use(http.get('http://localhost:3000/api/license/access', () => HttpResponse.json({ gitSync: true })));
  act(() => {
    useWorkspaceBranchesStore.setState({ currentBranch: { name: 'main', is_default: true } });
    useStore.setState({
      license: { featureAccess: { gitSync: true } },
      isGitSyncConfigured: true,
      environments,
      selectedEnvironment: environments.find((e) => e.id === selectedId),
      selectedVersion: savedVersion,
      developmentVersions: [savedVersion],
    });
  });
  return render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <LifecycleCTAButton />
    </ModuleProvider>
  );
};

// Editing off: Pull commit lives only in the first enabled environment, like Development on main.
describe('Pull commit with editing off', () => {
  test.each([
    [
      'all on: shown in Development',
      [env('development', 1), env('staging', 2), env('production', 3)],
      'development',
      true,
    ],
    ['all on: hidden in Staging', [env('development', 1), env('staging', 2), env('production', 3)], 'staging', false],
    [
      'Development off: shown in Staging',
      [env('development', 1, false), env('staging', 2), env('production', 3)],
      'staging',
      true,
    ],
  ])('%s', async (_, environments, selectedId, shown) => {
    // ponytail: unmount before the global store reset; the component calls hooks after an early return.
    const { unmount } = renderButton(environments, selectedId);
    if (shown) expect(await screen.findByRole('button', { name: /Pull commit/ })).toBeInTheDocument();
    else expect(screen.queryByRole('button', { name: /Pull commit/ })).not.toBeInTheDocument();
    unmount();
  });
});

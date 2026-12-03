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

const env = (id, priority) => ({ id, name: id, priority, enabled: true, allowEdit: false });
const environments = [env('development', 1), env('staging', 2), env('production', 3)];
const savedVersion = { id: 'v1', status: 'PUBLISHED', versionType: 'version', isSynced: true };

// Editing off: a pull lands in the first enabled env whichever env is open, so the button can't hide
// just because the app opened on a version in a higher env.
test('offers Pull commit on a Staging version when editing is off', async () => {
  server.use(http.get('http://localhost:3000/api/license/access', () => HttpResponse.json({ gitSync: true })));
  act(() => {
    useWorkspaceBranchesStore.setState({ currentBranch: { name: 'main', is_default: true } });
    useStore.setState({
      license: { featureAccess: { gitSync: true } },
      isGitSyncConfigured: true,
      environments,
      selectedEnvironment: environments[1],
      selectedVersion: savedVersion,
      developmentVersions: [savedVersion],
    });
  });

  const { unmount } = render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <LifecycleCTAButton />
    </ModuleProvider>
  );

  expect(await screen.findByRole('button', { name: /Pull commit/ })).toBeInTheDocument();
  // ponytail: unmount before the global store reset; the component calls hooks after an early return.
  unmount();
});

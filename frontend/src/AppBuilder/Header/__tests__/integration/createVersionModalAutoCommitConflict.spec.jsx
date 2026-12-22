// Auto-commit before Save version: a push name conflict opens the conflict modal, not a generic toast.
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import CreateVersionModal from '@/AppBuilder/Header/CreateVersionModal';
import { AppBuilderTestSession, defineAppBuilderScenario } from '@/test/app-builder';

const APP_ID = 'app-1';
const VERSION_ID = 'version-1';
const DEV_ENV = { id: 'env-dev', name: 'development', priority: 1 };

// Shape of detectPushConflicts' 409: a local app whose name is already taken on the remote.
const pushConflict = {
  conflictGroups: [
    {
      type: 'app',
      conflictField: 'name',
      conflictKey: 'app-conflict',
      conflicts: [
        { name: 'app-conflict', status: 'remote', coRelationId: 'aaaaaaaa-1111-4111-8111-111111111111' },
        { name: 'app-conflict', status: 'local', coRelationId: 'bbbbbbbb-2222-4222-8222-222222222222' },
      ],
    },
  ],
};

const scenario = (pushRoute) =>
  defineAppBuilderScenario({
    id: 'create-version-modal-auto-commit-conflict',
    name: 'Auto-commit push conflict opens the conflict modal',
    primarySeam: 'rtl',
    surface: 'app-editor',
    edition: 'ce',
    environment: 'development',
    layout: 'desktop',
    version: 'draft',
    transferPath: 'not-applicable',
    access: 'authenticated',
    capabilities: {
      network: [
        {
          url: `*/app-environments/${DEV_ENV.id}/versions`,
          json: { appVersions: [{ id: VERSION_ID, name: 'draft-1', status: 'DRAFT' }] },
        },
        {
          method: 'put',
          url: `*/app-git/${APP_ID}/versions/${VERSION_ID}`,
          status: 409,
          json: { statusCode: 409, message: JSON.stringify({ code: 'UNCOMMITTED_CHANGES' }) },
        },
        { method: 'post', url: `*/app-git/gitpush/${APP_ID}/${VERSION_ID}`, ...pushRoute },
      ],
    },
  });

const OriginalResizeObserver = window.ResizeObserver;

// jsdom lacks ResizeObserver.
beforeAll(() => {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterAll(() => {
  window.ResizeObserver = OriginalResizeObserver;
});

async function autoCommitWith(pushRoute) {
  const session = new AppBuilderTestSession({ scenario: scenario(pushRoute) });
  act(() =>
    useStore.setState({
      appId: APP_ID,
      environments: [DEV_ENV],
      // The form fills once per opening, from the selected version's row.
      selectedVersion: { id: VERSION_ID, name: 'draft-1', status: 'DRAFT' },
      isEditorReadOnly: false,
    })
  );
  session.render(
    <CreateVersionModal
      showCreateAppVersion
      setShowCreateAppVersion={() => {}}
      orgGit={{ git_https: { is_enabled: true, github_branch: 'main' } }}
      fetchingOrgGit={false}
      isBranchingEnabled={false}
    />
  );

  const nameInput = await screen.findByPlaceholderText('Enter version name');
  // The draft has to load before Save version is enabled.
  const save = screen.getByRole('button', { name: 'Save version' });
  await screen.findByDisplayValue('draft-1');
  fireEvent.change(nameInput, { target: { value: 'v1' } });
  fireEvent.click(save);

  fireEvent.click(await screen.findByRole('button', { name: 'Auto-commit & save' }));
}

test('a push name conflict during auto-commit opens the conflict modal listing it', async () => {
  await autoCommitWith({ status: 409, json: { statusCode: 409, message: JSON.stringify(pushConflict) } });

  expect(await screen.findByText(/cannot be pushed to git remote/i)).toBeInTheDocument();
  expect(screen.getByText("App name - 'app-conflict'")).toBeInTheDocument();
  expect(screen.queryByText('Uncommitted changes detected')).not.toBeInTheDocument();
});

test('any other push failure keeps the uncommitted-changes prompt open and shows no conflict modal', async () => {
  await autoCommitWith({ status: 500, json: { statusCode: 500, message: 'git remote unreachable' } });

  expect(await screen.findByRole('button', { name: 'Auto-commit & save' })).toBeEnabled();
  expect(screen.getByText('Uncommitted changes detected')).toBeInTheDocument();
  expect(screen.queryByText(/cannot be pushed to git remote/i)).not.toBeInTheDocument();
});

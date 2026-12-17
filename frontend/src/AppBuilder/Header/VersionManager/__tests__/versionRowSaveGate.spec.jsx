import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockState = {
  releasedVersionId: null,
  developmentVersions: [],
  license: { featureAccess: { multiEnvironment: true } },
  isEditorReadOnly: false,
  globalSettings: {},
};
jest.mock('@/AppBuilder/_stores/store', () => {
  const useStore = (selector) => selector(mockState);
  useStore.getState = () => mockState;
  return { __esModule: true, default: useStore };
});
jest.mock('@/_stores/versionManagerStore', () => ({
  useVersionManagerStore: (selector) => selector({ versions: [] }),
}));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ branches: [] }),
}));
jest.mock('@/AppBuilder/_hooks/useGitSyncConfig', () => ({
  useGitSyncConfig: () => ({ isGitSyncEnabled: false, defaultBranch: 'main' }),
}));
jest.mock('@/AppBuilder/_contexts/ModuleContext', () => ({ useModuleContext: () => ({ appType: 'front-end' }) }));
jest.mock('@/AppBuilder/_helpers/codeModeHooks', () => ({ useCodeMode: () => false }));
jest.mock('@/_ui/Icon/SolidIcons', () => () => null);
jest.mock('@/modules/common/components/BasePromoteReleaseButton/components', () => ({
  PromoteVersionButton: () => null,
  ReleaseVersionButton: () => null,
}));
const mockGetSaveGate = jest.fn();
jest.mock('@/_services/workspace_branches.service', () => ({
  workspaceBranchesService: { getSaveGate: (...args) => mockGetSaveGate(...args) },
}));

// eslint-disable-next-line import/first
import VersionDropdownItem from '@/AppBuilder/Header/VersionManager/VersionDropdownItem';
// eslint-disable-next-line import/first
import { VersionLifecycleProvider } from '@/AppBuilder/Header/VersionManager/VersionLifecycleContext';

const lifecycle = {
  releasedVersionId: null,
  versions: [],
  resourceType: 'front-end',
  capabilities: { readOnly: false, multiEnvironment: true, git: { enabled: false, defaultBranch: 'main' } },
};

// Where the workspace needs reviewers, a draft is saved as a version only once its review is approved. The row's Save
// version button asks the server's save gate when the menu opens, instead of refusing after the modal is filled in.
describe('the version menu Save version button', () => {
  const env = { id: 'env-dev', priority: 1, name: 'development' };
  const renderDraft = (onCreateVersion = jest.fn()) => {
    render(
      <VersionLifecycleProvider value={lifecycle}>
        <VersionDropdownItem
          version={{ id: 'v-1', name: 'v1', status: 'DRAFT', currentEnvironmentId: 'env-dev' }}
          isSelected
          currentEnvironment={env}
          environments={[env]}
          onSelect={jest.fn()}
          onCreateVersion={onCreateVersion}
          appId="app-1"
        />
      </VersionLifecycleProvider>
    );
    return onCreateVersion;
  };
  const saveButton = () => screen.getByRole('button', { name: 'Save version' });
  afterEach(() => mockGetSaveGate.mockReset());

  it('stays disabled until the draft is approved, asking the gate for this draft', async () => {
    mockGetSaveGate.mockResolvedValue({
      required: true,
      allowed: false,
      reason: 'This draft needs an approved review before it can be saved as a version',
      reviewId: null,
    });
    const onCreateVersion = renderDraft();
    await waitFor(() => expect(saveButton().disabled).toBe(true));
    expect(mockGetSaveGate).toHaveBeenCalledWith('app-1', 'v-1');
    fireEvent.click(saveButton());
    expect(onCreateVersion).not.toHaveBeenCalled();
  });

  it('opens the Save version modal once the draft is approved', async () => {
    mockGetSaveGate.mockResolvedValue({ required: true, allowed: true, reason: null, reviewId: 'r-1' });
    const onCreateVersion = renderDraft();
    await waitFor(() => expect(mockGetSaveGate).toHaveBeenCalled());
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    expect(onCreateVersion).toHaveBeenCalledTimes(1);
  });

  it('stays enabled where the gate cannot be read, leaving the decision to the server', async () => {
    mockGetSaveGate.mockRejectedValue(new Error('Not Found'));
    renderDraft();
    await waitFor(() => expect(mockGetSaveGate).toHaveBeenCalled());
    expect(saveButton().disabled).toBe(false);
  });
});

/**
 * Switching branches moves the editor to the editable environment, wherever it sits.
 */
import { act } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';

const development = { id: 'env-dev', name: 'development', priority: 1, enabled: false, allowEdit: false };
const staging = { id: 'env-staging', name: 'staging', priority: 2, enabled: false, allowEdit: false };
const production = { id: 'env-prod', name: 'production', priority: 3, isDefault: true, enabled: true, allowEdit: true };

const branchVersion = { id: 'version-branch', name: 'feature', versionType: 'branch', status: 'DRAFT' };
const mainDraft = { id: 'version-main', name: 'v1', versionType: 'version', status: 'DRAFT' };

let environmentChangedAction;

beforeEach(() => {
  environmentChangedAction = jest.fn((environment, callback) => callback());
  act(() => {
    useStore.setState({
      environments: [development, staging, production],
      selectedEnvironment: staging,
      selectedVersion: null,
      developmentVersions: [branchVersion, mainDraft],
      allBranches: [{ name: 'feature' }, { name: 'main' }],
      environmentChangedAction,
      changeEditorVersionAction: jest.fn((appId, versionId, onSuccess) => onSuccess({})),
      setCurrentVersionId: jest.fn(),
      setSelectedVersion: jest.fn(),
    });
  });
});

test('switching to a feature branch opens it in the editable environment', async () => {
  await act(() => useStore.getState().switchBranch('app-1', 'feature'));

  expect(environmentChangedAction).toHaveBeenCalledWith(production, expect.any(Function));
});

test('switching to the default branch opens it in the editable environment', async () => {
  await act(() => useStore.getState().switchToDefaultBranch('app-1', 'main'));

  expect(environmentChangedAction).toHaveBeenCalledWith(production, expect.any(Function));
});

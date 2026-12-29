/**
 * the review panel asks the version menu to open (requestVersionAction) so a version row can answer with its
 * Save, Promote or Release dialog. The menu must open from the shared version manager store; with a private
 * open flag nothing mounts and the request is dropped after two seconds.
 */
import '@/test/setupMsw';
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { VersionLifecycleProvider } from '../VersionLifecycleContext';
import { VersionManagerDropdownContent } from '../VersionManagerDropdown';
import { requestVersionAction } from '@/AppBuilder/_utils/versionActions';
import { useVersionManagerStore } from '@/_stores/versionManagerStore';

const draft = { id: 'draft-1', name: 'candidate', status: 'DRAFT', currentEnvironmentId: 'development' };
const environments = [{ id: 'development', name: 'development', priority: 1 }];
const lifecycle = {
  resourceType: 'app',
  selectedVersionId: draft.id,
  versions: [draft],
  environments,
  selectedEnvironment: environments[0],
  releasedVersionId: null,
  loading: false,
  error: null,
  capabilities: { readOnly: false, multiEnvironment: false, canPromote: true, canRelease: true },
  notices: [],
  actions: {
    selectVersion: jest.fn().mockResolvedValue(),
    selectEnvironment: jest.fn().mockResolvedValue(),
    refresh: jest.fn().mockResolvedValue(),
    openDropdown: jest.fn().mockResolvedValue(),
  },
};

describe('requestVersionAction', () => {
  it('opens the version menu so a version row can answer', async () => {
    render(
      <VersionLifecycleProvider value={lifecycle}>
        <VersionManagerDropdownContent />
      </VersionLifecycleProvider>
    );
    expect(screen.queryByText('Save version')).not.toBeInTheDocument();

    act(() => requestVersionAction('save', draft.id));

    expect(useVersionManagerStore.getState().isDropdownOpen).toBe(true);
    await waitFor(() => expect(screen.getByText('Save version')).toBeInTheDocument());
  });

  it('resets the shared open flag when the menu unmounts', () => {
    const { unmount } = render(
      <VersionLifecycleProvider value={lifecycle}>
        <VersionManagerDropdownContent />
      </VersionLifecycleProvider>
    );
    act(() => requestVersionAction('save', draft.id));
    expect(useVersionManagerStore.getState().isDropdownOpen).toBe(true);

    unmount();

    expect(useVersionManagerStore.getState().isDropdownOpen).toBe(false);
  });
});

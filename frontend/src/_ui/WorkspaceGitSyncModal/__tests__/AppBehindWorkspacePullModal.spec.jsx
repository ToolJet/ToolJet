// Shown when the builder opens an app that is behind the workspace pull commit but kept its
// uncommitted changes instead of being updated.
import React from 'react';
import { render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppBehindWorkspacePullModal } from '../AppBehindWorkspacePullModal';

const byDataCy = (id) => within(document.body).getByText((_, el) => el?.getAttribute('data-cy') === id);

describe('AppBehindWorkspacePullModal', () => {
  it('should render nothing when the open was not skipped', () => {
    render(<AppBehindWorkspacePullModal skipped={null} onClose={jest.fn()} />);
    expect(document.body.querySelector('[data-cy="app-behind-workspace-pull-modal"]')).toBeNull();
  });

  it('should name the pulled commit the app was not updated to', () => {
    render(
      <AppBehindWorkspacePullModal
        skipped={{ commitSha: 'abcdef0123456789abcdef0123456789abcdef01', commitMessage: 'add orders query\n' }}
        onClose={jest.fn()}
      />
    );
    expect(byDataCy('app-behind-workspace-pull-commit-sha').textContent).toBe('abcdef0');
    expect(byDataCy('app-behind-workspace-pull-modal').textContent).toContain('(add orders query)');
    expect(byDataCy('app-behind-workspace-pull-modal').textContent).toContain('uncommitted changes');
  });

  it('should close on "I understand"', async () => {
    const onClose = jest.fn();
    render(
      <AppBehindWorkspacePullModal skipped={{ commitSha: 'abcdef0123', commitMessage: null }} onClose={onClose} />
    );
    await userEvent.click(byDataCy('app-behind-workspace-pull-understand-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

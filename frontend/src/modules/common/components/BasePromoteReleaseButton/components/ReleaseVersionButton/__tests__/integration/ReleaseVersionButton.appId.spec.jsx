/**
 * the Release dialog's review lock, code-changes check and scan gate are keyed on the app id. The shared
 * ReleaseVersionButton (header button and version rows) must hand it to the dialog, which hands it to those parts.
 * The three parts are the enterprise components; here they only record the props they receive.
 */
import '@/test/setupMsw';
import React from 'react';
import { render, screen, userEvent } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { authenticationService } from '@/_services';
import ReleaseVersionButton from '../../ReleaseVersionButton';

jest.mock('@/AppBuilder/Header/ReleaseConfirmationExtras', () => ({
  __esModule: true,
  default: ({ appId }) => <div data-testid="extras" data-app-id={appId ?? ''} />,
}));
jest.mock('@/AppBuilder/_helpers/codeModeHooks', () => ({
  ReleaseCodeChanges: ({ appId }) => <div data-testid="code-changes" data-app-id={appId ?? ''} />,
  ReleaseScanGate: ({ appId }) => <div data-testid="scan-gate" data-app-id={appId ?? ''} />,
}));

const V1 = { id: 'version-1', name: 'v1' };

describe('Release dialog app id', () => {
  beforeEach(() => {
    authenticationService.updateCurrentSession({
      ...authenticationService.currentSessionValue,
      user_permissions: { app_release: true },
    });
    useStore.setState({
      appId: 'app-1',
      releasedVersionId: null,
      selectedVersion: V1,
      currentVersionId: V1.id,
      versionsPromotedToEnvironment: [V1],
      developmentVersions: [],
    });
  });

  it.each([['default'], ['inline']])('passes the app id to the release checks from the %s button', async (variant) => {
    render(<ReleaseVersionButton version={V1} variant={variant} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Release' }));

    expect(await screen.findByTestId('extras')).toHaveAttribute('data-app-id', 'app-1');
    expect(screen.getByTestId('code-changes')).toHaveAttribute('data-app-id', 'app-1');
    expect(screen.getByTestId('scan-gate')).toHaveAttribute('data-app-id', 'app-1');
  });
});

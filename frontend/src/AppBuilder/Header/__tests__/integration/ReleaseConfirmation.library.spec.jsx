import '@/test/setupMsw';
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import config from 'config';
import { VersionLifecycleProvider } from '../../VersionManager/VersionLifecycleContext';
import ReleaseConfirmation from '../../ReleaseConfirmation';
import useStore from '@/AppBuilder/_stores/store';

jest.mock('../../ReleaseConfirmationExtras', () => ({
  __esModule: true,
  default: () => <div data-testid="app-release-extras" />,
}));
jest.mock('@/AppBuilder/_helpers/codeModeHooks', () => ({
  ReleaseCodeChanges: () => <div data-testid="app-release-code-changes" />,
  ReleaseScanGate: () => <div data-testid="app-release-scan-gate" />,
}));

const pinsUrl = `${config.apiUrl}/apps/app1/versions/ver1/library-pins`;
const pin = (overrides) => ({
  consumerQueryName: 'getCustomer',
  libraryQueryName: 'customerLookup',
  pinnedVersion: 'v1',
  releasedVersion: 'v1',
  ...overrides,
});
const renderDialog = (props) =>
  render(
    <ReleaseConfirmation show appId="app1" versionId="ver1" onClose={jest.fn()} onConfirm={jest.fn()} {...props} />
  );

// Pins are only requested when the licence includes the Query Library (enterprise editions).
const originalEdition = config.TOOLJET_EDITION;
const originalLicense = useStore.getState().license;
const setLicence = (edition, queryLibraryEnabled) => {
  config.TOOLJET_EDITION = edition;
  useStore.setState({ license: { featureAccess: { queryLibraryEnabled } } });
};
afterEach(() => {
  config.TOOLJET_EDITION = originalEdition;
  useStore.setState({ license: originalLicense });
});

describe('ReleaseConfirmation library notices', () => {
  beforeEach(() => setLicence('ee', true));

  it('warns when a query is not pinned to the released version', async () => {
    server.use(
      http.get(pinsUrl, () => HttpResponse.json({ pins: [pin({ pinnedVersion: 'v1', releasedVersion: 'v3' })] }))
    );
    renderDialog();

    expect(
      await screen.findByText('getCustomer uses customerLookup v1; the released version is v3.')
    ).toBeInTheDocument();
  });

  it('does not warn for a pin on the released version', async () => {
    server.use(http.get(pinsUrl, () => HttpResponse.json({ pins: [pin()] })));
    renderDialog();

    await waitFor(() => expect(screen.getByText(/Are you sure you want to release/)).toBeInTheDocument());
    expect(screen.queryByTestId('library-release-notices')).not.toBeInTheDocument();
  });

  it('warns for a draft pin and for a query with no released version', async () => {
    server.use(
      http.get(pinsUrl, () =>
        HttpResponse.json({
          pins: [
            pin({ consumerQueryName: 'a', pinnedVersion: 'draft', releasedVersion: 'v3' }),
            pin({ consumerQueryName: 'b', releasedVersion: null }),
          ],
        })
      )
    );
    renderDialog();

    expect(await screen.findByText('a uses customerLookup draft; the released version is v3.')).toBeInTheDocument();
    expect(screen.getByText('b uses customerLookup v1; the released version is none.')).toBeInTheDocument();
  });

  it('shows no notice section when there are no pins', async () => {
    server.use(http.get(pinsUrl, () => HttpResponse.json({ pins: [] })));
    renderDialog();

    await waitFor(() => expect(screen.getByText(/Are you sure you want to release/)).toBeInTheDocument());
    expect(screen.queryByTestId('library-release-notices')).not.toBeInTheDocument();
  });

  it('shows no notice and still releases when the pins request fails', async () => {
    server.use(http.get(pinsUrl, () => HttpResponse.json({ message: 'boom' }, { status: 500 })));
    const onConfirm = jest.fn();
    renderDialog({ onConfirm });

    await waitFor(() => expect(screen.getByText(/Are you sure you want to release/)).toBeInTheDocument());
    expect(screen.queryByTestId('library-release-notices')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(onConfirm).toHaveBeenCalled();
  });

  it("drops the previous version's notices when the version changes or the dialog closes", async () => {
    server.use(
      http.get(pinsUrl, () => HttpResponse.json({ pins: [pin({ pinnedVersion: 'v1', releasedVersion: 'v3' })] })),
      http.get(`${config.apiUrl}/apps/app1/versions/ver2/library-pins`, () => HttpResponse.json({ pins: [] }))
    );
    const props = { show: true, appId: 'app1', versionId: 'ver1', onClose: jest.fn(), onConfirm: jest.fn() };
    const { rerender } = render(<ReleaseConfirmation {...props} />);
    const old = 'getCustomer uses customerLookup v1; the released version is v3.';
    expect(await screen.findByText(old)).toBeInTheDocument();

    rerender(<ReleaseConfirmation {...props} versionId="ver2" />);
    await waitFor(() => expect(screen.queryByText(old)).not.toBeInTheDocument());

    rerender(<ReleaseConfirmation {...props} versionId="ver1" />);
    expect(await screen.findByText(old)).toBeInTheDocument();
    rerender(<ReleaseConfirmation {...props} show={false} />);
    rerender(<ReleaseConfirmation {...props} versionId="ver2" />);
    expect(screen.queryByText(old)).not.toBeInTheDocument();
  });

  it('lists each notice once', async () => {
    server.use(
      http.get(pinsUrl, () =>
        HttpResponse.json({
          pins: [
            pin({ consumerQueryName: 'a', releasedVersion: 'v3' }),
            pin({ consumerQueryName: 'a', releasedVersion: 'v3' }),
            pin({ consumerQueryName: 'c', libraryQueryName: 'other', releasedVersion: 'v4' }),
          ],
        })
      )
    );
    renderDialog();

    expect(await screen.findByText('c uses other v1; the released version is v4.')).toBeInTheDocument();
    expect(screen.getAllByText('a uses customerLookup v1; the released version is v3.')).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});

// The app-scoped release checks call app endpoints; a library version has no app, and the library adapter reports
// its kind as 'query-library'.
describe('ReleaseConfirmation kinds', () => {
  const lifecycle = (resourceType) => ({
    resourceType,
    selectedVersionId: 'ver1',
    versions: [{ id: 'ver1', name: 'v1' }],
    releasedVersionId: null,
    notices: [],
    actions: {},
  });
  const mount = (resourceType) =>
    render(
      <VersionLifecycleProvider value={lifecycle(resourceType)}>
        <ReleaseConfirmation show appId="app1" versionId="ver1" onClose={jest.fn()} onConfirm={jest.fn()} />
      </VersionLifecycleProvider>
    );

  it('does not mount the app release checks for a library release', () => {
    mount('query-library');

    expect(screen.queryByTestId('app-release-extras')).not.toBeInTheDocument();
    expect(screen.queryByTestId('app-release-code-changes')).not.toBeInTheDocument();
    expect(screen.queryByTestId('app-release-scan-gate')).not.toBeInTheDocument();
  });

  it('mounts the app release checks for an app release', () => {
    mount('app');

    expect(screen.getByTestId('app-release-extras')).toBeInTheDocument();
  });
});

describe('ReleaseConfirmation without the library licence', () => {
  it.each([
    ['ee', false],
    ['ce', true],
  ])('makes no library-pins request (%s edition, library licence %s)', async (edition, enabled) => {
    setLicence(edition, enabled);
    const hit = jest.fn();
    server.use(
      http.get(pinsUrl, () => {
        hit();
        return HttpResponse.json({ pins: [pin({ releasedVersion: 'v3' })] });
      })
    );
    renderDialog();

    await waitFor(() => expect(screen.getByText(/Are you sure you want to release/)).toBeInTheDocument());
    expect(hit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('library-release-notices')).not.toBeInTheDocument();
  });
});

// The dialog can open before the licence loads; the notices load once it arrives.
describe('ReleaseConfirmation when the licence loads after the dialog opens', () => {
  it('requests the library pins once the licence arrives with the library enabled', async () => {
    config.TOOLJET_EDITION = 'ee';
    useStore.setState({ license: {} });
    const hit = jest.fn();
    server.use(
      http.get(pinsUrl, () => {
        hit();
        return HttpResponse.json({ pins: [pin({ pinnedVersion: 'v1', releasedVersion: 'v3' })] });
      })
    );
    renderDialog();

    await waitFor(() => expect(screen.getByText(/Are you sure you want to release/)).toBeInTheDocument());
    expect(hit).not.toHaveBeenCalled();

    act(() => useStore.setState({ license: { featureAccess: { queryLibraryEnabled: true } } }));

    expect(
      await screen.findByText('getCustomer uses customerLookup v1; the released version is v3.')
    ).toBeInTheDocument();
    expect(hit).toHaveBeenCalledTimes(1);
  });
});

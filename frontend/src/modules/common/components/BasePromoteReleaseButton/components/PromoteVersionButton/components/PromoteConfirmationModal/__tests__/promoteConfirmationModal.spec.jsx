import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// "Promote tables and app" moves the tables first, then the app. A failed app step must say so in the dialog, with
// what already moved (QA-42), and a Code mode app's security result holds the button before anything moves (QA-41).

jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { toast };
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key, fallback) => fallback }) }));
jest.mock('@/_helpers/routes', () => ({ getPrivateRoute: () => '/database' }));
jest.mock('@/_styles/versions.scss', () => ({}), { virtual: true });
jest.mock('@/_ui/Icon/solidIcons/ArrowRight', () => () => null);
jest.mock('@/_ui/AppButton/AppButton', () => ({
  // eslint-disable-next-line react/prop-types
  ButtonSolid: ({ children, onClick, disabled, isLoading, ...rest }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || isLoading}
      data-loading={String(!!isLoading)}
      data-cy={rest['data-cy']}
    >
      {children}
    </button>
  ),
}));
jest.mock('../PromoteConfirmationExtras', () => () => null);
jest.mock('@/AppBuilder/_contexts/ModuleContext', () => ({ useModuleContext: () => ({ moduleId: 'canvas' }) }));

const mockGate = { locked: false };
jest.mock('@/AppBuilder/_helpers/codeModeHooks', () => {
  const ReactActual = jest.requireActual('react');
  return {
    // eslint-disable-next-line react/prop-types
    ReleaseScanGate: ({ onLockedChange, action }) => {
      ReactActual.useEffect(() => onLockedChange?.(mockGate.locked), [onLockedChange]);
      return <div data-cy="scan-gate">gate:{action}</div>;
    },
  };
});

const mockServices = {
  getMissingTablesForPromote: jest.fn(),
  promoteTable: jest.fn(),
  promoteEnvironment: jest.fn(),
};
jest.mock('@/_services', () => ({
  gitSyncService: {},
  authenticationService: { currentSessionValue: { current_organization_id: 'org-1' } },
  tooljetDatabaseService: { promoteTable: (...args) => mockServices.promoteTable(...args) },
  appVersionService: {
    getMissingTablesForPromote: (...args) => mockServices.getMissingTablesForPromote(...args),
    promoteEnvironment: (...args) => mockServices.promoteEnvironment(...args),
  },
}));

const mockState = {
  currentVersionId: 'v-1',
  releasedVersionId: null,
  selectedVersion: { id: 'v-1', name: 'v1' },
  developmentVersions: [{ id: 'v-1', name: 'v1' }],
  appStore: { modules: { canvas: { app: { appId: 'app-1', creationMode: 'DEFAULT' } } } },
  isEditorOverlayOpen: false,
  promoteAppVersionAction: jest.fn(),
  debugger: { log: jest.fn() },
};
jest.mock('@/AppBuilder/_stores/store', () => {
  const useStore = (selector) => selector(mockState);
  useStore.getState = () => mockState;
  return { __esModule: true, default: useStore };
});

// eslint-disable-next-line import/first
import PromoteConfirmationModal from '../PromoteConfirmationModal';

const data = { current: { id: 'env-dev', name: 'development' }, target: { id: 'env-stg', name: 'staging' } };

beforeEach(() => {
  jest.clearAllMocks();
  mockGate.locked = false;
  mockServices.getMissingTablesForPromote.mockResolvedValue({ tables: [{ id: 't-1', name: 'expenses' }] });
  mockServices.promoteTable.mockResolvedValue({});
  mockServices.promoteEnvironment.mockResolvedValue({});
});

it('says in the dialog that the tables moved and the app did not, and why', async () => {
  mockState.promoteAppVersionAction.mockImplementation((_id, _ok, fail) =>
    fail({ error: "This version can't be promoted yet. It has not been checked yet." })
  );
  render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
  await userEvent.click(await screen.findByRole('button', { name: /Promote tables and app/ }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("The tables are in Staging, but the app wasn't promoted");
  expect(alert).toHaveTextContent('Promoted: expenses');
  expect(alert).toHaveTextContent("This version can't be promoted yet. It has not been checked yet.");
  expect(screen.getByRole('button', { name: /Try again/ })).toBeInTheDocument();
});

it('holds Promote while the security result blocks it, before any table moves', async () => {
  mockGate.locked = true;
  render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
  expect(screen.getByText('gate:promote')).toBeInTheDocument();
  const button = await screen.findByRole('button', { name: /Promote tables and app/ });
  await waitFor(() => expect(button).toBeDisabled());
  expect(mockServices.promoteTable).not.toHaveBeenCalled();
});

it('promotes and closes when both steps go through', async () => {
  const onClose = jest.fn();
  mockState.promoteAppVersionAction.mockImplementation((_id, ok) => ok({}));
  render(<PromoteConfirmationModal data={data} onClose={onClose} />);
  await userEvent.click(await screen.findByRole('button', { name: /Promote tables and app/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(mockServices.promoteTable).toHaveBeenCalledWith('org-1', 't-1', 'env-dev');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('says tables that reference each other cannot be promoted, and holds Promote', async () => {
  mockServices.getMissingTablesForPromote.mockResolvedValue({
    tables: [
      { id: 't-1', name: 'a', cycle_with: ['t-2'] },
      { id: 't-2', name: 'b', cycle_with: ['t-1'] },
    ],
  });
  render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("a and b reference each other, so they can't be promoted in any order");
  expect(screen.getByRole('button', { name: /Promote tables and app/ })).toBeDisabled();
  expect(mockServices.promoteTable).not.toHaveBeenCalled();
});

const byCy = (cy) => document.querySelector(`[data-cy="${cy}"]`);
const findByCy = async (cy) => {
  await waitFor(() => expect(byCy(cy)).toBeInTheDocument());
  return byCy(cy);
};

describe('modules that move with the app', () => {
  const moduleEntry = {
    id: 'm-1',
    name: 'invoice-module',
    version_id: 'mv-1',
    version_name: 'v1',
    tables: [{ id: 't-mod', name: 'invoices' }],
  };

  it('lists the modules and tables up front, then promotes them in order before the app', async () => {
    const order = [];
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [{ id: 't-1', name: 'expenses' }],
      modules: [moduleEntry],
      blocked_modules: [],
    });
    mockServices.promoteTable.mockImplementation(async (_org, id) => order.push(`table:${id}`));
    mockServices.promoteEnvironment.mockImplementation(async (appId, versionId) =>
      order.push(`module:${appId}:${versionId}`)
    );
    mockState.promoteAppVersionAction.mockImplementation((_id, ok) => {
      order.push('app');
      ok({});
    });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);

    expect(await findByCy('promote-modules')).toHaveTextContent('invoice-module (v1)');
    expect(byCy('promote-missing-table-names')).toHaveTextContent('expenses');
    await userEvent.click(screen.getByRole('button', { name: /Promote modules & app/ }));

    await waitFor(() => expect(order).toEqual(['table:t-mod', 'module:m-1:mv-1', 'table:t-1', 'app']));
    expect(mockServices.promoteEnvironment).toHaveBeenCalledWith('m-1', 'mv-1', 'env-dev');
  });

  it('offers to promote a module that needs no tables', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [],
      modules: [{ ...moduleEntry, tables: [] }],
      blocked_modules: [],
    });
    mockState.promoteAppVersionAction.mockImplementation((_id, ok) => ok({}));
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote modules & app/ }));
    await waitFor(() => expect(mockServices.promoteEnvironment).toHaveBeenCalledTimes(1));
    expect(mockServices.promoteTable).not.toHaveBeenCalled();
  });

  it('holds Promote and says what to do when a module cannot move, before anything moves', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [{ id: 't-1', name: 'expenses' }],
      modules: [],
      blocked_modules: [
        { name: 'invoice-module', reason: 'Module "invoice-module" version "v1" is not saved. Save it first.' },
      ],
    });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    expect(await findByCy('promote-blocked-modules')).toHaveTextContent('is not saved. Save it first.');
    expect(screen.getByRole('button', { name: /Promote tables and app/ })).toBeDisabled();
    expect(mockServices.promoteTable).not.toHaveBeenCalled();
    expect(mockServices.promoteEnvironment).not.toHaveBeenCalled();
  });

  it('names the blocked module even when its reason names only a workflow', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [],
      modules: [],
      blocked_modules: [
        { name: 'invoice-module', reason: 'Workflow "sync" version "v1" not promoted to staging yet.' },
      ],
    });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    expect(await findByCy('promote-blocked-module-invoice-module')).toHaveTextContent(
      'invoice-module' + 'Workflow "sync" version "v1" not promoted to staging yet.'
    );
  });

  it('stops at a module that fails, leaves the app and its tables alone, and says which', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [{ id: 't-1', name: 'expenses' }],
      modules: [moduleEntry],
      blocked_modules: [],
    });
    mockServices.promoteEnvironment.mockRejectedValue({ error: 'No space left' });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote modules & app/ }));
    expect(await findByCy('promote-table-error')).toHaveTextContent("Couldn't promote invoice-module: No space left");
    expect(mockServices.promoteTable).not.toHaveBeenCalledWith('org-1', 't-1', 'env-dev');
    expect(mockState.promoteAppVersionAction).not.toHaveBeenCalled();
  });

  it('promotes a table once when a module and the app both read it', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [{ id: 't-shared', name: 'invoices' }],
      modules: [{ ...moduleEntry, tables: [{ id: 't-shared', name: 'invoices' }] }],
      blocked_modules: [],
    });
    mockState.promoteAppVersionAction.mockImplementation((_id, ok) => ok({}));
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote modules & app/ }));
    await waitFor(() => expect(mockState.promoteAppVersionAction).toHaveBeenCalled());
    expect(mockServices.promoteTable).toHaveBeenCalledTimes(1);
  });

  it('shows a failed module step when the module needs no tables', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [],
      modules: [{ ...moduleEntry, tables: [] }],
      blocked_modules: [],
    });
    mockServices.promoteEnvironment.mockRejectedValue({ error: 'No space left' });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote modules & app/ }));
    expect(await findByCy('promote-table-error')).toHaveTextContent("Couldn't promote invoice-module: No space left");
  });

  it('says why a table is listed that the app does not read itself', async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [
        { id: 't-p', name: 'parents', needed_by_app: false, depends_on: [] },
        { id: 't-c', name: 'children', needed_by_app: true, depends_on: ['t-p'] },
      ],
      modules: [],
      blocked_modules: [],
    });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    const list = await findByCy('promote-missing-table-names');
    expect(list).toHaveTextContent('Needed by children');
    expect(list).toHaveTextContent('Promotes parents first');
  });

  it('promotes only the modules, without the app, from the modules panel', async () => {
    mockServices.getMissingTablesForPromote
      .mockResolvedValueOnce({ tables: [], modules: [moduleEntry], blocked_modules: [] })
      .mockResolvedValue({ tables: [], modules: [], blocked_modules: [] });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Promote module' }));
    await waitFor(() => expect(mockServices.promoteEnvironment).toHaveBeenCalledWith('m-1', 'mv-1', 'env-dev'));
    expect(mockServices.promoteTable).toHaveBeenCalledWith('org-1', 't-mod', 'env-dev');
    expect(mockState.promoteAppVersionAction).not.toHaveBeenCalled();
    await waitFor(() => expect(byCy('promote-modules')).not.toBeInTheDocument());
  });

  it('promotes only the tables, without the app, from the tables panel', async () => {
    mockServices.getMissingTablesForPromote
      .mockResolvedValueOnce({ tables: [{ id: 't-1', name: 'expenses' }], modules: [], blocked_modules: [] })
      .mockResolvedValue({ tables: [], modules: [], blocked_modules: [] });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Promote table' }));
    await waitFor(() => expect(mockServices.promoteTable).toHaveBeenCalledWith('org-1', 't-1', 'env-dev'));
    expect(mockState.promoteAppVersionAction).not.toHaveBeenCalled();
    await waitFor(() => expect(byCy('promote-missing-tables')).not.toBeInTheDocument());
  });

  it('names a table once in the cycle message when a module and the app both read it', async () => {
    const cycle = [
      { id: 't-1', name: 'a', cycle_with: ['t-2'] },
      { id: 't-2', name: 'b', cycle_with: ['t-1'] },
    ];
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: cycle,
      modules: [{ ...moduleEntry, tables: cycle }],
      blocked_modules: [],
    });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    expect(await findByCy('promote-table-cycle')).toHaveTextContent(/^a and b reference each other/);
  });

  it("holds Promote when only a module's own tables reference each other", async () => {
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [],
      modules: [
        {
          ...moduleEntry,
          tables: [
            { id: 't-1', name: 'a', cycle_with: ['t-2'] },
            { id: 't-2', name: 'b', cycle_with: ['t-1'] },
          ],
        },
      ],
      blocked_modules: [],
    });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    expect(await findByCy('promote-table-cycle')).toHaveTextContent('a and b reference each other');
    expect(screen.getByRole('button', { name: /Promote modules & app/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Promote module' })).toBeDisabled();
  });

  it('asks again after Promote tables and app fails on a table, so what moved leaves the list', async () => {
    mockServices.getMissingTablesForPromote
      .mockResolvedValueOnce({
        tables: [
          { id: 't-1', name: 'expenses' },
          { id: 't-2', name: 'vendors' },
        ],
      })
      .mockResolvedValue({ tables: [{ id: 't-2', name: 'vendors' }] });
    mockServices.promoteTable.mockResolvedValueOnce({}).mockRejectedValueOnce({ message: 'no access' });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote tables and app/ }));
    expect(await findByCy('promote-table-error')).toHaveTextContent("Couldn't promote vendors: no access");
    await waitFor(() => expect(byCy('promote-missing-table-expenses')).not.toBeInTheDocument());
    expect(byCy('promote-missing-table-vendors')).toBeInTheDocument();
  });

  it('puts the spinner only on the panel button that was clicked', async () => {
    let finish;
    mockServices.getMissingTablesForPromote.mockResolvedValue({
      tables: [{ id: 't-1', name: 'expenses' }],
      modules: [{ ...moduleEntry, tables: [] }],
      blocked_modules: [],
    });
    mockServices.promoteEnvironment.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Promote module' }));
    await waitFor(() => expect(byCy('promote-modules-button')).toHaveAttribute('data-loading', 'true'));
    expect(byCy('promote-tables-button')).toHaveAttribute('data-loading', 'false');
    expect(byCy('promote-tables-button')).toBeDisabled();
    finish({});
  });

  it('clears the earlier app error when a retry fails on a table step', async () => {
    mockState.promoteAppVersionAction.mockImplementation((_id, _ok, fail) => fail({ error: 'Not checked yet.' }));
    const { rerender } = render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote tables and app/ }));
    await findByCy('promote-app-error');
    rerender(<PromoteConfirmationModal data={null} onClose={jest.fn()} />);
    rerender(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    mockServices.promoteTable.mockRejectedValue({ message: 'no access' });
    await userEvent.click(await screen.findByRole('button', { name: /Promote tables and app/ }));
    expect(await findByCy('promote-table-error')).toBeInTheDocument();
    expect(byCy('promote-app-error')).not.toBeInTheDocument();
  });

  it('promotes a module whose answer carries no tables list', async () => {
    const onClose = jest.fn();
    const withoutTables = { ...moduleEntry, tables: undefined };
    mockServices.getMissingTablesForPromote.mockResolvedValue({ tables: [], modules: [withoutTables] });
    mockState.promoteAppVersionAction.mockImplementation((_id, ok) => ok({}));
    render(<PromoteConfirmationModal data={data} onClose={onClose} />);
    await userEvent.click(await screen.findByRole('button', { name: /Promote modules & app/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe('the plan for a version that is no longer the one shown', () => {
  it('ignores a slow answer for the previous version', async () => {
    let answerForV1;
    mockServices.getMissingTablesForPromote.mockImplementation((_app, versionId) =>
      versionId === 'v-1'
        ? new Promise((resolve) => (answerForV1 = resolve))
        : Promise.resolve({ tables: [{ id: 't-2', name: 'vendors' }] })
    );
    const { rerender } = render(<PromoteConfirmationModal data={data} onClose={jest.fn()} editingVersion="v-1" />);
    rerender(<PromoteConfirmationModal data={data} onClose={jest.fn()} editingVersion="v-2" />);
    expect(await findByCy('promote-missing-table-vendors')).toBeInTheDocument();
    await act(async () => answerForV1({ tables: [{ id: 't-1', name: 'expenses' }] }));
    expect(byCy('promote-missing-table-expenses')).not.toBeInTheDocument();
    expect(byCy('promote-missing-table-vendors')).toBeInTheDocument();
  });
});

describe('in the workflow editor, which keeps its app under the workflow slot', () => {
  const canvasApp = mockState.appStore;

  afterEach(() => {
    mockState.appStore = canvasApp;
  });

  it('asks what the workflow needs when the dialog opens', async () => {
    mockState.appStore = {
      modules: { canvas: { app: { creationMode: 'DEFAULT' } }, workflow: { app: { appId: 'wf-1' } } },
    };
    mockServices.getMissingTablesForPromote.mockResolvedValue({ tables: [{ id: 't-1', name: 'expenses' }] });
    render(<PromoteConfirmationModal data={data} onClose={jest.fn()} />);
    expect(await findByCy('promote-missing-tables')).toHaveTextContent('expenses');
    expect(mockServices.getMissingTablesForPromote).toHaveBeenCalledWith('wf-1', 'v-1');
  });
});

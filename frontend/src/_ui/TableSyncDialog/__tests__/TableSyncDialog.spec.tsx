// The notice a push or pull leaves about ToolJet Database tables.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { toast } from 'react-hot-toast';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { authenticationService } from '@/_services/authentication.service';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import { queryClient } from '@/_helpers/queryClient';
import { TableSyncDialog } from '..';

const table = (name: string, reason: string, usedBy: string[] = []) => ({ id: `id-${name}`, name, reason, usedBy });
const LEFT = { coRelationId: 'c1', name: 'orders', reason: 'not_updated', message: 'Has changes not yet pushed' };

const pullWorkspace = jest.fn();
const actions = useWorkspaceBranchesStore.getState().actions;
const show = (notice: object) =>
  act(() =>
    useWorkspaceBranchesStore.setState({
      tableNotice: {
        organizationId: 'org-1',
        userId: 'user-1',
        branchName: 'main',
        missingTables: [],
        tableReport: [],
        ...notice,
      },
    })
  );
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  pullWorkspace.mockReset().mockResolvedValue({});
  jest.spyOn(toast, 'success');
  jest.spyOn(toast, 'error');
  jest
    .spyOn(authenticationService, 'currentSessionValue', 'get')
    .mockReturnValue({ current_organization_id: 'org-1', current_user: { id: 'user-1' } } as never);
  useWorkspaceBranchesStore.setState({
    tableNotice: null,
    tableNoticeHeld: false,
    tableDropRequest: null,
    tablesBehindRequest: null,
    activeBranchId: 'b0',
    currentBranch: { id: 'b0', name: 'main' },
    actions: { ...actions, pullWorkspace },
  });
});

describe('after a push with missing tables', () => {
  it('should name each table, its queries and the next step', () => {
    render(<TableSyncDialog />);
    show({
      missingTables: [
        table('orders', 'in_git', ['getOrders', 'addOrder']),
        table('drafts', 'dropped_in_git'),
        table('carts', 'not_in_git'),
        table('users', 'on_default_only'),
        { id: 'id-nameless', name: null, reason: 'not_in_git', usedBy: [] },
      ],
    });

    const dialog = screen.getByRole('dialog', { name: 'Pushed, but some tables are missing' });
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual([
      'ordersUsed by getOrders, addOrderPull this branch to get it',
      'draftsDropped in git',
      'cartsAsk whoever has the table to push it',
      'usersPush the table from a feature branch',
      'id-namelessAsk whoever has the table to push it',
    ]);
    expect(dialog).toHaveTextContent('The push went through');
    expect(button('Pull')).toBeInTheDocument();
  });

  it('should offer Pull for a left out table', () => {
    render(<TableSyncDialog />);
    show({ missingTables: [table('orders', 'left_out')] });

    expect(button('Pull')).toBeInTheDocument();
  });

  it('should say a push of only left out tables went without them, and how to get them', () => {
    render(<TableSyncDialog />);
    show({ missingTables: [table('orders', 'left_out'), table('carts', 'left_out')] });

    expect(screen.getByRole('dialog', { name: 'Pushed without its tables' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'ordersPull this branch to update it',
      'cartsPull this branch to update it',
    ]);
  });

  it('should keep the missing title when a left out table comes with a missing one', () => {
    render(<TableSyncDialog />);
    show({ missingTables: [table('orders', 'left_out'), table('carts', 'not_in_git')] });

    expect(screen.getByRole('dialog', { name: 'Pushed, but some tables are missing' })).toBeInTheDocument();
  });

  it('should wait while a push asks about newer table changes', () => {
    render(<TableSyncDialog />);
    show({ missingTables: [table('orders', 'left_out')] });

    act(() => useWorkspaceBranchesStore.setState({ tablesBehindRequest: { answer: jest.fn() } } as never));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['dropped_in_git', 'not_in_git', 'on_default_only'])('should not offer Pull for %s', (reason) => {
    render(<TableSyncDialog />);
    show({ missingTables: [table('orders', reason)] });

    expect(screen.getByRole('dialog', { name: 'Pushed, but a table is missing' })).toBeInTheDocument();
    expect(button('Pull')).not.toBeInTheDocument();
  });
});

describe('after a pull that left tables alone', () => {
  it('should name each table with its message', () => {
    render(<TableSyncDialog />);
    show({ tableReport: [LEFT] });

    expect(screen.getByRole('dialog', { name: 'A table was not updated' })).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('ordersHas changes not yet pushed');
    expect(button('Review and pull')).toBeInTheDocument();
  });

  it('should show the push notice first, then the pull report', async () => {
    render(<TableSyncDialog />);
    show({ missingTables: [table('a', 'not_in_git')], tableReport: [LEFT] });
    expect(screen.getByRole('dialog', { name: 'Pushed, but a table is missing' })).toBeInTheDocument();

    await press('Close');

    expect(screen.getByRole('dialog', { name: 'A table was not updated' })).toBeInTheDocument();
  });
});

describe('closing and visibility', () => {
  it.each([
    ['Close', () => press('Close')],
    ['Escape', () => userEvent.keyboard('{Escape}')],
  ])('should only drop the notice on %s', async (_, close) => {
    render(<TableSyncDialog />);
    show({ tableReport: [LEFT] });

    await close();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useWorkspaceBranchesStore.getState().tableNotice).toBeNull();
    expect(pullWorkspace).not.toHaveBeenCalled();
  });

  it('should give focus back', async () => {
    render(
      <>
        <button>opener</button>
        <TableSyncDialog />
      </>
    );
    screen.getByRole('button', { name: 'opener' }).focus();
    show({ tableReport: [LEFT] });

    await press('Close');

    await waitFor(() => expect(screen.getByRole('button', { name: 'opener' })).toHaveFocus());
  });

  it.each([
    ['another branch', { currentBranch: { id: 'b1', name: 'feature' } }],
    ['a pull asking about drops', { tableDropRequest: { drops: [], answer: jest.fn() } }],
    ['a save still running', { tableNoticeHeld: true }],
  ])('should stay out of sight on %s', (_, state) => {
    useWorkspaceBranchesStore.setState(state);
    render(<TableSyncDialog />);
    show({ tableReport: [LEFT] });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('should show nothing to another user', () => {
    render(<TableSyncDialog />);
    show({ userId: 'user-2', tableReport: [LEFT] });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('should show nothing for another workspace', () => {
    render(<TableSyncDialog />);
    show({ organizationId: 'org-2', tableReport: [LEFT] });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('pulling from the notice', () => {
  const open = () => {
    render(<TableSyncDialog />);
    show({ tableReport: [LEFT] });
    return press('Review and pull');
  };

  it.each([
    ['a pull', {}, 'Pulling latest changes.'],
    ['no new commits', { upToDate: true }, 'Already up to date. There are no new commits on main to pull.'],
  ])('should close and say so after %s', async (_, result, message) => {
    pullWorkspace.mockResolvedValue(result);

    await open();

    expect(pullWorkspace).toHaveBeenCalledWith();
    expect(toast.success).toHaveBeenCalledWith(message);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('should stay when the pull is cancelled', async () => {
    pullWorkspace.mockResolvedValue({ cancelled: true });

    await open();

    expect(screen.getByRole('dialog', { name: 'A table was not updated' })).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('should toast a failure and stay', async () => {
    pullWorkspace.mockRejectedValue({ error: 'git unreachable' });

    await open();

    expect(toast.error).toHaveBeenCalledWith('git unreachable');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it.each([
    ['uncommitted changes', { code: 'UNCOMMITTED_CHANGES', resources: [{ name: 'app', type: 'app' }] }, /Uncommitted/],
    [
      'conflicts',
      {
        conflictGroups: [
          {
            type: 'app',
            conflictField: 'name',
            conflictKey: 'k',
            conflicts: [{ name: 'k', status: 'local', coRelationId: 'x' }],
          },
        ],
      },
      /Cannot pull branch/,
    ],
  ])('should hand over to the %s dialog', async (_, body, title) => {
    pullWorkspace.mockRejectedValue({ statusCode: 409, data: { message: JSON.stringify(body) } });

    await open();

    expect(await screen.findByRole('dialog')).toHaveTextContent(title);
    expect(screen.queryByText('A table was not updated')).not.toBeInTheDocument();
  });
});

it('should not come back after its conflicts are resolved', async () => {
  const resolveConflicts = jest.fn().mockResolvedValue({});
  useWorkspaceBranchesStore.setState({ actions: { ...actions, pullWorkspace, resolveConflicts } });
  pullWorkspace.mockRejectedValue({
    statusCode: 409,
    data: {
      message: JSON.stringify({
        conflictGroups: [
          {
            type: 'app',
            conflictField: 'name',
            conflictKey: 'k',
            conflicts: [
              { name: 'k', status: 'existing', coRelationId: 'x' },
              { name: 'k', status: 'incoming', coRelationId: 'y' },
            ],
          },
        ],
      }),
    },
  });
  render(<TableSyncDialog />);
  show({ tableReport: [LEFT] });
  await press('Review and pull');
  const sync = await screen.findByRole('button', { name: /^Sync selected/ });
  if (sync.hasAttribute('disabled')) await userEvent.click(screen.getAllByRole('checkbox')[0]);

  await userEvent.click(screen.getByRole('button', { name: 'Sync selected (1)' }));

  expect(resolveConflicts).toHaveBeenCalled();
  expect(useWorkspaceBranchesStore.getState().tableNotice).toBeNull();
  expect(sessionStorage.getItem('git_tables_notice')).toBeNull();
});

describe('a pull that brought tables', () => {
  const pull = async (body: object) => {
    server.use(http.post('*/workspace-branches/pull-app', () => HttpResponse.json(body)));
    queryClient.setQueryData(['tjdb', 'tables', 'org-1'], []);
    queryClient.setQueryData(['tjdb', 'columns', 't1'], []);
    await act(() => workspaceBranchesService.pullApp('app-1', 'b0', undefined, undefined, undefined));
  };
  const stale = (...key: string[]) => queryClient.getQueryState(['tjdb', ...key])?.isInvalidated;

  it('should read the Database page again', async () => {
    await pull({ broughtTables: true });

    await waitFor(() => expect(stale('columns', 't1')).toBe(true));
    expect(stale('tables', 'org-1')).toBe(true);
  });

  it('should leave it alone otherwise', async () => {
    await pull({ broughtTables: false });

    expect(stale('columns', 't1')).toBe(false);
    expect(stale('tables', 'org-1')).toBe(false);
  });
});

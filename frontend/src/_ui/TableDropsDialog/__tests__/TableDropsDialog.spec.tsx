// The question a pull asks before it drops tables.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AlertDialog from '@/_ui/AlertDialog';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { TableDropsDialog } from '..';

const ORDERS = {
  dropId: 'd1',
  tableId: 't1',
  name: 'orders',
  usedBy: [{ id: 'a1', name: 'Store front', type: 'app' }],
  keptIn: ['staging', 'production'],
};
const DRAFTS = { dropId: 'd2', tableId: 't2', name: 'drafts', usedBy: [], keptIn: [] };

const answer = jest.fn((confirmed: boolean) => {
  useWorkspaceBranchesStore.setState({ tableDropRequest: null });
  return confirmed;
});
const ask = (drops = [ORDERS, DRAFTS]) =>
  act(() => useWorkspaceBranchesStore.setState({ tableDropRequest: { drops, answer } }));

beforeEach(() => {
  answer.mockClear();
  useWorkspaceBranchesStore.setState({ tableDropRequest: null });
});

describe('TableDropsDialog', () => {
  it('should show nothing until a pull asks', () => {
    render(<TableDropsDialog />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('should name the tables, their apps and the environments that keep them', () => {
    render(<TableDropsDialog />);
    ask();

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Rows in development will be deleted');
    expect(dialog).toHaveTextContent('orders');
    expect(dialog).toHaveTextContent('Used by Store front');
    expect(dialog).toHaveTextContent('Staging and production keep their copy until you delete it');
    expect(dialog).toHaveTextContent('drafts');
    expect(dialog).toHaveTextContent(
      'Reverting the drop in git keeps a table only until the workspace that dropped it pushes its tables again'
    );
  });

  it('should confirm', async () => {
    render(<TableDropsDialog />);
    ask();

    await userEvent.click(screen.getByRole('button', { name: 'Pull and drop 2 tables' }));

    expect(answer.mock.calls).toEqual([[true]]);
  });

  it.each(['Cancel', 'Close'])('should cancel on %s', async (name) => {
    render(<TableDropsDialog />);
    ask([ORDERS]);
    expect(screen.getByRole('button', { name: 'Pull and drop 1 table' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name }));

    expect(answer.mock.calls).toEqual([[false]]);
  });

  it('should cancel on Escape', async () => {
    render(<TableDropsDialog />);
    ask();

    await userEvent.keyboard('{Escape}');

    expect(answer.mock.calls).toEqual([[false]]);
  });

  it('should cancel when it unmounts with a question open', () => {
    const { unmount } = render(<TableDropsDialog />);
    ask();

    unmount();

    expect(answer.mock.calls).toEqual([[false]]);
  });

  it('should keep Escape and Enter from the dialog under it', async () => {
    const closeUnder = jest.fn();
    const onDocumentKey = jest.fn();
    render(
      <>
        <AlertDialog show closeModal={closeUnder} title="Switch branch" customClassName="" dialogClassName="">
          under
        </AlertDialog>
        <TableDropsDialog />
      </>
    );
    ask();
    document.addEventListener('keydown', onDocumentKey);

    screen.getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.keyboard('{Enter}');
    ask();
    // react-bootstrap reads keyCode, which userEvent leaves at 0.
    // Aimed at the page, not the dialog: focus is lost there for a moment in a real browser.
    fireEvent.keyDown(document.body, { key: 'Escape', keyCode: 27 });
    document.removeEventListener('keydown', onDocumentKey);

    expect(onDocumentKey).not.toHaveBeenCalled();
    expect(closeUnder).not.toHaveBeenCalled();
    expect(answer.mock.calls).toEqual([[false], [false]]);
    // The same key does close the dialog under it once nothing is asked.
    fireEvent.keyDown(document.body, { key: 'Escape', keyCode: 27 });
    expect(closeUnder).toHaveBeenCalled();
  });
});

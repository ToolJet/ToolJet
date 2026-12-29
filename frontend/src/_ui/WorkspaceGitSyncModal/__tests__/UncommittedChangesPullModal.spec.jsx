// Open links in the blocked-pull modal must carry the pulled branch, so a new tab opens the
// resource on that branch rather than the user's last-used one (which another tab may have changed).
import React from 'react';
import { render, within } from '@testing-library/react';
import {
  UncommittedChangesPullModal,
  parseUncommittedChangesConflict,
} from '@/_ui/WorkspaceGitSyncModal/UncommittedChangesPullModal';

jest.mock('@/_helpers/utils', () => ({ getWorkspaceId: () => 'ws-1' }));

const resources = [
  { type: 'module', id: 'mod-id', name: 'module-1', slug: 'module-1' },
  { type: 'datasource', id: 'ds-id', name: 'postgres-1' },
];

// The modal renders in a portal and tags each Open link with data-cy.
const hrefOf = (cy) =>
  within(document.body)
    .getByText((_, el) => el?.getAttribute('data-cy') === cy)
    .getAttribute('href');

afterEach(() => window.history.replaceState(null, '', '/'));

test('each Open link carries the branch the pull was blocked on', () => {
  render(<UncommittedChangesPullModal show resources={resources} branchName="feat-branch-1" onClose={() => {}} />);

  expect(hrefOf('open-module-mod-id')).toBe('/ws-1/apps/module-1?branch=feat-branch-1');
  expect(hrefOf('open-datasource-ds-id')).toBe('/ws-1/data-sources/ds-id?branch=feat-branch-1');
});

test('the pulled branch wins over a different branch in the current URL', () => {
  window.history.replaceState(null, '', '/ws-1?branch=feat-branch-2');
  render(<UncommittedChangesPullModal show resources={resources} branchName="feat-branch-1" onClose={() => {}} />);

  expect(hrefOf('open-module-mod-id')).toBe('/ws-1/apps/module-1?branch=feat-branch-1');
});

test('without an explicit branch, falls back to the branch in the current URL', () => {
  window.history.replaceState(null, '', '/ws-1?branch=feat branch/1');
  render(<UncommittedChangesPullModal show resources={resources} onClose={() => {}} />);

  expect(hrefOf('open-module-mod-id')).toBe('/ws-1/apps/module-1?branch=feat%20branch%2F1');
});

describe('custom copy and actions', () => {
  const byDataCy = (cy) => within(document.body).getByText((_, el) => el?.getAttribute('data-cy') === cy);

  test('keeps the blocked-pull copy and "Read docs" by default', () => {
    render(<UncommittedChangesPullModal show resources={resources} onClose={() => {}} />);
    expect(byDataCy('uncommitted-changes-modal-title').textContent).toBe('Uncommitted changes detected');
    expect(byDataCy('uncommitted-changes-pull-read-docs-button')).toBeTruthy();
  });

  test('shows the given copy, list and secondary action, and wires both buttons', async () => {
    const onClose = jest.fn();
    const onTurnOn = jest.fn();
    render(
      <UncommittedChangesPullModal
        show
        resources={resources}
        branchName="main"
        title="Uncommitted changes will be locked out"
        description="Once branching is on, main becomes read-only."
        primaryLabel="Cancel"
        secondaryAction={{ label: 'Turn on anyway', onClick: onTurnOn }}
        onClose={onClose}
      />
    );
    expect(byDataCy('uncommitted-changes-modal-title').textContent).toBe('Uncommitted changes will be locked out');
    expect(within(document.body).getByText('Once branching is on, main becomes read-only.')).toBeTruthy();
    expect(hrefOf('open-module-mod-id')).toBe('/ws-1/apps/module-1?branch=main');

    byDataCy('uncommitted-changes-secondary-button').click();
    byDataCy('uncommitted-changes-pull-understand-button').click();
    expect(onTurnOn).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// Every pull that can be blocked (workspace pull, pull inside an app, a version pull from the
// version dropdown) reads the same 409, rejected by handleResponse as { error, data, statusCode }.
describe('parseUncommittedChangesConflict', () => {
  const blocked = (body) => {
    const message = JSON.stringify(body);
    return { error: message, data: { statusCode: 409, message }, statusCode: 409 };
  };

  test('returns the resources a pull was blocked on', () => {
    expect(parseUncommittedChangesConflict(blocked({ code: 'UNCOMMITTED_CHANGES', resources }))).toEqual(resources);
  });

  test('returns null for any other error', () => {
    expect(
      parseUncommittedChangesConflict({ error: 'Failed to clone', data: { message: 'Failed to clone' } })
    ).toBeNull();
    expect(parseUncommittedChangesConflict(blocked({ code: 'MERGE_CONFLICT', resources }))).toBeNull();
    expect(parseUncommittedChangesConflict(undefined)).toBeNull();
  });
});

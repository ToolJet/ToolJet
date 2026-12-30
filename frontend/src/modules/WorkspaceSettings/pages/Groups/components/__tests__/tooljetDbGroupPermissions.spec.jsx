import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { render, screen, waitFor, userEvent, act, fireEvent } from '@/test/test-utils';
import { server } from '@/test/msw/server';
import config from 'config';
import BaseManageGroupPermissionResources from '../BaseManageGroupPermissionResources/BaseManageGroupPermissionResources';
import ManageGranularAccess from '../BaseManageGranularAccess/BaseManageGranularAccess';
import ManageGroupPermissions from '../BaseManageGroupPermissions/BaseManageGroupPermissions';
import { RESOURCE_TYPE } from '../../constants';

// The import graph reaches the whole app (circular through @/_services). Keep the real
// group-permission service and response handling so MSW sees the real requests; stub the unrelated rest.
jest.mock('@/_services', () => ({
  groupPermissionV2Service: jest.requireActual('@/_services/groupPermission.v2.service').groupPermissionV2Service,
  authenticationService: { currentSessionValue: { admin: true } },
}));
jest.mock('@/_helpers', () => ({
  authHeader: () => ({ 'Content-Type': 'application/json' }),
  ...jest.requireActual('@/_helpers/handle-response'),
}));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/_components', () => ({
  FilterPreview: () => null,
  MultiSelectUser: () => null,
  ConfirmDialog: () => null,
}));
jest.mock('@/_components/SearchBox', () => ({ SearchBox: () => null }));
jest.mock('@/_components/ToolTip', () => ({ ToolTip: ({ children }) => children }));
jest.mock('@/modules/common/components', () => ({ EditRoleErrorModal: () => null, Loader: () => null }));
jest.mock('../ManageGranularAccess', () => () => null);
jest.mock('../ManageGroupPermissionResources', () => () => null);
jest.mock(
  '@/_components/OverflowTooltip',
  () =>
    ({ children }) =>
      children
);
jest.mock('../ChangeRoleModal', () => () => null);
jest.mock('../BaseManageGroupPermissionResources/VirtualizedUserList', () => () => null);
// Edition-registry wrappers: resolving them loads the whole app through componentRegistry.
jest.mock('../DataSourcePermissionsUI', () => () => null);
jest.mock('../WorkflowPermissionsUI', () => () => null);
jest.mock('../ModulePermissionsUI', () => () => null);
jest.mock('../AppPromoteReleasePermissionsUI', () => () => null);
// The access-level controls and the separate Create and Delete boxes are the EE ones.
jest.mock('config', () => ({
  ...jest.requireActual('config'),
  TOOLJET_EDITION: 'ee',
}));

describe('Granular access', () => {
  // Keep the real group-permission service so MSW sees the real routes; stub the unrelated rest.
  // The access-level controls are the EE ones.
  const API = 'http://localhost:3000/api/v2/group-permissions';
  const GROUP_ID = 'group-1';
  const BaseManageGranularAccess = ManageGranularAccess.WrappedComponent;
  const TABLE_OPTIONS = ['orders', 'users', 'invoices'].map((name) => ({ name, value: `table-${name}`, label: name }));

  const captureRequest = (method, path) => {
    const seen = jest.fn();
    server.use(
      http[method](`${API}${path}`, async ({ request }) => {
        seen(await request.json());
        return HttpResponse.json({});
      })
    );
    return seen;
  };

  // The "Add permission" menu is a click-triggered overlay jsdom does not open, so the modal is opened
  // through the component; everything inside the modal is driven like a user.
  async function renderAccess({ groupName = 'builder-tables', openWith } = {}) {
    server.use(
      http.get(`${API}/${GROUP_ID}/granular-permissions`, () => HttpResponse.json([])),
      http.get(`${API}/granular-permissions/addable-apps`, () => HttpResponse.json([]))
    );
    const ref = React.createRef();
    const access = (addableTooljetDbTables) => (
      <BaseManageGranularAccess
        ref={ref}
        t={(_key, fallback) => fallback}
        groupPermissionId={GROUP_ID}
        groupPermission={{ name: groupName }}
        isFeatureEnabled
        isBasicPlan={false}
        resourcesOptions={[RESOURCE_TYPE.APPS, RESOURCE_TYPE.TOOLJET_DB_TABLES]}
        addableTooljetDbTables={addableTooljetDbTables}
        updateParentState={jest.fn()}
      />
    );
    // The EE wrapper passes the addable tables once its request settles.
    const { rerender } = render(access([]));
    rerender(access(TABLE_OPTIONS));
    await screen.findByText('No permissions added yet');
    act(() => openWith(ref.current));
    await screen.findByRole('checkbox', { name: /Restrict query run/ });
  }

  const openAdd = (component) => component.openAddPermissionModal(RESOURCE_TYPE.TOOLJET_DB_TABLES);
  const nameInput = () => document.querySelector('[data-cy="permission-name-input"]');
  const radio = (dataCy) => document.querySelector(`[data-cy="${dataCy}"]`);

  // The table picker keeps picked tables in its menu, so clicking one there picks or unpicks it.
  async function toggleTable(tableName) {
    const menuOption = () =>
      [...document.querySelectorAll('.select-option')].find((node) => node.textContent === tableName);
    // The environment picker comes first; the table picker is the last select in the modal.
    const tablePicker = [...document.querySelectorAll('input[id^="react-select"]')].pop();
    if (!menuOption()) fireEvent.keyDown(tablePicker, { key: 'ArrowDown' });
    await userEvent.click(await waitFor(() => menuOption() || Promise.reject(new Error(`no option ${tableName}`))));
  }

  describe('BaseManageGranularAccess for the ToolJet Database', () => {
    it('should add Build with on all tables by default', async () => {
      const created = captureRequest('post', `/${GROUP_ID}/granular-permissions/tooljet-db`);
      await renderAccess({ openWith: openAdd });

      await userEvent.type(nameInput(), 'Tables');
      await userEvent.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() =>
        expect(created).toHaveBeenCalledWith({
          name: 'Tables',
          type: 'tooljet_db_table',
          groupId: GROUP_ID,
          isAll: true,
          createResourcePermissionObject: {
            action: { canEdit: false, canUse: true, canRunQuery: true },
            resourcesToAdd: [],
          },
        })
      );
    });

    it('should add the picked tables for Custom', async () => {
      const created = captureRequest('post', `/${GROUP_ID}/granular-permissions/tooljet-db`);
      await renderAccess({ openWith: openAdd });

      await userEvent.type(nameInput(), 'Orders');
      await userEvent.click(radio('custom-radio'));
      await toggleTable('orders');
      await userEvent.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() =>
        expect(created).toHaveBeenCalledWith(
          expect.objectContaining({
            isAll: false,
            createResourcePermissionObject: expect.objectContaining({ resourcesToAdd: [{ tableId: 'table-orders' }] }),
          })
        )
      );
    });

    it('should send only the added and removed tables when a Custom row changes', async () => {
      const updated = captureRequest('put', '/granular-permissions/tooljet-db/grant-2');
      await renderAccess({
        openWith: (component) =>
          component.openEditPermissionModal({
            id: 'grant-2',
            name: 'Orders',
            type: 'tooljet_db_table',
            isAll: false,
            tooljetDbTablesGroupPermission: {
              canEdit: true,
              canUse: false,
              canRunQuery: true,
              groupTooljetDbTables: [
                { id: 'pick-orders', tableId: 'table-orders', table: { id: 'table-orders', tableName: 'orders' } },
                { id: 'pick-users', tableId: 'table-users', table: { id: 'table-users', tableName: 'users' } },
              ],
            },
          }),
      });

      await toggleTable('users');
      await toggleTable('invoices');
      await userEvent.click(screen.getByRole('button', { name: 'Update' }));

      await waitFor(() =>
        expect(updated).toHaveBeenCalledWith(
          expect.objectContaining({
            isAll: false,
            resourcesToAdd: [{ tableId: 'table-invoices' }],
            resourcesToDelete: [{ id: 'pick-users' }],
          })
        )
      );
    });

    it('should offer only Restrict query run to the end-user group', async () => {
      const created = captureRequest('post', `/${GROUP_ID}/granular-permissions/tooljet-db`);
      await renderAccess({ groupName: 'end-user', openWith: openAdd });

      expect(radio('edit-permission-radio')).toBeDisabled();
      expect(radio('build-with-tjdb-radio')).toBeDisabled();
      expect(radio('edit-permission-radio')).not.toBeChecked();
      expect(radio('build-with-tjdb-radio')).not.toBeChecked();

      await userEvent.type(nameInput(), 'Locked tables');
      await userEvent.click(screen.getByRole('checkbox', { name: /Restrict query run/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() =>
        expect(created).toHaveBeenCalledWith(
          expect.objectContaining({
            createResourcePermissionObject: expect.objectContaining({
              action: { canEdit: false, canUse: false, canRunQuery: false },
            }),
          })
        )
      );
    });

    it('should save changed access levels of an existing row', async () => {
      const updated = captureRequest('put', '/granular-permissions/tooljet-db/grant-1');
      await renderAccess({
        openWith: (component) =>
          component.openEditPermissionModal({
            id: 'grant-1',
            name: 'Tables',
            type: 'tooljet_db_table',
            isAll: true,
            tooljetDbTablesGroupPermission: { canEdit: true, canUse: false, canRunQuery: true },
          }),
      });

      await userEvent.click(radio('build-with-tjdb-radio'));
      await userEvent.click(screen.getByRole('checkbox', { name: /Restrict query run/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Update' }));

      await waitFor(() =>
        expect(updated).toHaveBeenCalledWith(
          expect.objectContaining({ isAll: true, actions: { canEdit: false, canUse: true, canRunQuery: false } })
        )
      );
    });
  });
});

describe('Workspace permissions', () => {
  // The component's import graph reaches the whole app (circular through @/_services). Keep the real
  // group-permission service and response handling so MSW sees the real requests; stub the unrelated rest.
  // Edition-registry wrappers: resolving them loads the whole app through componentRegistry.
  const API = 'http://localhost:3000/api/v2/group-permissions';
  const GROUP_ID = 'builder-group-id';

  const builderGroup = { id: GROUP_ID, name: 'builder', type: 'default', tjdbCreate: true, tjdbDelete: true };

  function useGroupHandlers(group, onUpdate = jest.fn()) {
    server.use(
      http.get(`${API}/${GROUP_ID}`, () => HttpResponse.json({ group, isBuilderLevel: true })),
      http.get(`${API}/${GROUP_ID}/users`, () => HttpResponse.json([])),
      http.put(`${API}/${GROUP_ID}`, async ({ request }) => {
        onUpdate(await request.json());
        return HttpResponse.json({});
      })
    );
    return onUpdate;
  }

  function renderPermissions() {
    return render(
      <BaseManageGroupPermissionResources
        groupPermissionId={GROUP_ID}
        selectedGroup="Builder"
        roleOptions={[]}
        darkMode={false}
        updateGroupName={jest.fn()}
        featureAccess={{
          licenseStatus: { isExpired: false, isLicenseValid: true },
          plan: 'enterprise',
          customGroups: true,
        }}
      />
    );
  }

  describe('BaseManageGroupPermissionResources | ToolJet Database row', () => {
    afterEach(() => {
      config.TOOLJET_EDITION = 'ee';
    });

    it('should show separate Create and Delete boxes with their state in EE', async () => {
      useGroupHandlers({ ...builderGroup, tjdbDelete: false });

      renderPermissions();

      expect(await screen.findByRole('checkbox', { name: /Create tables in this workspace/ })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: /Delete any table in this workspace/ })).not.toBeChecked();
      expect(screen.queryByRole('checkbox', { name: /^Create\/Delete/ })).not.toBeInTheDocument();
    });

    it.each([
      ['Create tables in this workspace', { tjdbCreate: false }],
      ['Delete any table in this workspace', { tjdbDelete: false }],
    ])('should save only that permission when toggling "%s" in EE', async (label, expectedBody) => {
      const onUpdate = useGroupHandlers(builderGroup);
      renderPermissions();

      await userEvent.click(await screen.findByRole('checkbox', { name: new RegExp(label) }));

      await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining(expectedBody)));
      expect(Object.keys(onUpdate.mock.calls[0][0])).not.toContain(
        Object.keys(expectedBody)[0] === 'tjdbCreate' ? 'tjdbDelete' : 'tjdbCreate'
      );
    });

    it('should show one combined box in CE that saves Create and Delete together', async () => {
      config.TOOLJET_EDITION = 'ce';
      const onUpdate = useGroupHandlers(builderGroup);
      renderPermissions();

      // Table edits are per table now, so the box must not claim "Update".
      const combined = await screen.findByRole('checkbox', {
        name: 'Create/Delete Create and delete tables in this workspace',
      });
      expect(combined).toBeChecked();
      expect(screen.queryByRole('checkbox', { name: /^Create Create tables/ })).not.toBeInTheDocument();

      await userEvent.click(combined);

      await waitFor(() =>
        expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ tjdbCreate: false, tjdbDelete: false }))
      );
    });
  });
});

describe('Duplicate group', () => {
  const API = 'http://localhost:3000/api/v2/group-permissions';
  const BaseManageGroupPermissions = ManageGroupPermissions.WrappedComponent;
  const EE_OPTIONS = {
    addPermission: true,
    addApps: true,
    addUsers: true,
    addGroupAdmins: true,
    addDataSource: true,
    addTooljetDb: true,
  };

  // The group menu is a hover overlay; the dialog is opened through the component, then driven like a user.
  async function openDuplicateDialog() {
    const sent = jest.fn();
    server.use(
      http.get(API, () => HttpResponse.json({ groupPermissions: [{ id: 'copy-id', name: 'copy', type: 'custom' }] })),
      http.post(`${API}/group-1/duplicate`, async ({ request }) => {
        sent(await request.json());
        return HttpResponse.json({ id: 'copy-id', name: 'copy' });
      })
    );
    const ref = React.createRef();
    render(
      <BaseManageGroupPermissions
        ref={ref}
        t={(_key, fallback) => fallback}
        groupDuplicateOption={EE_OPTIONS}
        featureAccess={{ licenseStatus: { isLicenseValid: true } }}
        isFeatureEnabled
        darkMode={false}
      />
    );
    act(() => ref.current.showDuplicateDiologBox('group-1'));
    await screen.findByText('Duplicate the following parts of the group');
    return sent;
  }

  const tooljetDbBox = () => document.querySelector('[data-cy="tooljet-database-check-input"]');

  describe('BaseManageGroupPermissions | ToolJet Database option', () => {
    it('should offer ToolJet Database as its own part, ticked by default', async () => {
      await openDuplicateDialog();

      expect(screen.getByText('ToolJet Database')).toBeInTheDocument();
      expect(tooljetDbBox()).toBeChecked();
    });

    it('should send the ToolJet Database choice apart from data sources', async () => {
      const sent = await openDuplicateDialog();

      await userEvent.click(tooljetDbBox());
      await userEvent.click(document.querySelector('[data-cy="confirm-button"]'));

      await waitFor(() =>
        expect(sent).toHaveBeenCalledWith(expect.objectContaining({ addDataSource: true, addTooljetDb: false }))
      );
    });
  });
});

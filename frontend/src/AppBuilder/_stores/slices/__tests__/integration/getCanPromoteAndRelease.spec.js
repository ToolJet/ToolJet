/**
 * Promote and Release on a module need module Edit and the module_promote / module_release flags.
 */
import { act } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { authenticationService } from '@/_services';

const MODULE_ID = 'module-1';

const openModule = ({ editable = false, userPermissions = {} }) => {
  jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue({
    current_user: { id: 'builder-1' },
    user_permissions: userPermissions,
    module_group_permissions: {
      is_all_editable: false,
      editable_apps_id: editable ? [MODULE_ID] : [],
      viewable_apps_id: editable ? [] : [MODULE_ID],
    },
  });
  act(() => {
    useStore.setState((state) => {
      state.isEditorReadOnly = !editable;
      state.appStore.modules.canvas.app = { appId: MODULE_ID, appType: 'module' };
    });
  });
};

afterEach(() => jest.restoreAllMocks());

test('disables module promote without module_promote', () => {
  openModule({ editable: true, userPermissions: { module_release: true } });

  expect(useStore.getState().getCanPromoteAndRelease().isPromoteVersionEnabled).toBe(false);
});

test('enables module promote with module_promote and module edit', () => {
  openModule({ editable: true, userPermissions: { module_promote: true } });

  expect(useStore.getState().getCanPromoteAndRelease().isPromoteVersionEnabled).toBe(true);
});

test('disables module release for Build-with users', () => {
  openModule({ editable: false, userPermissions: { module_release: true } });

  expect(useStore.getState().getCanPromoteAndRelease().isReleaseVersionEnabled).toBe(false);
});

describe('workflows', () => {
  const WORKFLOW_ID = 'workflow-1';

  const openWorkflow = ({ editable = false, admin = false, userPermissions = {} }) => {
    jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue({
      admin,
      current_user: { id: 'builder-1' },
      user_permissions: userPermissions,
      app_group_permissions: { is_all_editable: true, editable_apps_id: [] },
      workflow_group_permissions: {
        is_all_editable: false,
        editable_workflows_id: editable ? [WORKFLOW_ID] : [],
        executable_workflows_id: editable ? [] : [WORKFLOW_ID],
      },
    });
    act(() => {
      useStore.setState((state) => {
        state.isEditorReadOnly = false;
        state.appId = WORKFLOW_ID;
        state.appStore.modules.workflow = { app: { appId: WORKFLOW_ID } };
      });
    });
  };

  afterEach(() => {
    act(() => {
      useStore.setState((state) => {
        delete state.appStore.modules.workflow;
        state.appId = null;
      });
    });
  });

  test('enables workflow promote and release with the workflow flags and Edit on this workflow', () => {
    openWorkflow({ editable: true, userPermissions: { workflow_promote: true, workflow_release: true } });

    expect(useStore.getState().getCanPromoteAndRelease()).toMatchObject({
      isPromoteVersionEnabled: true,
      isReleaseVersionEnabled: true,
    });
  });

  test('ignores the app flags in the workflow editor', () => {
    openWorkflow({ editable: true, userPermissions: { app_promote: true, app_release: true } });

    expect(useStore.getState().getCanPromoteAndRelease()).toMatchObject({
      isPromoteVersionEnabled: false,
      isReleaseVersionEnabled: false,
    });
  });

  test('disables workflow promote and release without Edit on this workflow', () => {
    openWorkflow({ editable: false, userPermissions: { workflow_promote: true, workflow_release: true } });

    expect(useStore.getState().getCanPromoteAndRelease()).toMatchObject({
      isPromoteVersionEnabled: false,
      isReleaseVersionEnabled: false,
    });
  });

  test('enables workflow promote and release for admins without the flags', () => {
    openWorkflow({ admin: true });

    expect(useStore.getState().getCanPromoteAndRelease()).toMatchObject({
      isPromoteVersionEnabled: true,
      isReleaseVersionEnabled: true,
    });
  });
});

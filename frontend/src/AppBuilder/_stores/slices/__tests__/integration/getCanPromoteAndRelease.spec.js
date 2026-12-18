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

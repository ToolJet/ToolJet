import React, { useEffect } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import AppPermissionsModal from '@/modules/Appbuilder/components/AppPermissionsModal';
import { appPermissionService } from '@/_services';
import { isComponentMenuTargetValid } from './componentMenuActions';

// Mounted once at editor level, so closing the context menu or Properties panel
// cannot unmount the dialog or change the component whose permissions are saved.
export default function ComponentPermissionDialog({ darkMode }) {
  const target = useStore((state) => state.componentPermissionTarget);
  const close = useStore((state) => state.setComponentPermissionTarget);
  const valid = useStore(
    (state) =>
      isComponentMenuTargetValid(state, target) &&
      !state.getShouldFreeze() &&
      Boolean(state.license?.featureAccess?.appPermissionComponent)
  );
  const name = useStore((state) =>
    valid ? state.getCurrentPageComponents(target.moduleId)?.[target.componentId]?.component.name : ''
  );
  useEffect(() => {
    if (target && !valid) close(null);
  }, [target, valid, close]);
  if (!target || !valid) return null;
  const guarded =
    (operation) =>
    (...args) => {
      const state = useStore.getState();
      if (
        !isComponentMenuTargetValid(state, target) ||
        state.getShouldFreeze() ||
        !state.license?.featureAccess?.appPermissionComponent
      )
        return Promise.reject(new Error('Component is no longer editable.'));
      return operation(...args);
    };
  return (
    <AppPermissionsModal
      modalType="component"
      resourceId={target.componentId}
      resourceName={name}
      showModal={true}
      toggleModal={(open) => {
        if (!open) close(null);
      }}
      darkMode={darkMode}
      fetchPermission={(id, appId) => appPermissionService.getComponentPermission(appId, id)}
      createPermission={guarded((id, appId, body) => appPermissionService.createComponentPermission(appId, id, body))}
      updatePermission={guarded((id, appId, body) => appPermissionService.updateComponentPermission(appId, id, body))}
      deletePermission={guarded((id, appId) => appPermissionService.deleteComponentPermission(appId, id))}
      onSuccess={(data) => {
        const state = useStore.getState();
        if (isComponentMenuTargetValid(state, target)) state.setComponentPermission(target.componentId, data);
      }}
    />
  );
}

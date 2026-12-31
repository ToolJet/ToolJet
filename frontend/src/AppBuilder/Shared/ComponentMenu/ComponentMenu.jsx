import React, { useEffect, useId } from 'react';
import { Copy, LockKeyhole, PencilRuler, SquareDashedMousePointer, Trash, Waypoints } from 'lucide-react';
import useStore from '@/AppBuilder/_stores/store';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { copyComponents } from '@/AppBuilder/AppCanvas/copyPasteWidgetsUtils';
import { goToModule } from '@/AppBuilder/RightSideBar/Inspector/Utils';
import { isComponentMenuTargetValid } from './componentMenuActions';
import { DropdownMenuItem } from '@/components/ui/Rocket/DropdownMenu/DropdownMenu';

export default function ComponentMenu({ target, onClose, showProperties = true }) {
  const reasonId = useId();
  const valid = useStore((state) => isComponentMenuTargetValid(state, target));
  const component = useStore((state) =>
    valid ? state.getCurrentPageComponents(target.moduleId)?.[target.componentId]?.component : null
  );
  const frozen = useStore((state) => state.getShouldFreeze());
  const canManagePermission = useStore((state) => Boolean(state.license?.featureAccess?.appPermissionComponent));

  useEffect(() => {
    if (!valid) onClose();
  }, [valid, onClose]);
  if (!valid) return null;

  // Menu lifecycle checks live here; editability is enforced by the action itself.
  const act = (action) => {
    const state = useStore.getState();
    if (!isComponentMenuTargetValid(state, target)) {
      onClose();
      return;
    }
    action(state);
    onClose();
  };
  const actions = [
    ...(showProperties
      ? [['properties', 'Open properties', PencilRuler, () => act((s) => s.requestComponentProperties(target))]]
      : []),
    ['inspect', 'Open inspector', SquareDashedMousePointer, () => act((s) => s.setComponentToInspect(component.name))],
    [
      'dependencies',
      'View dependencies',
      Waypoints,
      () => act((s) => s.setEntityToViewDependencies({ kind: 'component', id: target.componentId })),
    ],
    [
      'duplicate',
      'Duplicate',
      Copy,
      () => act(() => copyComponents({ isCloning: true, componentIds: [target.componentId] })),
      frozen,
    ],
    [
      'permission',
      'Component permission',
      LockKeyhole,
      () => act((s) => s.setComponentPermissionTarget(target)),
      frozen || !canManagePermission,
    ],
    ...(component.component === 'ModuleViewer'
      ? [
          [
            'edit-module',
            'Edit module',
            PencilRuler,
            () => act(() => goToModule(component.definition?.properties?.moduleAppId?.value)),
          ],
        ]
      : []),
    ['delete', 'Delete', Trash, () => act((s) => s.setWidgetDeleteConfirmation(true, [target.componentId])), frozen],
  ];
  return (
    <div role="group" aria-label="Component options" className="tw-min-w-56">
      {actions.map(([key, label, Icon, onClick, disabled]) => (
        <DropdownMenuItem
          key={key}
          disabled={disabled}
          aria-label={label}
          aria-describedby={disabled ? `${reasonId}-${frozen ? 'readonly' : 'license'}` : undefined}
          onSelect={onClick}
          destructive={key === 'delete'}
          className={key === 'delete' ? 'tw-text-editor-text-danger focus:tw-text-editor-text-danger' : undefined}
          data-cy={`component-inspector-${key}-button`}
          icon={
            <Icon
              size={16}
              color={key === 'delete' ? 'var(--icon-danger)' : 'var(--component-menu-icon, var(--icon-strong))'}
            />
          }
          title={
            disabled
              ? key === 'permission' && !canManagePermission
                ? 'Component permissions require an upgraded plan.'
                : 'This version is read-only.'
              : undefined
          }
        >
          <span className="component-menu-label">{label}</span>
          {key === 'permission' && !canManagePermission && (
            <span aria-hidden="true" data-upgrade-cue>
              <SolidIcon width={16} name="enterprisecrown" />
            </span>
          )}
        </DropdownMenuItem>
      ))}
      {(frozen || !canManagePermission) && (
        <div className="component-menu-explanations tw-text-text-secondary tw-text-xs tw-px-2 tw-py-1">
          {frozen && <div id={`${reasonId}-readonly`}>This version is read-only.</div>}
          {!canManagePermission && (
            <div id={`${reasonId}-license`}>Component permissions require an upgraded plan.</div>
          )}
        </div>
      )}
    </div>
  );
}

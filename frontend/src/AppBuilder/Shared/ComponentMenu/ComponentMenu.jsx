import React, { useEffect, useRef } from 'react';
import { Copy, LockKeyhole, PencilRuler, SquareDashedMousePointer, SquarePen, Trash, Waypoints } from 'lucide-react';
import useStore from '@/AppBuilder/_stores/store';
import { copyComponents } from '@/AppBuilder/AppCanvas/copyPasteWidgetsUtils';
import { goToModule } from '@/AppBuilder/RightSideBar/Inspector/Utils';
import { isComponentMenuTargetValid } from './componentMenuActions';
import { DropdownMenuItem } from '@/components/ui/Rocket/DropdownMenu/DropdownMenu';

export default function ComponentMenu({ target, onClose, onRename }) {
  const root = useRef(null);
  const valid = useStore((state) => isComponentMenuTargetValid(state, target));
  const component = useStore((state) =>
    valid ? state.getCurrentPageComponents(target.moduleId)?.[target.componentId]?.component : null
  );
  const frozen = useStore((state) => state.getShouldFreeze());
  const canManagePermission = useStore((state) => Boolean(state.license?.featureAccess?.appPermissionComponent));

  useEffect(() => {
    if (!valid) onClose();
  }, [valid, onClose]);
  useEffect(() => {
    root.current?.querySelector('[role=menuitem]:not([data-disabled])')?.focus();
  }, []);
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
    ['properties', 'Open properties', PencilRuler, () => act((s) => s.requestComponentProperties(target))],
    ['inspect', 'Open inspector', SquareDashedMousePointer, () => act((s) => s.setComponentToInspect(component.name))],
    [
      'dependencies',
      'View dependencies',
      Waypoints,
      () => act((s) => s.setEntityToViewDependencies({ kind: 'component', id: target.componentId })),
    ],
    // Rename edits the Inspector's name field, so only the ellipsis entry supplies it.
    ...(onRename ? [['rename', 'Rename', SquarePen, () => act(onRename), frozen]] : []),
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
    <div ref={root} role="group" aria-label="Component options" className="tw-min-w-56">
      {actions.map(([key, label, Icon, onClick, disabled]) => (
        <DropdownMenuItem
          key={key}
          disabled={disabled}
          onSelect={onClick}
          destructive={key === 'delete'}
          className={key === 'delete' ? 'tw-text-editor-text-danger focus:tw-text-editor-text-danger' : undefined}
          data-cy={`component-inspector-${key}-button`}
          icon={<Icon size={16} color={key === 'delete' ? 'var(--icon-danger)' : 'var(--icon-strong)'} />}
          title={
            disabled
              ? key === 'permission' && !canManagePermission
                ? 'Component permissions require an upgraded plan.'
                : 'This version is read-only.'
              : undefined
          }
        >
          {label}
        </DropdownMenuItem>
      ))}
    </div>
  );
}

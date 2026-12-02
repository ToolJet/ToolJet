import React, { useEffect, useRef } from 'react';
import { Copy, LockKeyhole, PencilRuler, SquareDashedMousePointer, SquarePen, Trash, Waypoints } from 'lucide-react';
import useStore from '@/AppBuilder/_stores/store';
import { copyComponents } from '@/AppBuilder/AppCanvas/copyPasteWidgetsUtils';
import { goToModule } from '@/AppBuilder/RightSideBar/Inspector/Utils';
import { isComponentMenuTargetValid } from './componentMenuActions';
import './componentContextMenu.scss';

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
    root.current?.querySelector('button:not(:disabled)')?.focus();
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
  const onKeyDown = (event) => {
    // Focused menu keys must not reach document-level canvas shortcuts.
    event.stopPropagation();
    if (event.key === 'Tab') {
      onClose();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    const buttons = Array.from(root.current.querySelectorAll('button:not(:disabled)'));
    const index = buttons.indexOf(document.activeElement);
    let next;
    if (event.key === 'ArrowDown') next = (index + 1) % buttons.length;
    if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = buttons.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      buttons[next]?.focus();
    }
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
    <div
      ref={root}
      role="menu"
      aria-label="Component options"
      className="list-item-popover-body tw-min-w-56"
      onKeyDown={onKeyDown}
    >
      {actions.map(([key, label, Icon, onClick, disabled]) => (
        <button
          key={key}
          type="button"
          role="menuitem"
          tabIndex={-1}
          disabled={disabled}
          onClick={onClick}
          data-cy={`component-inspector-${key}-button`}
          title={
            disabled
              ? key === 'permission' && !canManagePermission
                ? 'Component permissions require an upgraded plan.'
                : 'This version is read-only.'
              : undefined
          }
          className={`list-item-popover-option tw-border-0 tw-bg-transparent tw-w-full tw-text-left ${key === 'delete' ? 'tw-text-editor-text-danger' : ''} ${disabled ? 'color-disabled' : ''}`}
        >
          <span className="list-item-popover-menu-option-icon">
            <Icon size={16} color={key === 'delete' ? 'var(--icon-danger)' : 'var(--icon-strong)'} aria-hidden="true" />
          </span>
          <span className="list-item-option-menu-label">{label}</span>
        </button>
      ))}
    </div>
  );
}

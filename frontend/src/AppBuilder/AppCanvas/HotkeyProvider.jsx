import React, { useRef } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import useStore from '@/AppBuilder/_stores/store';
import { pasteComponents, copyComponents } from './copyPasteWidgetsUtils';
import useKeyHooks, { isFromShadowTree } from '@/_hooks/useKeyHooks';
import { shallow } from 'zustand/shallow';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useCodeMode } from '@/AppBuilder/_helpers/codeModeHooks';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import { isInspectorPopoverOpen } from '@/AppBuilder/_stores/slices/gridSlice';
import { isModuleContainer } from '@/AppBuilder/_helpers/isModuleContainer';

export const HotkeyProvider = ({ children, mode, currentLayout, canvasMaxWidth, isModuleMode }) => {
  const { isModuleEditor, moduleId } = useModuleContext();
  const codeMode = useCodeMode(moduleId);
  const canvasRef = useRef(null);
  const focusedParentId = useStore((state) => state.focusedParentId, shallow);
  const handleUndo = useStore((state) => state.handleUndo);
  const handleRedo = useStore((state) => state.handleRedo);
  const setWidgetDeleteConfirmation = useStore((state) => state.setWidgetDeleteConfirmation);
  const moveComponentPosition = useStore((state) => state.moveComponentPosition, shallow);
  const shouldFreeze = useStore((state) => state.getShouldFreeze(false, isModuleEditor));
  const isEditorReadOnly = useStore((state) => state.isEditorReadOnly);
  const enableReleasedVersionPopupState = useStore((state) => state.enableReleasedVersionPopupState, shallow);
  const clearSelectedComponents = useStore((state) => state.clearSelectedComponents, shallow);
  const getSelectedComponents = useStore((state) => state.getSelectedComponents, shallow);
  const setSelectedComponents = useStore((state) => state.setSelectedComponents, shallow);
  const containerChildrenMapping = useStore((state) => state.containerChildrenMapping, shallow);
  const getComponentTypeFromId = useStore((state) => state.getComponentTypeFromId, shallow);
  // Canvas shortcuts must stand down while a delete dialog owns the screen. Two concrete
  // problems otherwise, because setWidgetDeleteConfirmation defaults `targets` to null and
  // DeleteWidgetConfirmation falls back to the live canvas selection:
  //  - Backspace re-fires the action and silently retargets an open dialog (a delete started
  //    from the sidebar inspector for one component would delete the canvas selection instead)
  //  - Escape clears the selection out from under a dialog that has no explicit targets,
  //    leaving it confirming "Delete 0 components?"
  const isDeleteDialogOpen = useStore(
    (state) => Boolean(state.showWidgetDeleteConfirmation) || Boolean(state.queryPanel?.deletingQueryId)
  );
  // A full-screen view covering the editor; its keys must not move, delete or undo what is underneath.
  const overlayOpen = useStore((state) => state.isEditorOverlayOpen);

  useHotkeys(
    'meta+z, control+z',
    (e) => {
      if (!isEditorReadOnly) handleUndo(e);
    },
    { enabled: mode === 'edit' && !overlayOpen, ignoreEventWhen: isFromShadowTree }
  );
  useHotkeys(
    'meta+shift+z, control+shift+z',
    (e) => {
      if (!isEditorReadOnly) handleRedo(e);
    },
    { enabled: mode === 'edit' && !overlayOpen, ignoreEventWhen: isFromShadowTree }
  );

  const paste = async () => {
    if (isModuleEditor && !focusedParentId) return;
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        const cliptext = await navigator.clipboard.readText();
        await pasteComponents(focusedParentId === 'canvas' ? undefined : focusedParentId, JSON.parse(cliptext));
      } catch (err) {
        console.log(err);
      }
    } else {
      console.log('Clipboard API is not available in this browser.');
    }
  };

  const handleEscapeKeyPress = (event) => {
    // A Radix layer (component menu, inspector popover) that dismissed itself on this Escape prevents
    // its default, and in a browser it has already unmounted by now, so the DOM check alone misses it.
    if (event?.defaultPrevented || isInspectorPopoverOpen()) return;
    clearSelectedComponents();
    const { activeRightSideBarTab, isRightSidebarOpen, setRightSidebarOpen } = useStore.getState();
    if (isRightSidebarOpen && activeRightSideBarTab === RIGHT_SIDE_BAR_TAB.CONFIGURATION) {
      setRightSidebarOpen(false);
    }
    const selectedComponents = getSelectedComponents();
    if (selectedComponents.length > 1) {
      selectedComponents.forEach((componentId) => {
        const widgets = document.getElementsByClassName(`widget-${componentId}`)?.[0];
        widgets?.classList?.remove('active-target');
      });
    }
  };

  const deleteComponents = () => {
    const selectedComponents = getSelectedComponents();
    if (selectedComponents.length > 0) {
      setWidgetDeleteConfirmation(true, isModuleEditor);
    }
  };

  const handleSelectAll = () => {
    setSelectedComponents(containerChildrenMapping?.[focusedParentId || 'canvas']);
  };

  const handleHotKeysCallback = (key, event) => {
    if (shouldFreeze) {
      if (!isEditorReadOnly) {
        enableReleasedVersionPopupState();
      }
      return;
    }

    // Disable cut, copy, paste, delete shortcuts in module editor
    // or when a ModuleContainer is selected
    if (isModuleEditor) {
      const selectedComponents = getSelectedComponents();
      if (
        selectedComponents.length > 0 &&
        selectedComponents.some((id) => {
          const componentType = getComponentTypeFromId(id, 'canvas');
          return isModuleContainer(componentType);
        })
      ) {
        if (['KeyC', 'KeyX', 'KeyV', 'KeyD', 'Backspace'].includes(key)) {
          return;
        }
      }
    }

    if (codeMode && key !== 'Escape') return;

    switch (key) {
      case 'Escape':
        handleEscapeKeyPress(event); // clears the selected components
        break;
      case 'Backspace':
        deleteComponents(); // Delete opration -> First asks for a Confirmation
        break;
      case 'KeyD':
        copyComponents({ isCloning: true }); // Clone/Duplicate operation
        break;
      case 'KeyC':
        copyComponents({ isCut: false }); // Copy operation
        break;
      case 'KeyX':
        copyComponents({ isCut: true }); // Cut operation
        break;
      case 'KeyV':
        paste(); // Paste operation
        break;
      case 'KeyA':
        handleSelectAll();
        break;
      default:
        moveComponentPosition(key, currentLayout);
    }
  };

  useKeyHooks(
    [
      'up, down, left, right',
      'esc',
      'backspace',
      'meta+d, ctrl+d, meta+c, ctrl+c, meta+x, ctrl+x',
      'meta+v',
      'control+v',
      'meta+a, ctrl+a',
    ],
    handleHotKeysCallback,
    mode === 'edit' && !isDeleteDialogOpen && !overlayOpen
  );

  return (
    <div
      ref={(el) => {
        if (mode === 'edit') {
          canvasRef.current = el;
        }
      }}
      tabIndex={-1}
      style={{
        width: '100%',
        maxWidth: canvasMaxWidth,
        margin: '0 auto',
        transform: 'translateZ(0)',
        // Mobile frame below is height:100%; without a definite height here that chain collapses to 0.
        ...((isModuleMode || (currentLayout === 'mobile' && mode === 'edit')) && { height: '100%' }),
      }}
    >
      {children}
    </div>
  );
};

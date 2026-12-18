import { isModuleContainer } from '@/AppBuilder/_helpers/isModuleContainer';

// Menu targets belong to the page/version where the menu opened. Never retarget a
// late action to whichever component happens to be selected now.
export function isComponentMenuTargetValid(state, target) {
  if (!target || target.moduleId !== 'canvas') return false;
  if (state.currentVersionId !== target.versionId || state.modules[target.moduleId]?.currentPageId !== target.pageId)
    return false;
  const component = state.getCurrentPageComponents(target.moduleId)?.[target.componentId];
  return Boolean(component) && !isModuleContainer(component.component?.component);
}

export function componentMenuTarget(state, componentId, moduleId = 'canvas') {
  return { componentId, moduleId, pageId: state.modules[moduleId]?.currentPageId, versionId: state.currentVersionId };
}

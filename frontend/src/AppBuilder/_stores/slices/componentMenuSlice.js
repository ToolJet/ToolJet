import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import { isComponentMenuTargetValid } from '@/AppBuilder/Shared/ComponentMenu/componentMenuActions';

export const createComponentMenuSlice = (set, get) => ({
  componentMenuOwner: null,
  setComponentMenuOwner: (owner) => set({ componentMenuOwner: owner }),
  componentPropertiesRequest: null,
  componentPropertiesRevision: 0,
  componentPermissionTarget: null,
  requestComponentProperties: (target) => {
    if (!isComponentMenuTargetValid(get(), target)) return;
    get().setSelectedComponents([target.componentId]);
    set((state) => {
      state.componentPropertiesRevision += 1;
      state.componentPropertiesRequest = { ...target, revision: state.componentPropertiesRevision };
      state.activeRightSideBarTab = RIGHT_SIDE_BAR_TAB.CONFIGURATION;
      state.isRightSidebarOpen = true;
    });
  },
  setComponentPermissionTarget: (target) => {
    if (
      target &&
      (!isComponentMenuTargetValid(get(), target) ||
        get().getShouldFreeze() ||
        !get().license?.featureAccess?.appPermissionComponent)
    )
      return;
    set({ componentPermissionTarget: target });
  },
});

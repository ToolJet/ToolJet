import { buildComponentMetaDefinition } from '@/_helpers/appUtils';
import { getHostURL } from '@/_helpers/routes';
import { appVersionService } from '@/_services';
import { toast } from 'react-hot-toast';
import { v4 as uuid } from 'uuid';
import Fuse from 'fuse.js';
import _ from 'lodash';
import { decimalToHex } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import { isLinkedAppValid } from '../utils';
import { ALL_APPS_TYPE, canSwitchAppNavItemScope } from '@/AppBuilder/_helpers/allAppsNavItems';
import { DYNAMIC_TYPE, toEventActions } from '@/AppBuilder/_helpers/dynamicNavItems';
import moment from 'moment';

const createUpdateObject = (appId, versionId, pageId, diff, operation = 'update', type = 'pages') => ({
  appId,
  versionId,
  diff,
  isComponentCutProcess: false,
  isUserSwitchedVersion: false,
  operation,
  pageId,
  type,
});

const didItemChangePosition = (originalArr, sortedArry) => {
  return originalArr.some((item, index) => {
    return item.id !== sortedArry[index].id;
  });
};

const closeDeletedPageConfiguration = (state) => {
  const pageId = state.editingPage?.id;
  if (!pageId || state.modules.canvas.pages.some((page) => page.id === pageId)) return;
  state.editingPage = null;
  if (state.activeRightSideBarTab === RIGHT_SIDE_BAR_TAB.PAGE_CONFIGURATION) {
    state.activeRightSideBarTab = null;
    state.isRightSidebarOpen = false;
  }
};

/**
 * Saves a page change. Pass the store's `trackAppSave` as `trackSave` so the header's save
 * indicator follows this save; a failure is shown as a toast and never thrown.
 */
export const savePageChanges = async (
  appId,
  versionId,
  pageId,
  diff,
  operation = 'update',
  type = 'pages',
  trackSave = (save) => save()
) => {
  const updateObj = createUpdateObject(appId, versionId, pageId, diff, operation, type);
  try {
    await trackSave(() =>
      appVersionService.autoSaveApp(
        updateObj.appId,
        updateObj.versionId,
        updateObj.diff,
        updateObj.type,
        updateObj.pageId,
        updateObj.operation
      )
    );
    return true;
  } catch (error) {
    toast.error('App could not be saved.');
    console.error('Error updating page:', error);
    return false;
  }
};

const createPageUpdateCommand =
  (updatePaths, afterUpdateFn = () => {}, enableSave = true) =>
  (pageId, values) => {
    return (set, get) => {
      set((state) => {
        const page = state.modules.canvas.pages.find((p) => p.id === pageId);
        if (page) {
          updatePaths.forEach((path, index) => {
            _.set(page, path, values[index]);
          });
          if (state.editingPage?.id === pageId) state.editingPage = page;
          afterUpdateFn(state);
        }
      });

      const { appStore, currentVersionId } = get();
      const app = appStore.modules.canvas.app;
      const diff = _.zipObject(updatePaths, values);
      if (enableSave) savePageChanges(app.appId, currentVersionId, pageId, diff, 'update', 'pages', get().trackAppSave);
    };
  };

export const createPageMenuSlice = (set, get) => {
  const updatePageVisibility = createPageUpdateCommand(['hidden']);

  const disableOrEnablePage = createPageUpdateCommand(['disabled']);

  const _togglePageHeaderCmd = createPageUpdateCommand(['pageHeader']);
  const _togglePageFooterCmd = createPageUpdateCommand(['pageFooter']);

  const updatePageName = createPageUpdateCommand(['name'], (state) => {
    state.showEditPageNameInput = false;
    state.showEditingPopover = false;
  });

  const updatePageIcon = createPageUpdateCommand(['icon']);
  const updatePageURL = createPageUpdateCommand(['url']);
  const updatePageTarget = createPageUpdateCommand(['openIn']);
  const updatePageGroupByFolder = createPageUpdateCommand(['groupByFolder']);
  const updatePageItems = createPageUpdateCommand(['items']);
  // Local only: changeAppNavItemScope saves the type itself, through a per-item queue.
  const setPageTypeLocally = createPageUpdateCommand(['type'], () => {}, false);

  // Moves an item to `scope` in the store and keeps its hidden state on the right route: Single
  // app links are resolved into resolvedStore (with dependencies), All released apps items are
  // evaluated per generated app by the menu and must have no resolved entry or dependency left.
  const applyScopeLocally = (pageId, scope) => {
    setPageTypeLocally(pageId, [scope])(set, get);
    if (scope === ALL_APPS_TYPE) {
      // resolvePageHiddenValue registers the dependency under `others.pages.<id>.hidden`.
      get().dependencyGraph?.modules?.canvas?.graph?.removeLeafNode(`others.pages.${pageId}.hidden`);
      set((state) => {
        delete state.resolvedStore.modules.canvas.others.pages[pageId];
      });
    } else {
      const hidden = get().modules.canvas.pages.find((p) => p.id === pageId)?.hidden;
      const value = hidden !== null && typeof hidden === 'object' ? hidden.value : hidden;
      get().resolvePageHiddenValue('canvas', true, pageId, value);
    }
    // Keep an open popup for this item on the item's scope.
    const { editingPage, newPagePopupConfig } = get();
    if (editingPage?.id === pageId && newPagePopupConfig?.mode) {
      get().setNewPagePopupConfig({ type: scope });
    }
  };

  // Scope saves run one at a time, in the order the builder switched, so the last choice is the
  // one saved. They share one queue across items: a move to All released apps then runs only after
  // every earlier switch has settled, and can check what the server holds. Per item, `confirmed`
  // is the scope the server last accepted, `seq` numbers the switches, so a failed save can tell
  // whether a newer switch is queued behind it, and `pending` counts switches not yet settled.
  const scopeSaves = new Map();
  let scopeSaveTail = Promise.resolve();
  const updatePageTargetApp = createPageUpdateCommand(['targetCorelationId']);

  const updatePageGroupName = createPageUpdateCommand(['name'], (state) => {});

  const updatePageHandle = createPageUpdateCommand(['handle'], (state) => {
    state.showRenamePageHandleModal = false;
    state.showEditingPopover = false;
  });

  const updatePageWithPermissions = createPageUpdateCommand(['permissions'], (state) => {}, false);

  return {
    editingPage: null,
    showEditingPopover: false,
    showRenamePageHandleModal: false,
    showEditPageEventsModal: false,
    showDeleteConfirmationModal: false,
    pageToDelete: null,
    showEditPageNameInput: false,
    popoverTargetId: null,
    showAddNewPageInput: false,
    showSearch: false,
    pageSearchResults: null,
    isPageGroup: false,
    pageSettings: {},
    showPagePermissionModal: false,
    pagePermissionTarget: null,
    newPagePopupConfig: {
      show: false,
      type: null,
    },
    navRef: null,
    moreNavBtnRef: null,
    linkRefs: null,

    toggleSearch: (show) =>
      set((state) => {
        state.showSearch = show;
        if (!show) state.pageSearchResults = null;
      }),

    openPageEditPopover: (page, ref) =>
      set((state) => {
        state.editingPage = page;
        if (ref) {
          state.popoverTargetId = ref?.current?.id;
          state.showEditingPopover = true;
        }
      }),

    closePageEditPopover: () =>
      set((state) => {
        state.showEditingPopover = false;
        state.showEditPageEventsModal = false;
        state.showRenamePageHandleModal = false;
        state.showEditPageNameInput = false;
        state.showDeleteConfirmationModal = false;
        state.pageToDelete = null;
      }),

    setNewPagePopupConfig: (config) =>
      set((state) => {
        state.newPagePopupConfig = {
          ...state.newPagePopupConfig,
          ...config,
        };
      }),

    toggleEditPageHandleModal: (show) =>
      set((state) => {
        state.showRenamePageHandleModal = show;
        state.showEditingPopover = !show;
      }),

    toggleShowAddNewPageInput: (show, isPageGroup = false) =>
      set((state) => {
        state.showAddNewPageInput = show;
        if (show) state.isPageGroup = isPageGroup;
        else state.isPageGroup = false;
      }),

    toggleDeleteConfirmationModal: (show, page = get().editingPage) =>
      set((state) => {
        state.showDeleteConfirmationModal = show;
        state.pageToDelete = show ? page : null;
      }),

    togglePageEventsModal: (show) =>
      set((state) => {
        state.showEditPageEventsModal = show;
        state.showEditingPopover = !show;
      }),

    toggleEditPageNameInput: (show) =>
      set((state) => {
        state.showEditPageNameInput = show;
        state.showEditingPopover = false;
        if (!show) state.editingPage = null;
      }),

    // page actions
    updatePageVisibility: (pageId, value) => updatePageVisibility(pageId, [value])(set, get),
    disableOrEnablePage: (pageId, value) => disableOrEnablePage(pageId, [value])(set, get),
    togglePageHeader: (pageId, checked, mode) => {
      const pageHeaderDetails = get().modules.canvas.pages.find((p) => p.id === pageId)?.pageHeader;
      const updated = {
        ...pageHeaderDetails,
        ...(mode === 'mobile' ? { showOnMobile: checked } : { showOnDesktop: checked }),
      };
      _togglePageHeaderCmd(pageId, [updated])(set, get);
    },
    updatePageHeaderStyle: (pageId, styleName, value) => {
      const pageHeaderDetails = get().modules.canvas.pages.find((p) => p.id === pageId)?.pageHeader;
      const updated = {
        ...pageHeaderDetails,
        [styleName]: value,
      };
      _togglePageHeaderCmd(pageId, [updated])(set, get);
    },
    togglePageFooter: (pageId, checked, mode) => {
      const pageFooterDetails = get().modules.canvas.pages.find((p) => p.id === pageId)?.pageFooter;
      const updated = {
        ...pageFooterDetails,
        ...(mode === 'mobile' ? { showOnMobile: checked } : { showOnDesktop: checked }),
      };
      _togglePageFooterCmd(pageId, [updated])(set, get);
    },
    updatePageFooterStyle: (pageId, styleName, value) => {
      const pageFooterDetails = get().modules.canvas.pages.find((p) => p.id === pageId)?.pageFooter;
      const updated = {
        ...pageFooterDetails,
        [styleName]: value,
      };
      _togglePageFooterCmd(pageId, [updated])(set, get);
    },
    updatePageTargetApp: (pageId, coRelationId, slug = null, currentVersionId = null, moduleId = 'canvas') => {
      const { upsertLinkedApp } = get();

      // Factory handles state mutation + autosave for targetCorelationId
      updatePageTargetApp(pageId, [coRelationId])(set, get);

      // Mirror both `slug` and `currentVersionId` into the linkedApps store map so
      // switchPageWrapper can resolve the URL and the validator can distinguish
      // "missing target" from "no released version" — without waiting for a reload.
      if (coRelationId) {
        upsertLinkedApp(coRelationId, { slug, currentVersionId }, moduleId);
      }
    },
    updatePageName: (pageId, value) => {
      const page = get().modules.canvas.pages.find((p) => p.id === pageId);
      const pages = get().modules.canvas.pages;
      const pageWithSameName = pages.some((page) => page.name === value && !page.isPageGroup);
      const pageGroupWithSameName = pages.some((page) => page.name === value && page.isPageGroup);
      // if page group is being added and a page group with same name already exists display error
      if (page?.isPageGroup && pageGroupWithSameName) {
        return toast('Page group with same name already exists', {
          icon: '⚠️',
        });
      }
      // if page is being added and a page with same name already exists display error
      if (!page?.isPageGroup && pageWithSameName) {
        return toast('Page with same name already exists', {
          icon: '⚠️',
        });
      }
      updatePageName(pageId, [value])(set, get);
    },
    updatePageURL: (pageId, value) => updatePageURL(pageId, [value])(set, get),
    updatePageTarget: (pageId, value) => updatePageTarget(pageId, [value])(set, get),
    updatePageGroupByFolder: (pageId, value) => updatePageGroupByFolder(pageId, [value])(set, get),
    updatePageItems: (pageId, value) => updatePageItems(pageId, [value])(set, get),
    // Switches an "Add ToolJet app" item between one app (type 'app') and all released apps
    // (type 'all_apps'). Only `type` changes, so one request saves it; label, hide setting, target
    // and open-in carry across. Returns false when nothing changed (same scope, or a second
    // "All released apps" item).
    changeAppNavItemScope: (pageId, scope) => {
      const pages = get().modules.canvas.pages;
      const page = pages.find((p) => p.id === pageId);
      if (!page || page.type === scope || !canSwitchAppNavItemScope(pages, pageId, scope)) return false;

      const queue = scopeSaves.get(pageId) ?? { confirmed: page.type, seq: 0, pending: 0 };
      if (!queue.pending) queue.confirmed = page.type;
      scopeSaves.set(pageId, queue);
      const switchId = ++queue.seq;
      queue.pending += 1;
      applyScopeLocally(pageId, scope);

      const { appStore, currentVersionId } = get();
      const appId = appStore.modules.canvas.app.appId;
      // What the server holds for an item: its last accepted switch while one is unsettled, else its type.
      const savedType = (p) => (scopeSaves.get(p.id)?.pending ? scopeSaves.get(p.id).confirmed : p.type);
      const settle = async () => {
        // Another item's failed move away from All released apps leaves it holding the list, so
        // saving this one too would store a second.
        const taken =
          scope === ALL_APPS_TYPE &&
          get().modules.canvas.pages.some((p) => p.id !== pageId && savedType(p) === ALL_APPS_TYPE);
        if (
          !taken &&
          (await savePageChanges(
            appId,
            currentVersionId,
            pageId,
            { type: scope },
            'update',
            'pages',
            get().trackAppSave
          ))
        ) {
          queue.confirmed = scope;
          return;
        }
        if (taken) toast.error('Another item already lists all released apps');
        // Failed or refused. Only the newest switch rolls back: a newer one queued behind it settles the state.
        // Comparing scope values instead would let an older failure undo a later switch back to it.
        const current = get().modules.canvas.pages.find((p) => p.id === pageId);
        if (switchId === queue.seq && current && current.type !== queue.confirmed) {
          applyScopeLocally(pageId, queue.confirmed);
        }
      };
      // A thrown save must not stall the switches queued behind it.
      scopeSaveTail = scopeSaveTail
        .then(settle)
        .catch(() => {})
        .then(() => {
          queue.pending -= 1;
        });
      return true;
    },
    updatePageIcon: (pageId, value) => updatePageIcon(pageId, [value])(set, get),
    updatePageHandle: (pageId, value) => {
      const pageWithSameHandle = get().modules.canvas.pages.some((page) => page.handle === value);
      if (pageWithSameHandle) {
        return toast('Page with same handle already exists', {
          icon: '⚠️',
        });
      }
      updatePageHandle(pageId, [value])(set, get);
    },
    updatePageGroupName: (pageId, value) => updatePageGroupName(pageId, [value])(set, get),
    updatePageWithPermissions: (pageId, value) => updatePageWithPermissions(pageId, [value])(set, get),
    // unsure about this one
    clonePage: async (pageId) => {
      const { getAppId, currentVersionId } = get();
      const appId = getAppId('canvas');
      const pages = get().modules.canvas.pages;
      const data = await appVersionService.clonePage(appId, currentVersionId, pageId);
      const newPages = data?.pages;
      const newEvents = data?.events;
      const pageAdded = newPages.find((p) => !pages.some((p2) => p2.id === p.id));
      if (Object.keys(pageAdded).length) {
        const currentComponents = buildComponentMetaDefinition(JSON.parse(JSON.stringify(pageAdded?.components)));

        pageAdded.components = currentComponents;
        set((state) => {
          state.modules.canvas.pages.push(pageAdded);
          state.eventsSlice.module.canvas.events = newEvents;
        });
        get().switchPage(pageAdded.id, pageAdded.handle);
      }
    },
    cloneGroup: async (pageId) => {
      const { getAppId, currentVersionId, resolvePageHiddenValue } = get();
      const appId = getAppId('canvas');
      const pages = get().modules.canvas.pages;
      const data = await appVersionService.cloneGroup(appId, currentVersionId, pageId);
      const newPages = data?.pages;
      const newEvents = data?.events;
      const pageIdsBefore = new Set(pages.map((p) => p.id));
      const addedPages = newPages.filter((p) => !pageIdsBefore.has(p.id));

      if (addedPages.length) {
        const processedPages = addedPages.map((page) => {
          const cloned = JSON.parse(JSON.stringify(page));
          const currentComponents = cloned?.components ? buildComponentMetaDefinition(cloned.components) : undefined;
          resolvePageHiddenValue('canvas', true, cloned?.id, cloned?.hidden?.value);

          return { ...cloned, components: currentComponents };
        });

        set((state) => {
          state.modules.canvas.pages.push(...processedPages);
          state.eventsSlice.module.canvas.events = newEvents;
        });
      }
    },
    deletePage: async (pageId, { saveAfterAction = true } = {}) => {
      const { getAppId, getHomePageId, currentVersionId } = get();
      const appId = getAppId('canvas');
      const homePageId = getHomePageId('canvas');
      const diff = {
        pageId: pageId,
      };
      const pages = get().modules.canvas.pages;
      const currentPageId = get().getCurrentPageId('canvas');
      const switchPage = get().switchPage;
      if (pages.length === 1) {
        toast.error('You cannot delete the only page in your app.');
        return;
      }
      if (pageId === homePageId) {
        toast.error("Home page can't be deleted");
        return;
      }
      if (currentPageId === pageId) {
        const homePage = pages.find((p) => p.id === homePageId);
        switchPage(homePage.id, homePage.handle);
      }
      set((state) => {
        state.modules.canvas.pages = pages.filter((p) => p.id !== pageId);
        state.showDeleteConfirmationModal = false;
        state.pageToDelete = null;
        state.showEditingPopover = false;
        closeDeletedPageConfiguration(state);
      });

      if (saveAfterAction) {
        await savePageChanges(appId, currentVersionId, pageId, diff, 'delete', 'pages', get().trackAppSave);
      }

      toast.success('Page deleted successfully');
    },
    /*
     * @param {string} pageGroupId - id of the page group to be deleted
     * @param {boolean} deleteAssociatedPages - if true, all pages in the group will be deleted
     *  If home page is in the group, the group cannot be deleted
     * If current page is in the group, the page will be switched to home page
     */
    deletePageGroup: async (pageGroupId, deleteAssociatedPages = false, moduleId = 'canvas') => {
      const { getAppId, getHomePageId, currentVersionId } = get();
      const appId = getAppId(moduleId);
      const homePageId = getHomePageId(moduleId);
      const pages = get().modules.canvas.pages;
      const diff = {
        pageId: pageGroupId,
        deleteAssociatedPages,
      };
      if (deleteAssociatedPages) {
        // check if homepage is in the group or current page is in the group
        let isHomePageInGroup = false;
        let isCurrentPageInGroup = false;
        for (let i = 0; i < pages.length; i++) {
          if (pages[i].id === homePageId && pages[i].pageGroupId === pageGroupId) {
            isHomePageInGroup = true;
          }
          if (pages[i].id === get().getCurrentPageId('canvas') && pages[i].pageGroupId === pageGroupId) {
            isCurrentPageInGroup = true;
          }
        }
        if (isHomePageInGroup) return toast.error('You cannot delete the page group as it contains the home page');
        set((state) => {
          const newPages = [];
          pages.forEach((p) => {
            if (p.id !== pageGroupId && p.pageGroupId !== pageGroupId) {
              newPages.push(p);
            }
          });
          state.modules.canvas.pages = newPages;
          state.showDeleteConfirmationModal = false;
          state.pageToDelete = null;
          closeDeletedPageConfiguration(state);
        });
        // switch page to home page if current page is in the group
        if (isCurrentPageInGroup) {
          const homePage = pages.find((p) => p.id === homePageId);
          get().switchPage(homePage.id, homePage.handle);
        }
        await savePageChanges(appId, currentVersionId, pageGroupId, diff, 'delete', 'pages', get().trackAppSave);
      } else {
        set((state) => {
          const pages = get().modules.canvas.pages;
          const newPages = pages
            .map((p) => {
              if (p.id !== pageGroupId) {
                if (p.pageGroupId === pageGroupId) {
                  return { ...p, pageGroupId: null };
                }
                return p;
              }
              return p;
            })
            .filter((p) => p.id !== pageGroupId);

          state.modules.canvas.pages = newPages;
          state.showDeleteConfirmationModal = false;
          state.pageToDelete = null;
          closeDeletedPageConfiguration(state);
        });
        await savePageChanges(appId, currentVersionId, pageGroupId, diff, 'delete', 'pages', get().trackAppSave);
      }
    },
    markAsHomePage: async (pageId, moduleId = 'canvas') => {
      const { getAppId, currentVersionId } = get();
      const appId = getAppId(moduleId);
      const diff = {
        homePageId: pageId,
      };

      set((state) => {
        state.appStore.modules[moduleId].app.homePageId = pageId;
        state.showEditingPopover = false;
      });
      await savePageChanges(appId, currentVersionId, pageId, diff, 'update', null, get().trackAppSave);
    },
    reorderPages: async (reorderdPages) => {
      const diff = {};
      const currentPageId = get().getCurrentPageId('canvas');
      const currentPageIndex = get().getCurrentPageIndex('canvas');
      let newCurrentPageIndex = null;

      // update index of everything to avoid inconsistencies
      reorderdPages.forEach((page, index) => {
        // update currentPageIndex in state in case index of current page was changed
        if (page?.id === currentPageId && index !== currentPageIndex) {
          newCurrentPageIndex = index;
        }

        diff[page.id] = {
          index,
          pageGroupId: page.pageGroupId,
        };
      });

      // @todo come back to this, components can be segregated which will make this update fast compaaed to the current approach
      set((state) => {
        state.modules.canvas.pages = reorderdPages;
        if (newCurrentPageIndex !== null) {
          state.modules.canvas.currentPageIndex = newCurrentPageIndex;
        }
      });
      const { getAppId, currentVersionId } = get();
      const appId = getAppId('canvas');
      await savePageChanges(
        appId,
        currentVersionId,
        currentPageId,
        diff,
        'update',
        'pages/reorder',
        get().trackAppSave
      );
    },

    addNewPage: async (name, handle, isPageGroup = false, pageObj) => {
      const pages = get().modules.canvas.pages;
      const pageWithSameName = pages.some((page) => page.name === name && !page.isPageGroup);
      const pageGroupWithSameName = pages.some((page) => page.name === name && page.isPageGroup);
      // if page group is being added and a page group with same name already exists display error
      if (isPageGroup && pageGroupWithSameName) {
        return toast('Page group with same name already exists', {
          icon: '⚠️',
        });
      }
      // if page is being added and a page with same name already exists display error
      if (!isPageGroup && pageWithSameName) {
        return toast('Page with same name already exists', {
          icon: '⚠️',
        });
      }
      const pageHandles = pages.map((page) => page.handle);
      let newHandle = handle;

      for (let handleIndex = 1; pageHandles.includes(newHandle); handleIndex++) {
        newHandle = `${handle}-${handleIndex}`;
      }
      const newPageId = uuid();
      const pageObject = {
        id: newPageId,
        name,
        handle: newHandle,
        components: {},
        index: pages.length + 1,
        // Mirror the server default so a new page reports auto-layout on before re-hydration.
        ...(!isPageGroup ? { autoComputeLayout: true } : {}),
        ...pageObj,
        isPageGroup,
        ...(isPageGroup
          ? {
              icon: `IconFolder`,
            }
          : {}),
      };
      set((state) => {
        state.modules.canvas.pages.push(pageObject);
        state.editingPage = pageObject;
      });
      const { getAppId, currentVersionId } = get();
      const appId = getAppId('canvas');
      await savePageChanges(appId, currentVersionId, '', pageObject, 'create', 'pages', get().trackAppSave);
      if (!isPageGroup && pageObj?.type === 'default') get().switchPage(newPageId, newHandle);
      return pageObject;
    },

    handleSearch: (value) => {
      if (!value || value.length === 0) {
        set((state) => {
          state.pageSearchResults = null;
        });
        return;
      }
      const pages = get().modules.canvas.pages;
      const fuse = new Fuse(pages, { keys: ['name'], threshold: 0.3 });
      const result = fuse.search(value);
      set((state) => {
        state.pageSearchResults = result.map((result) => result.item.id);
      });
    },

    pageSettingChanged: async (newOptions, type) => {
      for (const [key, value] of Object.entries(newOptions)) {
        if (value?.[1]?.a == undefined) {
          newOptions[key] = value;
        } else {
          const hexCode = `${value?.[0]}${decimalToHex(value?.[1]?.a)}`;
          newOptions[key] = hexCode;
        }
      }

      set((state) => {
        state.pageSettings.definition[type] = { ...state.pageSettings.definition[type], ...newOptions };
      });

      const { getAppId, currentVersionId, currentPageId } = get();
      const appId = getAppId('canvas');
      try {
        await get().trackAppSave(() =>
          appVersionService.autoSaveApp(
            appId,
            currentVersionId,
            { pageSettings: { [type]: newOptions } },
            'page_settings',
            currentPageId,
            'update'
          )
        );
      } catch (error) {
        toast.error('Page settings could not be saved.');
        console.error('Error updating page:', error);
      }
    },

    togglePagePermissionModal: (show, page = get().pagePermissionTarget) => {
      set((state) => {
        state.showPagePermissionModal = show;
        state.pagePermissionTarget = show ? page : null;
      });
    },

    setEditingPage: (page) =>
      set((state) => {
        state.editingPage = page;
      }),

    switchToHomePage: (currentPageId, moduleId = 'canvas') => {
      const { appStore, modules, selectedVersion, selectedEnvironment, switchPage, modeStore, isPreviewInEditor } =
        get();

      const homePageId = appStore.modules[moduleId].app.homePageId;
      const pages = modules[moduleId].pages;
      const selectedVersionName = selectedVersion?.name;
      const selectedEnvironmentName = selectedEnvironment?.name;
      const currentMode = modeStore.modules[moduleId].currentMode;

      if (currentPageId === homePageId) return;

      const page = pages.find((p) => p.id === homePageId);

      const queryParams = {
        version: selectedVersionName,
        env: selectedEnvironmentName,
      };

      switchPage(
        page?.id,
        pages.find((p) => page.id === p?.id)?.handle,
        currentMode === 'view' && !isPreviewInEditor ? Object.entries(queryParams) : [],
        moduleId
      );
    },

    switchPageWrapper: (page, currentPageId, moduleId = 'canvas') => {
      const {
        modules,
        selectedVersion,
        selectedEnvironment,
        switchPage,
        modeStore,
        isPreviewInEditor,
        setCurrentPageHandle,
        eventsSlice,
      } = get();
      const pages = modules[moduleId].pages;
      const selectedVersionName = selectedVersion?.name;
      const selectedEnvironmentName = selectedEnvironment?.name;
      const currentMode = modeStore.modules[moduleId].currentMode;
      const { fireEvent } = eventsSlice;

      if (page?.type === 'url') {
        if (page?.url) {
          const finalUrl =
            page.url.startsWith('http://') || page.url.startsWith('https://') ? page.url : `https://${page.url}`;
          if (finalUrl) {
            if (page.openIn === 'new_tab') {
              window.open(finalUrl, '_blank');
            } else {
              window.location.href = finalUrl;
            }
          }
        } else {
          toast.error('No URL provided');
          return false;
        }
        return true;
      }

      // An "All apps" or "Dynamic nav items" item is a placeholder for the entries it generates; it is not a page.
      if (page?.type === 'all_apps' || page?.type === DYNAMIC_TYPE) return false;

      // Links generated from an "All apps" item carry their target's slug directly; the
      // server already limited them to released apps this viewer can open.
      if (page?.isGeneratedAppLink && page?.targetSlug) {
        const appUrl = `${getHostURL()}/applications/${page.targetSlug}`;
        // Same rule as a single-app link below: a new tab only when asked for.
        if (page.openIn === 'new_tab') {
          window.open(appUrl, '_blank');
        } else {
          window.location.href = appUrl;
        }
        return true;
      }

      if (page?.type === 'app') {
        if (!page?.targetCorelationId) {
          toast.error('No app selected');
          return false;
        }

        const linkedApps = get().appStore.modules[moduleId]?.linkedApps;
        const appSlug = linkedApps?.[page.targetCorelationId]?.slug;

        // Editor: throw → routed to debugger via logError below.
        // Viewer: skip validation and attempt the redirect so the existing 404 / "not found" handling kicks in.
        if (currentMode !== 'view') {
          const { isValid, errorMessage } = isLinkedAppValid(page.targetCorelationId, linkedApps);
          if (!isValid) {
            get().debugger?.log?.({
              logLevel: 'error',
              type: 'navigation',
              kind: 'page-nav',
              key: `[Page ${page.name.replace(/ /g, '_')}]`,
              errorTarget: 'Pages',
              error: {
                message: errorMessage,
                description: JSON.stringify(errorMessage, null, 2),
              },
              strace: 'app_level',
              timestamp: moment().toISOString(),
            });

            return false;
          }
        }

        const appUrl = `${getHostURL()}/applications/${appSlug}`;
        if (page.openIn === 'new_tab') {
          window.open(appUrl, '_blank');
        } else {
          window.location.href = appUrl;
        }
        return true;
      }

      // A custom entry from a "Dynamic nav items" item carries its own events, not saved ones.
      if (page?.dynamicEvents) {
        const { queryNameIdMapping: queryIds, componentNameIdMapping: componentIds } = modules[moduleId];
        (async () => {
          for (const event of toEventActions(page.dynamicEvents, { queryIds, componentIds })) {
            await eventsSlice.executeAction({ event }, currentMode, {}, moduleId);
          }
        })();
        return;
      }

      if (page?.type === 'custom') {
        fireEvent('onClick', page?.id, moduleId, {}, {});
        return;
      }

      // A page entry from a "Dynamic nav items" item opens the page it points at.
      const target = page?.targetPageId ? pages.find((p) => p?.id === page.targetPageId) : page;

      if (currentPageId === target?.id) {
        return false;
      }

      const queryParams = {
        version: selectedVersionName,
        env: selectedEnvironmentName,
      };

      switchPage(
        target?.id,
        pages.find((p) => target?.id === p?.id)?.handle,
        currentMode === 'view' && !isPreviewInEditor ? Object.entries(queryParams) : [],
        moduleId
      );
      currentMode !== 'view' && setCurrentPageHandle(target?.handle);
      return true;
    },
  };
};

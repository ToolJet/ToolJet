import React, { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cx from 'classnames';
import { AlertTriangle } from 'lucide-react';
import { isLinkedAppValid } from '@/AppBuilder/_stores/utils';
import { Popover } from 'react-bootstrap';
import useStore from '@/AppBuilder/_stores/store';
import { Icon } from '@/AppBuilder/CodeBuilder/Elements/Icon';
import { EventManager } from '../../Inspector/EventManager';
import { PAGE_EVENTS_META } from './pageEventsMeta';
import { kebabCase } from 'lodash';
import Select from '@/_ui/Select';
import ToggleGroup from '@/ToolJetUI/SwitchGroup/ToggleGroup';
import ToggleGroupItem from '@/ToolJetUI/SwitchGroup/ToggleGroupItem';
import { appsService } from '@/_services';
import { ToolTip } from '@/_components';
import { ToolTip as LicenseTooltip } from '@/_components/ToolTip';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import CodeHinter from '@/AppBuilder/CodeEditor';
import FxButton from '@/AppBuilder/CodeBuilder/Elements/FxButton';
import { resolveReferences, validateKebabCase } from '@/_helpers/utils';
import { ToolTip as InspectorTooltip } from '../../Inspector/Elements/Components/ToolTip';
import { shallow } from 'zustand/shallow';
import { ScopedVariablesContext } from '@/AppBuilder/CodeEditor/ScopedVariablesContext';
import { fetchMenuApps } from '@/AppBuilder/AppCanvas/PageMenu/menuAppsRequest';
import {
  ALL_APPS_TYPE,
  SINGLE_APP_TYPE,
  referencesAppContext,
  toAppContext,
} from '@/AppBuilder/AppCanvas/PageMenu/allAppsNavItems';
import { Button } from '@/components/ui/Button/Button';
import SolidIcon from '@/_ui/Icon/SolidIcons';

const POPOVER_TITLES = {
  add: {
    default: 'New page',
    app: 'New nav item with app',
    url: 'New nav item with URL',
    custom: 'New custom nav item',
    all_apps: 'New nav item with app',
    group: 'New nav group',
  },
  edit: {
    default: 'Edit page',
    app: 'Edit nav item',
    url: 'Edit nav item',
    custom: 'Edit nav item',
    all_apps: 'Edit nav item',
    group: 'Edit nav group',
  },
};

const OPEN_APP_MODES = [
  { label: 'New tab', value: 'new_tab' },
  { label: 'Same tab', value: 'same_tab' },
];

export const AddEditPagePopup = forwardRef(({ darkMode, onNestedPopoverOpenChange, ...props }, ref) => {
  const { moduleId } = useModuleContext();
  const { show, mode, type } = useStore((state) => state.newPagePopupConfig);
  const editingPage = useStore((state) => state.editingPage);
  const pages = useStore((state) => state?.modules?.canvas?.pages ?? []);
  const addNewPage = useStore((state) => state.addNewPage);
  const updatePageName = useStore((state) => state.updatePageName);
  const updatePageHandle = useStore((state) => state.updatePageHandle);
  const updatePageTarget = useStore((state) => state.updatePageTarget);
  const updatePageURL = useStore((state) => state.updatePageURL);
  const updatePageIcon = useStore((state) => state.updatePageIcon);
  const markAsHomePage = useStore((state) => state.markAsHomePage);
  const clonePage = useStore((state) => state.clonePage);
  const cloneGroup = useStore((state) => state.cloneGroup);
  const toggleDeleteConfirmationModal = useStore((state) => state.toggleDeleteConfirmationModal);
  const switchPage = useStore((state) => state.switchPage);

  const isPageGroup = useStore((state) => state.isPageGroup);
  const homePageId = useStore((state) => state.appStore.modules[moduleId].app.homePageId);
  const updatePageVisibility = useStore((state) => state.updatePageVisibility);
  const disableOrEnablePage = useStore((state) => state.disableOrEnablePage);
  const togglePageHeader = useStore((state) => state.togglePageHeader);
  const togglePageFooter = useStore((state) => state.togglePageFooter);
  const updatePageTargetApp = useStore((state) => state.updatePageTargetApp);
  const updatePageGroupByFolder = useStore((state) => state.updatePageGroupByFolder);
  const changeAppNavItemScope = useStore((state) => state.changeAppNavItemScope);
  const currentPageId = useStore((state) => state.modules[moduleId].currentPageId);
  const setCurrentPageHandle = useStore((state) => state.setCurrentPageHandle);
  const openPageEditPopover = useStore((state) => state.openPageEditPopover);
  const appId = useStore((state) => state.appStore.modules[moduleId].app.appId);

  const [page, setPage] = useState(editingPage || props?.page);

  const showPageHeaderOnDesktop = useStore(
    (state) => state.modules[moduleId].pages.find((p) => p.id === page?.id)?.pageHeader?.showOnDesktop,
    shallow
  );

  const showPageHeaderOnMobile = useStore(
    (state) => state.modules[moduleId].pages.find((p) => p.id === page?.id)?.pageHeader?.showOnMobile,
    shallow
  );

  const showPageFooterOnDesktop = useStore(
    (state) => state.modules[moduleId].pages.find((p) => p.id === page?.id)?.pageFooter?.showOnDesktop,
    shallow
  );

  const showPageFooterOnMobile = useStore(
    (state) => state.modules[moduleId].pages.find((p) => p.id === page?.id)?.pageFooter?.showOnMobile,
    shallow
  );
  const hasCanvasPageHeaderEnabled = useStore((state) => state.license?.featureAccess?.canvasPageHeaderEnabled);

  const hasCanvasPageFooterEnabled = useStore((state) => state.license?.featureAccess?.canvasPageFooterEnabled);
  const [pageName, setPageName] = useState('');
  const [handle, setHandle] = useState('');
  const [pageURL, setPageURL] = useState('');
  // Re-entrancy guard for the auto-create effects below. MUST be a ref, not state:
  // addNewPage() pushes the new page into the zustand store synchronously, which
  // forces a nested synchronous re-render + effect flush (useSyncExternalStore)
  // BEFORE any setState queued after the call is applied. A state flag therefore
  // never flips in time and the effect re-enters itself until React throws
  // "Maximum update depth exceeded" — one click created 50+ pages. The ref is
  // written before addNewPage() so the nested flush sees it already set.
  const hasAutoSavedRef = useRef(false);
  const [error, setError] = useState(null);

  const isHomePage = page?.id === homePageId;

  //Nav item with app
  const [appOptions, setAppOptions] = useState([]);
  const [appOptionsLoading, setAppOptionsLoading] = useState(true);

  const linkedAppsMap = useStore((state) => state.appStore.modules[moduleId]?.linkedApps);
  const { isValid: isLinkValid, errorMessage: linkedAppErrorMessage } = isLinkedAppValid(
    page?.targetCorelationId,
    linkedAppsMap
  );
  const isInvalid = type === 'app' && !isLinkValid;
  const isTargetMissing = page?.targetCorelationId && !appOptions.some((opt) => opt.value === page?.targetCorelationId);

  useEffect(() => {
    setError(null);
  }, [show]);

  useEffect(() => {
    if (mode === 'add' && type === 'default' && !hasAutoSavedRef.current) {
      hasAutoSavedRef.current = true;
      const existingNames = pages.map((p) => p.name.toLowerCase());
      let index = 1;
      let newName = `Page ${index}`;
      while (existingNames.includes(newName.toLowerCase())) {
        index++;
        newName = `Page ${index}`;
      }
      const pageObj = { type: 'default' };
      addNewPage(newName, kebabCase(newName.toLowerCase()), isPageGroup, pageObj).then((data) => {
        setPage(data);
        setPageName(newName);
        setHandle(data?.handle);
      });
    } else if (editingPage) {
      setPage(editingPage);
      setPageName(editingPage.name);
      setHandle(editingPage.handle);
    }
  }, [mode, pages, editingPage, addNewPage, isPageGroup, type]);

  //Nav item with URL hooks
  useEffect(() => {
    if (mode === 'add' && type === 'url' && !hasAutoSavedRef.current) {
      hasAutoSavedRef.current = true;
      const existingNames = pages.map((p) => p.name.toLowerCase());
      let index = 1;
      let newName = `URL ${index}`;
      while (existingNames.includes(newName.toLowerCase())) {
        index++;
        newName = `URL ${index}`;
      }
      const pageObj = { type: 'url', openIn: 'new_tab', url: 'https://www.tooljet.com' };
      addNewPage(newName, kebabCase(newName.toLowerCase()), isPageGroup, pageObj).then((data) => {
        setPage(data);
        setPageName(newName);
        setPageURL(data?.url);
      });
    } else if (editingPage) {
      setPage(editingPage);
      setPageName(editingPage.name);
      setPageURL(editingPage.url);
    }
  }, [addNewPage, appOptions, editingPage, isPageGroup, mode, pages, type]);

  //Nav item with app hooks
  useEffect(() => {
    const fetchApps = async () => {
      const { apps } = await appsService.getAllAddableApps();
      return apps;
    };

    // eslint-disable-next-line no-inner-declarations
    async function getAllApps() {
      const apps = await fetchApps(0);
      let appsOptionsList = [];
      apps
        .filter((item) => item.slug !== undefined && item.id !== appId)
        .forEach((item) => {
          appsOptionsList.push({
            label: item.name,
            value: item.co_relation_id,
            slug: item.slug,
            currentVersionId: item.current_version_id,
          });
        });
      return appsOptionsList;
    }

    getAllApps()
      .then((apps) => {
        setAppOptions(apps);
      })
      .finally(() => {
        setAppOptionsLoading(false);
      });
    if (mode === 'add' && type === 'app' && !hasAutoSavedRef.current) {
      hasAutoSavedRef.current = true;
      const existingNames = pages.map((p) => p.name.toLowerCase());
      let index = 1;
      let newName = `App ${index}`;
      while (existingNames.includes(newName.toLowerCase())) {
        index++;
        newName = `App ${index}`;
      }
      const pageObj = { type: 'app', openIn: 'new_tab' };
      addNewPage(newName, kebabCase(newName.toLowerCase()), isPageGroup, pageObj).then((data) => {
        setPage(data);
        setPageName(newName);
      });
    } else if (editingPage) {
      setPage(editingPage);
      setPageName(editingPage.name);
    }
  }, [mode, pages, editingPage, addNewPage, isPageGroup, type, appId]);

  //Custom nav item
  useEffect(() => {
    if (mode === 'add' && type === 'custom' && !hasAutoSavedRef.current) {
      hasAutoSavedRef.current = true;
      const existingNames = pages.map((p) => p.name.toLowerCase());
      let index = 1;
      let newName = `Custom ${index}`;
      while (existingNames.includes(newName.toLowerCase())) {
        index++;
        newName = `Custom ${index}`;
      }
      const pageObj = { type: 'custom' };
      addNewPage(newName, kebabCase(newName.toLowerCase()), isPageGroup, pageObj).then((data) => {
        setPage(data);
        setPageName(newName);
      });
    } else if (editingPage) {
      setPage(editingPage);
      setPageName(editingPage.name);
    }
  }, [mode, pages, editingPage, addNewPage, isPageGroup, type]);

  //Nav item with group
  useEffect(() => {
    if (mode === 'add' && type === 'group' && !hasAutoSavedRef.current) {
      hasAutoSavedRef.current = true;
      const existingNames = pages.map((p) => p.name.toLowerCase());
      let index = 1;
      let newName = `Group ${index}`;
      while (existingNames.includes(newName.toLowerCase())) {
        index++;
        newName = `Group ${index}`;
      }
      const pageObj = { type: 'group', openIn: 'new_tab' };
      addNewPage(newName, kebabCase(newName.toLowerCase()), true, pageObj).then((data) => {
        setPage(data);
        setPageName(newName);
      });
    } else if (editingPage) {
      setPage(editingPage);
      setPageName(editingPage.name);
    }
  }, [mode, pages, editingPage, addNewPage, isPageGroup, type, appId]);

  const handlePageSwitch = useCallback(() => {
    if (currentPageId === page.id) {
      return;
    }
    switchPage(page.id, page.handle);
    setCurrentPageHandle(page.handle);
  }, [currentPageId, page?.id, page?.handle, switchPage, setCurrentPageHandle]);

  const onChangePageHandleValue = (event) => {
    setError(null);
    const newHandle = event.target.value;

    if (newHandle === '') setError('Page handle cannot be empty');
    if (newHandle === handle) setError('Page handle cannot be same as the existing page handle');
    const isValidKebabCase = validateKebabCase(newHandle);
    if (!isValidKebabCase.isValid) {
      setError(isValidKebabCase.error);
    }
    setHandle(newHandle);
  };

  const handleSave = () => {
    if (handle === page.handle) {
      setError(null);
      return;
    }
    const { isValid, error } = validateKebabCase(handle);
    if (!isValid) {
      setError(error);
      return;
    }
    const transformedPageHandle = kebabCase(handle);
    updatePageHandle(page.id, transformedPageHandle);
    setError(null);
  };

  return (
    <Popover
      id="add-new-page-popup"
      ref={ref}
      {...props}
      className={`add-new-page-popup ${darkMode && 'dark-theme theme-dark'}`}
    >
      <Popover.Header>
        <div className="d-flex justify-content-between align-items-center">
          <div className="tj-text-xsm font-weight-500 text-default">{POPOVER_TITLES?.[mode]?.[type]}</div>
          <div className="actions-container">
            {!['group', 'custom', 'all_apps'].includes(type) && (
              <>
                <ToolTip message={'Go to page'} placement="bottom">
                  <Button
                    key="go-to-page-btn"
                    fill="var(--icon-strong)"
                    leadingIcon="arrowright01"
                    iconOnly
                    variant="ghost"
                    size="medium"
                    onClick={handlePageSwitch}
                  />
                </ToolTip>
              </>
            )}

            {type !== 'all_apps' && (
              <ToolTip message={`Duplicate ${type === 'group' ? 'group' : 'page'}`} placement="bottom">
                <Button
                  key="duplicate-page-btn"
                  fill="var(--icon-strong)"
                  leadingIcon="duplicatepage"
                  iconOnly
                  variant="ghost"
                  size="medium"
                  onClick={() => (type === 'group' ? cloneGroup(page?.id) : clonePage(page?.id))}
                />
              </ToolTip>
            )}

            <ToolTip
              message={`Delete ${type === 'group' ? 'group' : type === 'all_apps' ? 'item' : 'page'}`}
              placement="bottom"
            >
              <Button
                key="delete-page-btn"
                fill="var(--icon-strong)"
                leadingIcon="delete01"
                iconOnly
                variant="ghost"
                size="medium"
                onClick={() => {
                  openPageEditPopover(page);
                  toggleDeleteConfirmationModal(true);
                }}
              />
            </ToolTip>
          </div>
        </div>
      </Popover.Header>
      <Popover.Body className={`${darkMode && 'dark-theme'}`}>
        {[SINGLE_APP_TYPE, ALL_APPS_TYPE].includes(type) && (
          <AppScopeControl
            scope={type}
            allReleasedAppsTaken={pages.some((p) => p?.type === ALL_APPS_TYPE && p?.id !== page?.id)}
            onChange={(scope) => changeAppNavItemScope(page?.id, scope)}
          />
        )}
        {type !== 'all_apps' && (
          <div className="pb-2">
            <div className="col">
              <label className="form-label">{type === 'default' ? 'Page name' : 'Label'}</label>
              <input
                type="text"
                className="form-control"
                value={pageName}
                autoFocus={true}
                onChange={(e) => setPageName(e.target.value)}
                onBlur={() => {
                  pageName && pageName !== page?.name && updatePageName(page?.id, pageName);
                }}
                minLength="1"
                maxLength="32"
              />
            </div>
          </div>
        )}
        {type === 'default' && (
          <div className="pb-2">
            <div className="col">
              <label className="form-label">Handle</label>
              <input
                type="text"
                className={`form-control ${error ? 'is-invalid' : ''}`}
                onChange={(e) => onChangePageHandleValue(e)}
                onBlur={() => handleSave()}
                value={handle}
                minLength="1"
                maxLength="32"
              />
              <div className="invalid-feedback" data-cy={'page-handle-invalid-feedback'}>
                {error}
              </div>
            </div>
          </div>
        )}
        {type === 'url' && (
          <div className="pb-2">
            <div className="col">
              <label className="form-label">URL</label>
              <textarea
                onChange={(e) => setPageURL(e.target.value)}
                className="form-control"
                value={pageURL}
                onBlur={(e) => page?.url !== e.target.value && updatePageURL(page?.id, pageURL)}
                minLength="1"
              />
            </div>
          </div>
        )}
        {type === 'app' && (
          <div className="pb-2">
            <div className="col d-flex justify-content-between align-items-center">
              <label className="form-label">Select app</label>
              <Select
                options={appOptions}
                search={true}
                value={
                  isTargetMissing
                    ? { label: 'Undefined app', value: page?.targetCorelationId }
                    : page?.targetCorelationId
                }
                onChange={(value) => {
                  const selected = appOptions.find((opt) => opt.value === value);
                  updatePageTargetApp(
                    page?.id,
                    value,
                    selected?.slug ?? null,
                    selected?.currentVersionId ?? null,
                    moduleId
                  );
                }}
                isLoading={appOptionsLoading}
                placeholder={'Select...'}
                useMenuPortal={false}
                width={'168px'}
                borderRadius="6px"
                styles={{
                  border: `1px solid ${isInvalid ? 'var(--border-danger-strong)' : 'var(--border-default)'} !important`,
                }}
                className={`app-select ${darkMode ? 'select-search-dark' : 'select-search'}`}
              />
            </div>
            {isInvalid && (
              <div className="tw-mt-1 tw-flex tw-items-center tw-gap-1">
                <AlertTriangle className="tw-h-[12px] tw-w-[12px] tw-shrink-0 tw-text-[var(--icon-danger)]" />
                <span className="tw-font-['IBM_Plex_Sans'] tw-text-[11px]/[16px] tw-font-[400] tw-text-[var(--text-danger)]">
                  {linkedAppErrorMessage}
                </span>
              </div>
            )}
          </div>
        )}
        {type === 'all_apps' && (
          <AllAppsSettings
            page={page}
            onGroupByFolderChange={(checked) => updatePageGroupByFolder(page?.id, checked)}
          />
        )}
        {['url', 'app', 'all_apps'].includes(type) && (
          <div className="d-flex justify-content-between align-items-center pb-2">
            <label className="form-label">Open {type === 'url' ? 'URL' : 'app'} in</label>
            <div className="ms-auto position-relative app-mode-switch">
              <ToggleGroup
                onValueChange={(value) => {
                  updatePageTarget(page?.id, value);
                }}
                defaultValue={page?.openIn}
              >
                {OPEN_APP_MODES.map((mode) => (
                  <ToggleGroupItem key={mode.value} value={mode.value}>
                    {mode.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>
        )}
        {type !== 'all_apps' && (
          <div className="pb-3">
            <div className="d-flex justify-content-between align-items-center">
              <label className="form-label font-weight-400 mb-0">Icon</label>
              <Icon
                isVisibilityEnabled={false}
                onChange={(value) => updatePageIcon(page?.id, value)}
                value={page?.icon || 'IconFile'}
              />
            </div>
          </div>
        )}
        <div className={`${['default', 'custom'].includes(type) ? 'pb-3' : ''}`}>
          {type === 'default' && (
            <div className=" d-flex justify-content-between align-items-center pb-2">
              <label className="form-label font-weight-400 mb-0">Mark as home</label>
              <label className={`form-switch`}>
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={isHomePage}
                  onChange={() => markAsHomePage(page?.id)}
                  disabled={isHomePage || resolveReferences(page?.hidden?.value) || page?.disabled}
                />
              </label>
            </div>
          )}
          <HidePageOnNavigation
            hidden={page?.hidden}
            disabled={['default', 'custom'].includes(type) ? page?.disabled : false}
            page={page}
            updatePageVisibility={updatePageVisibility}
            darkMode={darkMode}
            isHomePage={isHomePage}
          />
          {type === 'default' && (
            <div className=" d-flex justify-content-between align-items-center pb-2">
              <label className="form-label font-weight-400 mb-0">Disable page</label>
              <label className={`form-switch`}>
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={page?.disabled}
                  onChange={() => disableOrEnablePage(page?.id, !page.disabled)}
                  disabled={isHomePage}
                />
              </label>
            </div>
          )}
        </div>
        {/* Header and footer belong to the page on screen; links, custom items and groups never are. */}
        {type === 'default' && (
          <>
            <div className="pb-3">
              <div className="section-header pb-2">Page header</div>
              <div className=" d-flex justify-content-between align-items-center pb-2">
                <label style={{ gap: '6px' }} className="form-label font-weight-400 mb-0 d-flex">
                  Show on desktop
                  <LicenseTooltip
                    message={"You don't have access to page headers. Upgrade your plan to access this feature."}
                    placement="bottom"
                    show={!hasCanvasPageHeaderEnabled}
                  >
                    <div className="d-flex align-items-center">
                      {!hasCanvasPageHeaderEnabled && <SolidIcon name="enterprisecrown" />}
                    </div>
                  </LicenseTooltip>
                </label>
                <label className={`form-switch`}>
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={showPageHeaderOnDesktop ?? false}
                    disabled={!hasCanvasPageHeaderEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      togglePageHeader(page?.id, checked, 'desktop');
                    }}
                  />
                </label>
              </div>
              <div className=" d-flex justify-content-between align-items-center pb-2">
                <label style={{ gap: '6px' }} className="form-label font-weight-400 mb-0 d-flex">
                  Show on mobile
                  <LicenseTooltip
                    message={"You don't have access to page headers. Upgrade your plan to access this feature."}
                    placement="bottom"
                    show={!hasCanvasPageHeaderEnabled}
                  >
                    <div className="d-flex align-items-center">
                      {!hasCanvasPageHeaderEnabled && <SolidIcon name="enterprisecrown" />}
                    </div>
                  </LicenseTooltip>
                </label>
                <label className={`form-switch`}>
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={showPageHeaderOnMobile ?? false}
                    disabled={!hasCanvasPageHeaderEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      togglePageHeader(page?.id, checked, 'mobile');
                    }}
                  />
                </label>
              </div>
            </div>
            <div className="pb-3">
              <div className="section-header pb-2">Page footer</div>
              <div className=" d-flex justify-content-between align-items-center pb-2">
                <label style={{ gap: '6px' }} className="form-label font-weight-400 mb-0 d-flex">
                  Show on desktop
                  <LicenseTooltip
                    message={"You don't have access to page footers. Upgrade your plan to access this feature."}
                    placement="bottom"
                    show={!hasCanvasPageFooterEnabled}
                  >
                    <div className="d-flex align-items-center">
                      {!hasCanvasPageFooterEnabled && <SolidIcon name="enterprisecrown" />}
                    </div>
                  </LicenseTooltip>
                </label>
                <label className={`form-switch`}>
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={showPageFooterOnDesktop ?? false}
                    disabled={!hasCanvasPageFooterEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      togglePageFooter(page?.id, checked, 'desktop');
                    }}
                  />
                </label>
              </div>
              <div className=" d-flex justify-content-between align-items-center pb-2">
                <label style={{ gap: '6px' }} className="form-label font-weight-400 mb-0 d-flex">
                  Show on mobile
                  <LicenseTooltip
                    message={"You don't have access to page footers. Upgrade your plan to access this feature."}
                    placement="bottom"
                    show={!hasCanvasPageFooterEnabled}
                  >
                    <div className="d-flex align-items-center">
                      {!hasCanvasPageFooterEnabled && <SolidIcon name="enterprisecrown" />}
                    </div>
                  </LicenseTooltip>
                </label>
                <label className={`form-switch`}>
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={showPageFooterOnMobile ?? false}
                    disabled={!hasCanvasPageFooterEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      togglePageFooter(page?.id, checked, 'mobile');
                    }}
                  />
                </label>
              </div>
            </div>
          </>
        )}
        {['default', 'custom'].includes(type) && (
          <PageEvents type={type} page={page} allPages={pages} onNestedPopoverOpenChange={onNestedPopoverOpenChange} />
        )}
      </Popover.Body>
    </Popover>
  );
});

const PageEvents = ({ type, page, allPages, onNestedPopoverOpenChange }) => {
  const getComponents = useStore((state) => state.getCurrentPageComponents);
  const components = getComponents();

  return (
    <div className="page-events">
      <div className="section-header pb-2">{PAGE_EVENTS_META[type].title}</div>
      <div className="page-events-list">
        <EventManager
          component={{
            component: {
              definition: {
                events: page?.events ?? [],
              },
            },
          }}
          sourceId={page?.id}
          eventSourceType="page"
          eventMetaDefinition={{ events: PAGE_EVENTS_META[type].events, name: 'page' }}
          components={components}
          pages={allPages}
          popOverCallback={(showing) => onNestedPopoverOpenChange?.(showing)}
        />
      </div>
    </div>
  );
};

// Shape of `app` before the app list loads, so autocomplete can still offer its fields.
const SAMPLE_APP_CONTEXT = { id: '', name: '', folder_id: '', folder_name: '' };

// `app` for the hide expression's autocomplete and preview: the first app the menu would list.
const useSampleAppContext = (enabled) => {
  const [sample, setSample] = useState(SAMPLE_APP_CONTEXT);
  const appId = useStore((state) => state.appStore.modules.canvas?.app?.appId);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchMenuApps(appId).then((apps) => {
      // Same choice as the menu: the current app is never listed, so never the sample either.
      const first = apps?.find((menuApp) => menuApp.id !== appId);
      if (!cancelled && first) setSample(toAppContext(first));
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, appId]);
  return useMemo(() => ({ app: sample }), [sample]);
};

// Fields the "Hide these items on navigation" expression can read, once per generated app link.
const ALL_APPS_EXPRESSION_HINT = 'Evaluated for each app. True hides the app.';
const ALL_APPS_EXPRESSION_FIELDS = ['app.id', 'app.name', 'app.folder_id', 'app.folder_name'];

// Nav groups do not nest, so inside one the apps are listed flat whatever the setting says.
// The switch shows that (off, disabled) and keeps the saved choice for when the item moves out.
export const AllAppsSettings = ({ page, onGroupByFolderChange }) => {
  const isInsideNavGroup = !!page?.pageGroupId;
  return (
    <>
      <div className="d-flex justify-content-between align-items-center pb-2">
        <label className="form-label font-weight-400 mb-0">Group by folder</label>
        <label className="form-switch">
          <input
            className="form-check-input"
            type="checkbox"
            data-cy="all-apps-group-by-folder"
            checked={!!page?.groupByFolder && !isInsideNavGroup}
            disabled={isInsideNavGroup}
            onChange={(e) => onGroupByFolderChange(e.target.checked)}
          />
        </label>
      </div>
      {isInsideNavGroup && (
        <div className="tj-text-xxsm tw-pb-2 tw-text-[var(--text-placeholder)]" data-cy="all-apps-group-by-folder-hint">
          Folders can&apos;t be grouped inside a nav group, so apps are listed flat here.
        </div>
      )}
    </>
  );
};

const APP_SCOPES = [
  { label: 'Single app', value: SINGLE_APP_TYPE },
  { label: 'All released apps', value: ALL_APPS_TYPE },
];

// "Add ToolJet app" links one app, or expands into every released app the viewer can open.
// Saved type 'app' is Single app and 'all_apps' is All released apps; an app holds at most one
// All released apps item, so that option is disabled once another item has it.
// The popup renders inside its row, and React bubbles portal clicks to the row's onClick, which
// re-opens the popup with the row's previous type. Stop the click here so the new scope sticks.
export const AppScopeControl = ({ scope, allReleasedAppsTaken, onChange }) => (
  <div className="pb-2" data-cy="app-nav-item-scope" onClick={(event) => event.stopPropagation()}>
    <label className="form-label">Scope</label>
    <ToggleGroup onValueChange={onChange} defaultValue={scope} className="tw-w-full">
      {APP_SCOPES.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="tw-flex-1"
          disabled={option.value === ALL_APPS_TYPE && allReleasedAppsTaken && scope !== ALL_APPS_TYPE}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
    {scope === ALL_APPS_TYPE && (
      <div className="tj-text-xxsm tw-mt-1 tw-text-[var(--text-placeholder)]" data-cy="app-nav-item-scope-hint">
        Each user sees only the released apps they can open.
      </div>
    )}
    {scope !== ALL_APPS_TYPE && allReleasedAppsTaken && (
      <div className="tj-text-xxsm tw-mt-1 tw-text-[var(--text-placeholder)]" data-cy="app-nav-item-scope-hint">
        This app already has an All released apps item.
      </div>
    )}
  </div>
);

// `app` exists only for All released apps; a single item whose expression uses it stays hidden.
const APP_CONTEXT_ERROR = 'app is only available for All released apps, so this item stays hidden';
const rejectAppContext = () => [false, APP_CONTEXT_ERROR];

const HidePageOnNavigation = ({ hidden, darkMode, updatePageVisibility, page, isHomePage, disabled }) => {
  const resolvePageHiddenValue = useStore((state) => state.resolvePageHiddenValue);
  const [forceCodeBox, setForceCodeBox] = useState(hidden?.fxActive);
  // An "All apps" item's expression needs `app`, which only exists per generated link,
  // so it is evaluated when the menu is built, not resolved here for the item itself.
  const isAllApps = page?.type === 'all_apps';
  const scopedVariables = useSampleAppContext(isAllApps);
  // The text being typed, so the error state follows each keystroke, not only the saved value.
  const [draft, setDraft] = useState(hidden?.value);
  useEffect(() => setDraft(hidden?.value), [hidden?.value]);

  return (
    <div className={cx({ 'codeShow-active': forceCodeBox, disabled: disabled }, 'wrapper-div-code-editor pb-2')}>
      <div className={cx('d-flex align-items-center justify-content-between')}>
        <div className={`field`}>
          <InspectorTooltip
            label={
              page?.type === 'default'
                ? 'Hide this page on navigation'
                : page?.type === 'all_apps'
                  ? 'Hide these items on navigation'
                  : 'Hide this item on navigation'
            }
            labelClass={`tj-text-xsm color-slate12 ${forceCodeBox ? 'mb-2' : 'mb-0'} ${
              darkMode && 'color-whitish-darkmode'
            }`}
          />
        </div>
        <div className={`flex-grow-1`}>
          <div
            style={{ marginBottom: forceCodeBox ? '0.5rem' : '0px' }}
            className={`d-flex align-items-center justify-content-end`}
          >
            {!isHomePage && (
              <div className={`col-auto pt-0 mx-1 fx-button-container ${forceCodeBox && 'show-fx-button-container'}`}>
                <FxButton
                  disabled={isHomePage}
                  active={forceCodeBox}
                  onPress={() => {
                    if (forceCodeBox) {
                      setForceCodeBox(false);
                    } else {
                      setForceCodeBox(true);
                    }
                  }}
                />
              </div>
            )}
            {!forceCodeBox && (
              <div className="form-switch m-0">
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={resolveReferences(hidden?.value)}
                  disabled={isHomePage}
                  onChange={(e) => {
                    updatePageVisibility(page?.id, {
                      value: `{{${e.target.checked}}}`,
                      fxActive: forceCodeBox,
                    });

                    if (!isAllApps) resolvePageHiddenValue('canvas', true, page?.id, `{{${e.target.checked}}}`);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
      {forceCodeBox && (
        <ScopedVariablesContext.Provider value={isAllApps ? scopedVariables : null}>
          <CodeHinter
            // Remount on a scope switch, so the editor drops the error state of the other scope.
            key={isAllApps ? 'all-apps' : 'item'}
            initialValue={hidden?.value}
            lang="javascript"
            lineNumbers={false}
            onInputChange={setDraft}
            validationFn={!isAllApps && referencesAppContext(draft) ? rejectAppContext : undefined}
            onChange={(value) => {
              updatePageVisibility(page?.id, {
                value: value,
                fxActive: forceCodeBox,
              });
              if (!isAllApps) resolvePageHiddenValue('canvas', true, page?.id, value);
            }}
          />
        </ScopedVariablesContext.Provider>
      )}
      {forceCodeBox && isAllApps && (
        <div className="tj-text-xxsm tw-mt-1 tw-text-[var(--text-placeholder)]" data-cy="all-apps-expression-hint">
          {ALL_APPS_EXPRESSION_HINT}
          <div className="tw-mt-1 tw-flex tw-flex-wrap tw-gap-1">
            {ALL_APPS_EXPRESSION_FIELDS.map((field) => (
              <code
                key={field}
                className="tw-rounded-[4px] tw-border tw-border-solid tw-border-[var(--border-weak)] tw-px-1"
              >
                {field}
              </code>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

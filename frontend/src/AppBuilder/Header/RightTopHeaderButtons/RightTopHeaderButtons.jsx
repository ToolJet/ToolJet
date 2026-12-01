import React, { useEffect, useState } from 'react';
import { ReleaseVersionButton } from './ReleaseVersionButton';
import { Link } from 'react-router-dom';
import { ManageAppUsers } from './ManageAppUsers';
import { shallow } from 'zustand/shallow';
import queryString from 'query-string';
import { isEmpty } from 'lodash';
import GitSyncManager from '../GitSyncManager';
import LifecycleCTAButton from '../LifecycleCTAButton';
import useStore from '@/AppBuilder/_stores/store';
import PromoteReleaseButton from '@/modules/Appbuilder/components/PromoteReleaseButton';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { getWorkingEnvironment } from '@/_helpers/environmentAccess';

const RightTopHeaderButtons = ({ isModuleEditor, isAppUnsyncedToGit = false }) => {
  const { moduleId } = useModuleContext();
  const { selectedVersion, selectedEnvironment, environments, creationMode } = useStore((state) => ({
    selectedVersion: state.selectedVersion,
    selectedEnvironment: state.selectedEnvironment,
    environments: state.environments,
    creationMode: state.appStore.modules[moduleId]?.app?.creationMode,
  }));

  const isNotPromotedOrReleased =
    !!selectedEnvironment &&
    getWorkingEnvironment(environments)?.id === selectedEnvironment.id &&
    !selectedVersion?.isReleased;
  const isWorkspaceGitApp = creationMode === 'GIT';

  return (
    <div className="d-flex justify-content-end navbar-right-section">
      <div className=" release-buttons">
        <GitSyncManager />
        {/* <PreviewAndShareIcons /> */}
        {/* An unsynced app's "Sync" CTA must stay reachable on every environment/version —
            without this OR, this wrapper never even mounts LifecycleCTAButton outside dev,
            so its own internal isUnsynced exception never gets a chance to run. */}
        {(isNotPromotedOrReleased || isWorkspaceGitApp || isAppUnsyncedToGit) && <LifecycleCTAButton />}
        <div className="navbar-seperator header-share-separator" aria-hidden="true" />
        {/* need to review if we need this or not */}
        {/* {!isModuleEditor && <PromoteReleaseButton />} */}
      </div>
    </div>
  );
};

export const PreviewAndShareIcons = () => {
  const { moduleId } = useModuleContext();
  const {
    featureAccess,
    currentPageHandle,
    selectedEnvironment,
    editingVersion,
    appId,
    app,
    slug,
    isPublic,
    currentVersionId,
    selectedVersion,
  } = useStore(
    (state) => ({
      featureAccess: state.license?.featureAccess,
      currentPageHandle: state?.modules[moduleId].currentPageHandle,
      selectedEnvironment: state.selectedEnvironment,
      editingVersion: state.editingVersion,
      appId: state.appStore.modules[moduleId].app.appId,
      app: state.appStore.modules[moduleId].app.app,
      slug: state.appStore.modules[moduleId].app.slug,
      isPublic: state.appStore.modules[moduleId].app.isPublic,
      currentVersionId: state.currentVersionId,
      selectedVersion: state.selectedVersion,
    }),
    shallow
  );

  const darkMode = localStorage.getItem('darkMode') === 'true';
  const setCurrentMode = useStore((state) => state.setCurrentMode);
  const [appPreviewLink, setAppPreviewLink] = useState();

  useEffect(() => {
    const previewQuery = queryString.stringify({
      version: selectedVersion?.display_name || selectedVersion?.displayName || selectedVersion?.name,
      ...(featureAccess?.multiEnvironment ? { env: selectedEnvironment?.name } : {}),
    });
    setAppPreviewLink(
      editingVersion
        ? `/applications/${slug || appId}/${currentPageHandle}${!isEmpty(previewQuery) ? `?${previewQuery}` : ''}`
        : ''
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, currentVersionId, editingVersion, selectedEnvironment?.id, currentPageHandle]);

  return (
    <>
      <div className="preview-share-wrap navbar-nav flex-row">
        <div className="nav-item">
          {appId && (
            <ManageAppUsers
              currentEnvironment={selectedEnvironment}
              multiEnvironmentEnabled={featureAccess?.multiEnvironment}
              app={app}
              appId={appId}
              slug={slug}
              pageHandle={currentPageHandle}
              darkMode={darkMode}
              isPublic={isPublic ?? false}
            />
          )}
        </div>
      </div>
    </>
  );
};

export default RightTopHeaderButtons;

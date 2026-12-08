import React, { useState, useEffect, useRef } from 'react';
import { authenticationService } from '@/_services';
import { getAvatar, decodeEntities } from '@/_helpers/utils';
import { ToolTip } from '@/_components';
import { useCurrentSessionStore } from '@/_stores/currentSessionStore';
import { shallow } from 'zustand/shallow';
import { CreateOrganization, EditOrganization } from '@/modules/common/components/OrganizationManager';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { WorkspaceDropDown } from '@/modules/dashboard/components';
import { fetchEdition } from '@/modules/common/helpers/utils';

import { useSwitchOrganization } from './useSwitchOrganization';
import WorkspaceSelectorV2 from '@/modules/dashboard/components/OrganizationList/WorkspaceSelectorV2';

/* TODO: 
  each workspace related component has organizations list component which can be moved to a single wrapper. 
  otherwise this component will intiate everytime we switch between pages
*/
const BaseOrganizationList = ({
  workspacesLimit = null,
  LicenseBadge = () => null,
  variant = 'v1',
  loadWorkspacesLimit,
  ...props
}) => {
  const { current_organization_id, admin, super_admin } = authenticationService.currentSessionValue;
  const { fetchOrganizations, organizationList, isGettingOrganizations } = useCurrentSessionStore(
    (state) => ({
      organizationList: state.organizations,
      isGettingOrganizations: state.isGettingOrganizations,
      fetchOrganizations: state.actions.fetchOrganizations,
    }),
    shallow
  );

  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [showEditOrg, setShowEditOrg] = useState(false);

  const edition = fetchEdition();
  const showLicenseInfoToolTip = edition === 'cloud' && super_admin === false;
  const darkMode = localStorage.getItem('darkMode') === 'true';
  useEffect(() => {
    // The v2 switcher loads the list when it opens; its trigger reads the name from the session.
    if (variant === 'v2') return;
    fetchOrganizations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitcherOpen = () => {
    fetchOrganizations();
    loadWorkspacesLimit?.();
  };
  const newTabRef = useRef(false);
  const switchToOrganization = useSwitchOrganization();

  const switchOrganization = (id, newTab = false) => {
    newTabRef.current = newTab;
    switchToOrganization(
      organizationList.find((org) => org.id === id),
      newTab
    );
  };
  const handleOnChange = (id) => {
    if (!newTabRef.current) {
      switchOrganization(id, false);
    }
    newTabRef.current = false;
  };

  const handleAddWorkspace = () => {
    if (
      workspacesLimit != null &&
      variant === 'v1' &&
      !workspacesLimit.canAddUnlimited &&
      workspacesLimit?.percentage >= 100
    )
      return;
    setShowCreateOrg(true);
  };

  const handleEditWorkspace = () => {
    setShowEditOrg(true);
  };

  const options = organizationList
    .map((org) => ({
      value: org.id,
      name: org.name,
      slug: org.slug,
      label: (
        <div className={`align-items-center d-flex tj-org-dropdown  ${darkMode && 'dark-theme'}`}>
          {org.id === current_organization_id ? (
            <div className="current-org-avatar">
              <SolidIcon name="tickv3" fill="#3E63DD" data-cy="add-new-workspace-link" width="21" />
            </div>
          ) : (
            <div
              className="dashboard-org-avatar "
              data-cy={`${String(org.name).toLowerCase().replace(/\s+/g, '-')}-avatar`}
            >
              {getAvatar(org.name)}
            </div>
          )}

          <ToolTip message={org.name} placement="top">
            <div
              className={`org-name ${showLicenseInfoToolTip ? 'license-info-tooltip' : ''}`}
              data-cy={`${String(org.name).toLowerCase().replace(/\s+/g, '-')}-name-selector`}
            >
              <span style={{ color: org.id === current_organization_id ? '#3E63DD' : 'var(--slate12)' }}>
                {decodeEntities(org.name)}
              </span>
            </div>
          </ToolTip>
          {org.id === current_organization_id && admin ? (
            <ToolTip message="Edit" placement="top">
              <div className="current-org-indicator" data-cy="current-org-indicator" onClick={handleEditWorkspace}>
                <SolidIcon name="editable" fill="#3E63DD" data-cy="edit-rectangle-icon" width="16" />
              </div>
            </ToolTip>
          ) : (
            org.id !== current_organization_id && (
              <ToolTip message="Open in new tab" placement="top">
                <div
                  className="current-org-indicator"
                  data-cy="current-org-indicator"
                  onClick={() => switchOrganization(org.id, true)}
                >
                  <SolidIcon name="newtab" fill="var(--icon-strong)" width="16" className="add-new-workspace-icon" />
                </div>
              </ToolTip>
            )
          )}
          {/* need to review the backend api support after refactoring: 
          As this is a cloud specific feature we will need licensing data to be fetched from the backend*/}
          <LicenseBadge org={org} />
        </div>
      ),
    }))
    .sort((a, b) => (a.value === current_organization_id ? -1 : b.value === current_organization_id ? 1 : 0));

  const currentValue = organizationList.find((option) => option?.id === current_organization_id);

  return (
    <>
      {variant === 'v2' && (
        <WorkspaceSelectorV2
          workspaceList={organizationList ?? []}
          onSwitchWorkspace={switchOrganization}
          onCreateNewWorkspace={handleAddWorkspace}
          onEditWorkspace={handleEditWorkspace}
          onOpen={handleSwitcherOpen}
          isLoading={isGettingOrganizations}
          workspacesLimit={workspacesLimit}
        />
      )}

      {variant === 'v1' && (
        <div className="org-select-container">
          <WorkspaceDropDown
            {...(workspacesLimit != null ? { workspacesLimit } : null)}
            isLoading={isGettingOrganizations}
            options={options}
            value={current_organization_id}
            onChange={handleOnChange}
            setShowCreateOrg={setShowCreateOrg}
            handleAddWorkspace={handleAddWorkspace}
            className={`tj-org-select  ${darkMode && 'dark-theme'}`}
            darkMode={darkMode}
            {...props}
          />
          {/* FOR CE : workspace limit will always be passed as null : we are making api call only for ee and cloud */}
        </div>
      )}

      <EditOrganization
        variant={variant}
        showEditOrg={showEditOrg}
        setShowEditOrg={setShowEditOrg}
        currentValue={currentValue}
      />

      <CreateOrganization
        variant={variant}
        showCreateOrg={showCreateOrg}
        setShowCreateOrg={setShowCreateOrg}
        workspacesLimit={workspacesLimit}
      />
    </>
  );
};
export default BaseOrganizationList;

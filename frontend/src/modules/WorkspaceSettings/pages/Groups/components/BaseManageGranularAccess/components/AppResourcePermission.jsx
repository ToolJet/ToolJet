import React, { useState } from 'react';
import GroupChipTD from '../../GroupChipTD';
import '../../../resources/styles/group-permissions.styles.scss';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import { OverlayTrigger, Tooltip } from 'react-bootstrap';
import OverflowTooltip from '@/_components/OverflowTooltip';
import EnvironmentTags from '../../EnvironmentTags';
import { hasOnlyDisabledEnvironments } from '../../EnvironmentTags/EnvironmentTags';

function AppResourcePermissions({
  updateOnlyGranularPermissions,
  permissions,
  currentGroupPermission,
  openEditPermissionModal,
  isEditable,
  environmentOptions,
  hideUnavailableEnvironments,
}) {
  const [onHover, setHover] = useState(false);
  const [notClickable, setNotClickable] = useState(false);
  const isRoleGroup = currentGroupPermission.name == 'admin';
  const disableEditUpdate = currentGroupPermission.name == 'end-user';
  const appsPermissions = permissions.appsGroupPermissions;
  // The row stays clickable so an admin can open it and grant an enabled environment.
  const isNotApplicable = hasOnlyDisabledEnvironments(appsPermissions, environmentOptions);
  let apps = appsPermissions?.groupApps?.map((app) => {
    return app?.app?.name;
  });
  if (permissions.isAll) apps = ['All apps'];

  return (
    <div
      className={`manage-resource-permission ${isNotApplicable ? 'resource-permission-not-applicable' : ''}`}
      onMouseEnter={() => {
        setHover(true);
      }}
      onMouseLeave={() => {
        setHover(false);
      }}
      onClick={() => {
        !isRoleGroup && isEditable && !notClickable && openEditPermissionModal(permissions);
      }}
      data-cy="apps-granular-access"
    >
      <div className="resource-name">
        <SolidIcon name="app" width="20px" className="resource-icon" />

        <div className="resource-text" data-cy={`${permissions.name.toLowerCase().replace(/\s+/g, '-')}-text`}>
          <OverflowTooltip width={160}>{`  ${permissions.name}`}</OverflowTooltip>
        </div>
      </div>

      <div className="text-muted">
        <div className="d-flex apps-permission-wrap flex-column">
          <OverlayTrigger
            overlay={
              disableEditUpdate ? (
                <Tooltip id="tooltip-disable-edit-update">End-user cannot have edit permission</Tooltip>
              ) : (
                <span></span>
              )
            }
            placement="top"
          >
            <div
              onMouseEnter={() => {
                setNotClickable(true);
              }}
              onMouseLeave={() => {
                setNotClickable(false);
              }}
            >
              <label className="form-check form-check-inline">
                <input
                  className="form-check-input"
                  type="radio"
                  onClick={() => {
                    !appsPermissions.canEdit &&
                      updateOnlyGranularPermissions(permissions, {
                        canEdit: !appsPermissions.canEdit,
                        canView: appsPermissions.canEdit,
                      });
                  }}
                  checked={appsPermissions.canEdit}
                  disabled={isRoleGroup || disableEditUpdate || !isEditable || isNotApplicable}
                  data-cy="app-edit-radio"
                />
                <span className="form-check-label" data-cy="app-edit-label">
                  {'Edit'}
                </span>
                {/* <span class={`text-muted tj-text-xxsm ${isRoleGroup && 'check-label-disable'}`}>Create apps in this workspace</span> */}
                <span class={`tj-text-xxsm`} data-cy="app-edit-helper-text">
                  Access to app builder
                </span>
              </label>
            </div>
          </OverlayTrigger>
          <div
            onMouseEnter={() => {
              setNotClickable(true);
            }}
            onMouseLeave={() => {
              setNotClickable(false);
            }}
          >
            <label className="form-check form-check-inline">
              <input
                className="form-check-input"
                type="radio"
                onClick={() => {
                  !appsPermissions.canView &&
                    updateOnlyGranularPermissions(permissions, {
                      canView: !appsPermissions.canView,
                      canEdit: appsPermissions.canView,
                    });
                }}
                checked={appsPermissions.canView}
                disabled={isRoleGroup || disableEditUpdate || !isEditable || isNotApplicable}
                data-cy="app-view-radio"
              />
              <span className="form-check-label" data-cy="app-view-label">
                {'View'}
              </span>
              <span class={`tj-text-xxsm`} data-cy="app-view-helper-text">
                Access preview & released versions of apps
              </span>
            </label>
          </div>
          <OverlayTrigger overlay={<span></span>} placement="top">
            <div
              onMouseEnter={() => {
                setNotClickable(true);
              }}
              onMouseLeave={() => {
                setNotClickable(false);
              }}
            >
              <label className="form-check form-check-inline">
                <input
                  className="form-check-input"
                  type="checkbox"
                  onChange={() => {
                    updateOnlyGranularPermissions(permissions, {
                      hideFromDashboard: !appsPermissions.hideFromDashboard,
                    });
                  }}
                  checked={appsPermissions.hideFromDashboard}
                  disabled={
                    isRoleGroup ||
                    (!appsPermissions.canView && !appsPermissions.canEdit) ||
                    !isEditable ||
                    isNotApplicable
                  }
                  data-cy="app-hide-from-dashboard-radio"
                />
                <span className="form-check-label" data-cy="app-hide-from-dashboard-label">
                  {'Hide from dashboard'}
                </span>
                <span class={`tj-text-xxsm`} data-cy="app-hide-from-dashboard-helper-text">
                  App will be accessible by URL only
                </span>
              </label>
            </div>
          </OverlayTrigger>
        </div>
      </div>
      <div className="environment-column">
        <EnvironmentTags
          permissions={permissions}
          isAll={permissions.isAll}
          environmentOptions={environmentOptions}
          hideUnavailable={hideUnavailableEnvironments}
        />
      </div>
      <div>
        <GroupChipTD groups={apps} />
      </div>
      <div className="edit-icon-container">
        {onHover && (
          <ButtonSolid
            leftIcon="editrectangle"
            className="edit-permission-custom"
            iconWidth="14"
            onClick={() => {
              openEditPermissionModal(permissions);
            }}
            disabled={isRoleGroup || !isEditable}
            data-cy="edit-apps-granular-access"
          />
        )}
      </div>
    </div>
  );
}

export default AppResourcePermissions;

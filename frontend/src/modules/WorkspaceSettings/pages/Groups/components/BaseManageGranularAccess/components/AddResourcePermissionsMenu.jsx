import React from 'react';
import '../../../resources/styles/group-permissions.styles.scss';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import { OverlayTrigger, Tooltip } from 'react-bootstrap';
import { RESOURCE_TYPE } from '../../../constants';

function AddResourcePermissionsMenu({
  openAddPermissionModal,
  resourcesOptions,
  currentGroupPermission,
  darkMode,
  isEditable,
}) {
  const selectResourceIcon = (resourceType) => {
    switch (resourceType) {
      case RESOURCE_TYPE.APPS:
        return 'apps';
      case RESOURCE_TYPE.WORKFLOWS:
        return 'workflows';
      case RESOURCE_TYPE.MODULES:
        return 'apps';
      case RESOURCE_TYPE.DATA_SOURCES:
        return 'datasource';
      case RESOURCE_TYPE.FOLDERS:
        return 'folder';
      case RESOURCE_TYPE.WORKFLOW_FOLDERS:
        return 'folder';
      case RESOURCE_TYPE.MODULE_FOLDERS:
        return 'folder';
      case RESOURCE_TYPE.DATA_SOURCE_FOLDERS:
        return 'folder';
      case RESOURCE_TYPE.TOOLJET_DB_TABLES:
        return 'table';
      default:
        return '';
    }
  };

  const resourceNameMapping = {
    [RESOURCE_TYPE.APPS]: 'Apps',
    [RESOURCE_TYPE.WORKFLOWS]: 'Workflows',
    [RESOURCE_TYPE.MODULES]: 'Modules',
    [RESOURCE_TYPE.DATA_SOURCES]: 'Data source',
    [RESOURCE_TYPE.FOLDERS]: 'App folders',
    [RESOURCE_TYPE.WORKFLOW_FOLDERS]: 'Workflow folders',
    [RESOURCE_TYPE.MODULE_FOLDERS]: 'Module folders',
    [RESOURCE_TYPE.DATA_SOURCE_FOLDERS]: 'Data source folders',
    [RESOURCE_TYPE.TOOLJET_DB_TABLES]: 'ToolJet Database',
  };

  const order = [
    RESOURCE_TYPE.APPS,
    RESOURCE_TYPE.MODULES,
    RESOURCE_TYPE.DATA_SOURCES,
    RESOURCE_TYPE.TOOLJET_DB_TABLES,
    RESOURCE_TYPE.WORKFLOWS,
  ];

  const rank = (type) => {
    const i = order.indexOf(type);
    return i === -1 ? order.length : i; // unknown types go last
  };

  resourcesOptions.sort((a, b) => rank(a) - rank(b));

  return resourcesOptions.length > 1 ? (
    <OverlayTrigger
      rootClose={true}
      trigger="click"
      placement={'top'}
      overlay={
        <div>
          <div className={`settings-card tj-text card ${darkMode && 'dark-theme'}`}>
            {resourcesOptions.map((resource, index) => (
              <ButtonSolid
                key={index}
                variant="tertiary"
                iconWidth="17"
                fill="var(--slate9)"
                className="apps-remove-btn permission-type remove-decoration tj-text-xsm font-weight-600 remove-disabled-bg"
                leftIcon={selectResourceIcon(resource)}
                onClick={() => {
                  openAddPermissionModal(resource);
                }}
                disabled={
                  currentGroupPermission.name === 'end-user' &&
                  [RESOURCE_TYPE.MODULES, RESOURCE_TYPE.MODULE_FOLDERS, RESOURCE_TYPE.DATA_SOURCE_FOLDERS].includes(
                    resource
                  )
                }
                data-cy={`add-${resource.toLowerCase()}-button`}
              >
                <OverlayTrigger
                  key={index}
                  placement="right"
                  overlay={
                    currentGroupPermission.name === 'end-user' &&
                    [RESOURCE_TYPE.MODULES, RESOURCE_TYPE.MODULE_FOLDERS, RESOURCE_TYPE.DATA_SOURCE_FOLDERS].includes(
                      resource
                    ) ? (
                      <Tooltip id={`tooltip-${index}`} style={{ maxWidth: '120px' }}>
                        {resource === RESOURCE_TYPE.MODULES
                          ? 'End-user implicitly gets access'
                          : `End-user cannot access ${resourceNameMapping[resource].toLowerCase()}`}
                      </Tooltip>
                    ) : (
                      <></>
                    )
                  }
                >
                  <span>{resourceNameMapping[resource]}</span>
                </OverlayTrigger>
              </ButtonSolid>
            ))}
          </div>
        </div>
      }
    >
      <div className={'cursor-pointer'}>
        <ButtonSolid
          variant="tertiary"
          iconWidth="17"
          fill="var(--slate9)"
          className="add-icon tj-text-xsm font-weight-600 remove-disabled-bg"
          leftIcon="plus"
          disabled={currentGroupPermission.name === 'admin' || !isEditable}
          data-cy="add-permission-button"
        >
          Add permission
        </ButtonSolid>
      </div>
    </OverlayTrigger>
  ) : (
    <div className={'cursor-pointer'}>
      <ButtonSolid
        variant="tertiary"
        iconWidth="17"
        fill="var(--slate9)"
        className="add-icon tj-text-xsm font-weight-600 remove-disabled-bg"
        leftIcon="plus"
        disabled={currentGroupPermission.name === 'admin' || !isEditable}
        onClick={() => {
          openAddPermissionModal(RESOURCE_TYPE.APPS);
        }}
        data-cy="add-apps-button"
      >
        Add apps
      </ButtonSolid>
    </div>
  );
}

export default AddResourcePermissionsMenu;

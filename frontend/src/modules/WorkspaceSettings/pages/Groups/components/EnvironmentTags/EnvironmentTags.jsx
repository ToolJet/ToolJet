import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { ToolTip } from '@/_components/ToolTip';
import '../../resources/styles/group-permissions.styles.scss';

const ENVIRONMENT_CONFIG = [
  { key: 'canAccessDevelopment', label: 'Development', dataCy: 'env-tag-dev' },
  { key: 'canAccessStaging', label: 'Staging', dataCy: 'env-tag-staging' },
  { key: 'canAccessProduction', label: 'Production', dataCy: 'env-tag-prod' },
  { key: 'canAccessReleased', label: 'Released app', dataCy: 'env-tag-released' },
];

const labelFor = (env, resourceType) => (env.key === 'canAccessReleased' ? `Released ${resourceType}` : env.label);

// An empty list means the environments have not loaded: at least one is always enabled.
export const hasOnlyDisabledEnvironments = (appsPermissions, environmentOptions) => {
  if (!appsPermissions || !environmentOptions?.length) return false;
  const granted = ENVIRONMENT_CONFIG.filter((env) => appsPermissions[env.key] === true);
  return granted.length > 0 && !granted.some((env) => environmentOptions.some((option) => option.value === env.key));
};

// hideUnavailable: no multi-env licence (free or expired) lists only the environments it offers, no warnings.
function EnvironmentTags({ permissions, isAll = false, resourceType = 'app', environmentOptions, hideUnavailable }) {
  const appsPermissions =
    permissions?.appsGroupPermissions ??
    permissions?.dataSourcesGroupPermission ??
    permissions?.foldersGroupPermissions;

  if (!appsPermissions) {
    return (
      <div className="environment-tags-container" data-cy="environment-tags-empty">
        <span className="environment-empty-text">-</span>
      </div>
    );
  }

  const isOffered = (env) => !environmentOptions || environmentOptions.some((option) => option.value === env.key);
  const activeEnvironments = ENVIRONMENT_CONFIG.filter(
    (env) => appsPermissions[env.key] === true && (!hideUnavailable || isOffered(env))
  );

  if (activeEnvironments.length === 0) {
    return (
      <div className="environment-tags-container" data-cy="environment-tags-empty">
        <span className="environment-empty-text">-</span>
      </div>
    );
  }

  return (
    <div className="environment-tags-container" data-cy="environment-tags">
      {activeEnvironments.map((env) =>
        isOffered(env) ? (
          <div key={env.key} className="environment-tag" data-cy={env.dataCy}>
            <span className="environment-tag-label">{labelFor(env, resourceType)}</span>
          </div>
        ) : (
          <ToolTip key={env.key} message="This permission is not applicable since the environment is disabled">
            <div className="environment-tag environment-tag-disabled" data-cy={env.dataCy}>
              <span className="environment-tag-label">{labelFor(env, resourceType)}</span>
              <TriangleAlert size={12} className="tw-text-icon-warning" />
            </div>
          </ToolTip>
        )
      )}
    </div>
  );
}

export default EnvironmentTags;

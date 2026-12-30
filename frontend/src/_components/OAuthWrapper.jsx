import OAuth from '@/_ui/OAuth';
import React, { useState, useEffect, useContext } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getHostURL } from '@/_helpers/routes';
import { datasourceService, authenticationService } from '@/_services';
import { capitalize } from 'lodash';
import { toast } from 'react-hot-toast';
import Button from '@/_ui/Button';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import Input from '@/_ui/Input';
import cx from 'classnames';
import { Modal } from 'react-bootstrap';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { Button as RocketButton } from '@/components/ui/Button/Button';
import { DataSourcePageActionsContext } from '@/modules/dataSources/components/DataSourceManager/DataSourcePageActionsContext';

const OAuthWrapper = ({
  optionchanged,
  createDataSource,
  options,
  isSaving,
  selectedDataSource,
  workspaceConstants,
  optionsChanged,
  isDisabled,
  isWorkspaceBranchLocked = false,
  multiple_auth_enabled,
  scopes,
  oauth_configs,
  currentAppEnvironmentId,
}) => {
  // Inner OAuth fields stay locked when the workspace branch is locked (default
  // branch + branching enabled). The save button uses `isDisabled` alone so an
  // edit to an encrypted field on the default branch can still be saved.
  const isFieldsDisabled = isDisabled || isWorkspaceBranchLocked;
  const pageActionsSlot = useContext(DataSourcePageActionsContext);
  const [authStatus, setAuthStatus] = useState(null);
  const { t } = useTranslation();
  const [initialOptions, setInitialOptions] = useState(null);
  const [initialName, setInitialName] = useState(null);
  useEffect(() => {
    if (selectedDataSource?.id && !initialOptions) {
      setInitialOptions(options);
      setInitialName(selectedDataSource.name);
    }
  }, [selectedDataSource?.id, options, initialOptions]);

  const hasFieldsChanged = () => {
    if (!selectedDataSource?.id || !initialOptions) {
      return true;
    }

    if (selectedDataSource?.name !== initialName) {
      return true;
    }

    const optionKeys = Object.keys(options || {});
    for (const key of optionKeys) {
      const currentValue = options[key]?.value;
      const initialValue = initialOptions[key]?.value;
      if (currentValue !== initialValue) {
        return true;
      }
    }
    return false;
  };
  const isAuthorizationCodeGrant = ['authorization_code', 'authorization_code_pkce'].includes(
    options?.grant_type?.value
  );
  const needConnectionButton =
    selectedDataSource.kind !== 'openapi' && options?.auth_type?.value === 'oauth2' && isAuthorizationCodeGrant;
  const dataSourceNameCapitalize = capitalize(
    selectedDataSource?.plugin?.manifestFile?.data?.source?.name || selectedDataSource?.kind
  );
  const redirectUri = `${getHostURL()}/oauth2/authorize`;

  const docLink =
    selectedDataSource?.pluginId && selectedDataSource.pluginId.trim() !== ''
      ? `https://docs.tooljet.com/docs/marketplace/plugins/marketplace-plugin-${selectedDataSource?.kind}/`
      : `https://docs.tooljet.com/docs/data-sources/${selectedDataSource?.kind}`;

  function authorizeWithProvider() {
    const provider = selectedDataSource?.kind;
    const plugin_id = selectedDataSource?.plugin?.id;
    const source_options = options;
    const organizationId = authenticationService.currentSessionValue?.current_organization_id;
    setAuthStatus('waiting_for_url');

    // Pass envId, orgId to resolve workspace constants on the backend
    const fetchArgs = plugin_id
      ? [provider, plugin_id, source_options, currentAppEnvironmentId, organizationId]
      : [provider, null, source_options, currentAppEnvironmentId, organizationId];

    datasourceService
      .fetchOauth2BaseUrl(...fetchArgs)
      .then((data) => {
        localStorage.setItem('sourceWaitingForOAuth', 'newSource');
        localStorage.setItem('currentAppEnvironmentIdForOauth', currentAppEnvironmentId);
        optionchanged('provider', provider).then(() => {
          optionchanged('oauth2', true);
          if (plugin_id) {
            optionchanged('plugin_id', plugin_id);
          }
        });
        setAuthStatus('waiting_for_token');
        window.open(data.url);
      })
      .catch(({ error }) => {
        toast.error(error);
        setAuthStatus(null);
      });
  }

  function saveDataSource() {
    optionchanged('code', localStorage.getItem('OAuthCode')).then(() => {
      createDataSource();
    });
  }

  return (
    <div>
      <div>
        <OAuth
          isGrpc={false}
          grant_type={options?.grant_type?.value}
          auth_type={options?.auth_type?.value}
          add_token_to={options?.add_token_to?.value}
          header_prefix={options?.header_prefix?.value}
          access_token_url={options?.access_token_url?.value}
          access_token_custom_headers={options?.access_token_custom_headers?.value}
          client_id={options?.client_id?.value}
          client_secret={options?.client_secret?.value}
          client_auth={options?.client_auth?.value}
          company_id={options?.company_id?.value}
          site_url={options?.site_url?.value}
          code_verifier={options?.code_verifier?.value}
          code_challenge_method={options?.code_challenge_method?.value}
          scopes={options?.scopes?.value}
          username={options?.username?.value}
          password={options?.password?.value}
          grpc_apiKey_key={options?.grpc_apikey_key?.value}
          grpc_apiKey_value={options?.grpc_apikey_value?.value}
          bearer_token={options?.bearer_token?.value}
          auth_url={options?.auth_url?.value}
          auth_key={options?.auth_key?.value}
          audience={options?.audience?.value}
          custom_auth_params={options?.custom_auth_params?.value}
          custom_query_params={options?.custom_query_params?.value}
          multiple_auth_enabled={options?.multiple_auth_enabled?.value}
          optionchanged={optionchanged}
          workspaceConstants={workspaceConstants}
          isDisabled={isFieldsDisabled}
          options={options}
          optionsChanged={optionsChanged}
          selectedDataSource={selectedDataSource}
          oauth_configs={oauth_configs}
        />
      </div>
      {oauth_configs?.allowed_scope_field && (
        <div>
          <label className="form-label mt-3">Scope(s)</label>
          <Input
            type="text"
            className="form-control"
            onChange={(e) => optionchanged('scopes', e.target.value)}
            value={scopes}
            workspaceConstants={workspaceConstants}
          />
          {oauth_configs?.scopeHelperText?.length > 0 && (
            <span className="text-muted" style={{ fontSize: '12px' }}>
              {oauth_configs.scopeHelperText}
            </span>
          )}
        </div>
      )}
      <div>
        <label className="form-label mt-3">Redirect URI</label>
        <Input
          value={redirectUri}
          helpText="Save this URL as callback or redirect URL in your OAuth app."
          type="copyToClipboard"
          disabled={true}
          className="form-control"
        />
      </div>
      {options?.auth_type?.value === 'oauth2' && isAuthorizationCodeGrant && (
        <div>
          <label className="form-check form-switch mt-3">
            <input
              className="form-check-input"
              type="checkbox"
              checked={multiple_auth_enabled}
              onChange={() => optionchanged('multiple_auth_enabled', !multiple_auth_enabled)}
              disabled={isFieldsDisabled}
            />
            <div>
              <span className="form-check-label">Authentication required for all users</span>
              <span className="text-muted" style={{ fontSize: '12px' }}>
                Other users will be redirected to OAuth flow once first query of this data source is run in an app.
              </span>
            </div>
          </label>
        </div>
      )}
      {oauth_configs?.allowed_dynamic_params_field && (
        <div>
          <label className="form-check form-switch mt-3">
            <input
              className="form-check-input"
              type="checkbox"
              checked={options?.[oauth_configs.allowed_dynamic_params_field.key]?.value || false}
              onChange={() =>
                optionchanged(
                  oauth_configs.allowed_dynamic_params_field.key,
                  !options?.[oauth_configs.allowed_dynamic_params_field.key]?.value
                )
              }
            />
            <div>
              <span className="form-check-label">{oauth_configs.allowed_dynamic_params_field.label}</span>
              {oauth_configs.allowed_dynamic_params_field.help_text && (
                <span className="text-muted" style={{ fontSize: '12px' }}>
                  {oauth_configs.allowed_dynamic_params_field.help_text}
                </span>
              )}
            </div>
          </label>
        </div>
      )}
      {needConnectionButton &&
        pageActionsSlot &&
        createPortal(
          selectedDataSource?.kind === 'googlesheetsv2' ? (
            <>
              <RocketButton
                variant="secondary"
                isLoading={isSaving}
                disabled={isSaving || isDisabled || !hasFieldsChanged()}
                onClick={() => saveDataSource()}
              >
                {t('globals.save', 'Save')}
              </RocketButton>
              {(!authStatus || authStatus === 'waiting_for_url') && (
                <RocketButton
                  variant="primary"
                  isLoading={authStatus === 'waiting_for_url'}
                  disabled={isSaving || isDisabled || !hasFieldsChanged()}
                  onClick={() => authorizeWithProvider()}
                >
                  {t(`${selectedDataSource.kind}.saveAndConnect${dataSourceNameCapitalize}`, 'Save and Connect')}
                </RocketButton>
              )}
            </>
          ) : (
            <>
              {authStatus === 'waiting_for_token' && (
                <RocketButton
                  variant="primary"
                  isLoading={isSaving}
                  disabled={isSaving}
                  onClick={() => saveDataSource()}
                >
                  {isSaving ? t('globals.saving', 'Saving...') : t('globals.saveDatasource', 'Save data source')}
                </RocketButton>
              )}
              {(!authStatus || authStatus === 'waiting_for_url') && (
                <RocketButton
                  variant="primary"
                  isLoading={authStatus === 'waiting_for_url'}
                  disabled={isSaving}
                  onClick={() => authorizeWithProvider()}
                >
                  {t(
                    `${selectedDataSource.kind}.connect${dataSourceNameCapitalize}`,
                    `Connect to ${dataSourceNameCapitalize}`
                  )}
                </RocketButton>
              )}
            </>
          ),
          pageActionsSlot
        )}
      {needConnectionButton && !pageActionsSlot && (
        <Modal.Footer
          style={{
            marginTop: '32px',
            borderTop: '1px solid var(--border-weak)',
            marginLeft: '-24px',
            marginRight: '-24px',
            paddingLeft: '24px',
            paddingRight: '24px',
            paddingTop: '6px',
            paddingBottom: 0,
          }}
        >
          <>
            <div className="col">
              <SolidIcon name="logs" fill="#3E63DD" width="20" style={{ marginRight: '8px' }} />
              <a
                className="color-primary tj-docs-link tj-text-sm"
                data-cy="link-read-documentation"
                href={docLink}
                target="_blank"
                rel="noreferrer"
              >
                {t('globals.readDocumentation', 'Read documentation')}
              </a>
            </div>
            <div className="col-auto d-flex gap-2">
              {selectedDataSource?.kind === 'googlesheetsv2' ? (
                <>
                  <ButtonSolid
                    className={`m2 googlesheetsv2-save-btn${isSaving ? ' btn-loading' : ''}`}
                    isLoading={isSaving}
                    disabled={isSaving || isDisabled || !hasFieldsChanged()}
                    onClick={() => saveDataSource()}
                    variant="tertiary"
                  >
                    {t('globals.save', 'Save')}
                  </ButtonSolid>
                  {(!authStatus || authStatus === 'waiting_for_url') && (
                    <ButtonSolid
                      className={cx('m2', { 'btn-loading': authStatus === 'waiting_for_url' })}
                      isLoading={authStatus === 'waiting_for_url'}
                      disabled={isSaving || isDisabled || !hasFieldsChanged()}
                      onClick={() => authorizeWithProvider()}
                      variant="primary"
                    >
                      {t(`${selectedDataSource.kind}.saveAndConnect${dataSourceNameCapitalize}`, 'Save and Connect')}
                    </ButtonSolid>
                  )}
                </>
              ) : (
                <>
                  {authStatus === 'waiting_for_token' && (
                    <Button
                      className={`m2 ${isSaving ? ' loading' : ''}`}
                      disabled={isSaving}
                      onClick={() => saveDataSource()}
                    >
                      {isSaving ? t('globals.saving', 'Saving...') : t('globals.saveDatasource', 'Save data source')}
                    </Button>
                  )}

                  {(!authStatus || authStatus === 'waiting_for_url') && (
                    <Button
                      className={cx('m2', { 'btn-loading': authStatus === 'waiting_for_url' })}
                      disabled={isSaving}
                      onClick={() => authorizeWithProvider()}
                    >
                      {t(
                        `${selectedDataSource.kind}.connect${dataSourceNameCapitalize}`,
                        `Connect to ${dataSourceNameCapitalize}`
                      )}
                    </Button>
                  )}
                </>
              )}
            </div>
          </>
        </Modal.Footer>
      )}
    </div>
  );
};

export default OAuthWrapper;

import React, { useState, useContext } from 'react';
import { datasourceService, authenticationService } from '@/_services';
import { toast } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { retrieveWhiteLabelText } from '@white-label/whiteLabelling';
import Radio from '@/_ui/Radio';
import Button from '@/_ui/Button';
import { createPortal } from 'react-dom';
import { Button as RocketButton } from '@/components/ui/Button/Button';
import { DataSourcePageActionsContext } from '@/modules/dataSources/components/DataSourceManager/DataSourcePageActionsContext';

const Googlesheets = ({
  optionchanged,
  createDataSource,
  options,
  isSaving,
  selectedDataSource,
  currentAppEnvironmentId,
  isDisabled,
  isWorkspaceBranchLocked = false,
}) => {
  const [authStatus, setAuthStatus] = useState(null);
  const pageActionsSlot = useContext(DataSourcePageActionsContext);
  const whiteLabelText = retrieveWhiteLabelText();
  const { t } = useTranslation();

  function authGoogle() {
    const provider = 'googlesheets';
    const organizationId = authenticationService.currentSessionValue?.current_organization_id;
    setAuthStatus('waiting_for_url');

    const scope =
      options.access_type?.value === 'read'
        ? 'https://www.googleapis.com/auth/spreadsheets.readonly'
        : 'https://www.googleapis.com/auth/spreadsheets';

    datasourceService
      .fetchOauth2BaseUrl(provider, null, options, currentAppEnvironmentId, organizationId)
      .then((data) => {
        const authUrl = `${data.url}&scope=${scope}&access_type=offline&prompt=consent`;
        localStorage.setItem('sourceWaitingForOAuth', 'newSource');
        localStorage.setItem('currentAppEnvironmentIdForOauth', currentAppEnvironmentId);
        optionchanged('provider', provider).then(() => {
          optionchanged('oauth2', true);
        });
        setAuthStatus('waiting_for_token');
        window.open(authUrl);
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

  // OAuth (v1) has its own Connect/Save buttons instead of the manager's footer.
  const needsOwnConnectButtons =
    options?.authentication_type?.value === 'oauth2' && selectedDataSource?.kind !== 'googlesheetsv2';

  return (
    <div>
      <div className="row">
        <div className="col-md-12">
          <div className="mb-3">
            <div data-cy="google-sheet-connection-form-header" className="form-label">
              {t('globals.authorize', 'Authorize')}
            </div>
            <p
              data-cy="google-sheet-connection-form-description"
              className="text-muted"
              style={{ fontSize: '12px', marginBottom: '12px' }}
            >
              {t(
                'googleSheets.enableReadAndWrite',
                'If you want your ${whiteLabelText} apps to modify your Google sheets, make sure to select read and write access',
                { whiteLabelText }
              )}
            </p>
            <div>
              <Radio
                checked={options?.access_type?.value === 'read'}
                disabled={authStatus === 'waiting_for_token' || isDisabled || isWorkspaceBranchLocked}
                onClick={() => optionchanged('access_type', 'read')}
                text={t('googleSheets.readOnly', 'Read only')}
                helpText={t(
                  'googleSheets.readDataFromSheets',
                  'Your ${whiteLabelText} apps can only read data from Google sheets',
                  { whiteLabelText }
                )}
              />
              <Radio
                checked={options?.access_type?.value === 'write'}
                disabled={authStatus === 'waiting_for_token' || isDisabled || isWorkspaceBranchLocked}
                onClick={() => optionchanged('access_type', 'write')}
                text={t('googleSheets.readWrite', 'Read and write')}
                helpText={t(
                  'googleSheets.readModifySheets',
                  'Your ${whiteLabelText} apps can read data from sheets, modify sheets, and more.',
                  { whiteLabelText }
                )}
              />
            </div>
          </div>
        </div>
      </div>
      {needsOwnConnectButtons &&
        pageActionsSlot &&
        createPortal(
          <>
            {authStatus === 'waiting_for_token' && (
              <RocketButton
                variant="primary"
                isLoading={isSaving}
                disabled={isSaving || isDisabled}
                onClick={() => saveDataSource()}
                data-cy="button-connect-gsheet"
              >
                {isSaving ? t('globals.saving', 'Saving...') : t('globals.saveDatasource', 'Save data source')}
              </RocketButton>
            )}
            {(!authStatus || authStatus === 'waiting_for_url') && (
              <RocketButton
                variant="primary"
                isLoading={authStatus === 'waiting_for_url'}
                disabled={isSaving || isDisabled}
                onClick={() => authGoogle()}
                data-cy="button-connect-gsheet"
              >
                {selectedDataSource?.id ? t('globals.reconnect', 'Reconnect') : t('globals.connect', 'Connect')}{' '}
                {t('googleSheets.toGoogleSheets', 'to Google Sheets')}
              </RocketButton>
            )}
          </>,
          pageActionsSlot
        )}
      {needsOwnConnectButtons && !pageActionsSlot && (
        <div className="row mt-3">
          <center>
            {authStatus === 'waiting_for_token' && (
              <div>
                <Button
                  className={`m2 ${isSaving ? ' loading' : ''}`}
                  disabled={isSaving || isDisabled}
                  onClick={() => saveDataSource()}
                  data-cy="button-connect-gsheet"
                >
                  {isSaving ? t('globals.saving', 'Saving...') : t('globals.saveDatasource', 'Save data source')}
                </Button>
              </div>
            )}

            {(!authStatus || authStatus === 'waiting_for_url') && (
              <Button
                className={`m2 ${authStatus === 'waiting_for_url' ? ' btn-loading' : ''}`}
                disabled={isSaving || isDisabled}
                onClick={() => authGoogle()}
                data-cy="button-connect-gsheet"
              >
                {selectedDataSource?.id ? t('globals.reconnect', 'Reconnect') : t('globals.connect', 'Connect')}{' '}
                {t('googleSheets.toGoogleSheets', 'to Google Sheets')}
              </Button>
            )}
          </center>
        </div>
      )}
    </div>
  );
};

export default Googlesheets;

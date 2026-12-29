import React from 'react';
import { render, screen } from '@testing-library/react';
import OAuthWrapper from '@/_components/OAuthWrapper';

jest.mock('@/_helpers/routes', () => ({ getHostURL: () => 'http://tooljet.test' }));
jest.mock('@/_services', () => ({ datasourceService: {}, authenticationService: {} }));

const renderWrapper = (grant_type) =>
  render(
    <OAuthWrapper
      optionchanged={jest.fn(() => Promise.resolve())}
      optionsChanged={jest.fn()}
      createDataSource={jest.fn()}
      options={{ auth_type: { value: 'oauth2' }, grant_type: { value: grant_type } }}
      selectedDataSource={{ id: 'ds-1', kind: 'kafka', name: 'kafka' }}
      workspaceConstants={[]}
      oauth_configs={{
        allowed_auth_types: ['oauth2'],
        allowed_grant_types: [grant_type],
        allowed_field_groups: { [grant_type]: ['client_id'] },
      }}
    />
  );

describe('OAuthWrapper: Redirect URI', () => {
  it('is left out for the client credentials grant, which has no redirect', () => {
    renderWrapper('client_credentials');
    expect(screen.queryByText('Redirect URI')).not.toBeInTheDocument();
  });

  it('is shown for the authorization code grant', () => {
    renderWrapper('authorization_code');
    expect(screen.getByText('Redirect URI')).toBeInTheDocument();
  });
});

import React from 'react';
import { render, screen } from '@testing-library/react';
import OAuthConfiguration from '@/_ui/OAuth/GrantTypes';

const isFieldAllowed = (fieldName, key, oauth_configs) =>
  (oauth_configs?.allowed_field_groups?.[key] || []).includes(fieldName);

const renderGrant = (grant_type, allowed_field_groups) =>
  render(
    <OAuthConfiguration
      authConfig={{ grant_type, scopes: '' }}
      clientConfig={{}}
      tokenConfig={{}}
      workspaceConfig={{ workspaceConstants: [] }}
      opt={{ selectedDataSource: {}, options: {} }}
      handlers={{ optionchanged: jest.fn(), optionsChanged: jest.fn() }}
      oauth_configs={{ allowed_grant_types: [grant_type], allowed_field_groups }}
      isFieldAllowed={isFieldAllowed}
    />
  );

describe('OAuth grant fields: Client authentication', () => {
  it('shows for the client credentials grant when its field group allows it', () => {
    renderGrant('client_credentials', { client_credentials: ['client_auth'] });
    expect(screen.getByText('Client authentication')).toBeInTheDocument();
  });

  it('still shows when only the authorization code group allows it', () => {
    renderGrant('authorization_code', { authorization_code: ['client_auth'] });
    expect(screen.getByText('Client authentication')).toBeInTheDocument();
  });

  it('stays hidden when no group allows it', () => {
    renderGrant('client_credentials', { client_credentials: ['client_id'] });
    expect(screen.queryByText('Client authentication')).not.toBeInTheDocument();
  });
});

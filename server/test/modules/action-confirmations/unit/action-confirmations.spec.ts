/**
 * @group security
 *
 * Which requests must be confirmed with the password, what a confirmation is bound to, and what the confirm window
 * shows and sends (src/modules/action-confirmations).
 */
import { MODULES } from '@modules/app/constants/modules';
import { PersonalAccessTokenScope } from '@modules/external-apis/constants';
import { actionName, isConfirmedAction } from '@modules/action-confirmations/constants';
import { needsConfirmation } from '@modules/action-confirmations/interceptor';
import { actionDetails, requestHash } from '@modules/action-confirmations/request-binding';
import { isOwnWindowLoad } from '@modules/action-confirmations/controller';
import { Request, Response } from 'express';
import {
  confirmPageHeaders,
  confirmWindowOpenerPolicy,
  fieldLabel,
  renderConfirmPage,
} from '@modules/action-confirmations/page';

describe('isConfirmedAction', () => {
  it('should hold back every write to a module listed as all-writes, and no read', () => {
    expect(isConfirmedAction(MODULES.ORGANIZATION_USER, 'user_invite', { method: 'POST' })).toBe(true);
    expect(isConfirmedAction(MODULES.LOGIN_CONFIGS, undefined, { method: 'PATCH' })).toBe(true);
    expect(isConfirmedAction(MODULES.ORGANIZATION_USER, 'view_all_users', { method: 'GET' })).toBe(false);
  });

  it('should hold back only the listed features of other modules', () => {
    expect(isConfirmedAction(MODULES.GLOBAL_DATA_SOURCE, 'UPDATE', { method: 'PUT' })).toBe(true);
    expect(isConfirmedAction(MODULES.GLOBAL_DATA_SOURCE, 'TEST_CONNECTION', { method: 'POST' })).toBe(false);
    expect(isConfirmedAction(MODULES.PERSONAL_ACCESS_TOKENS, 'CREATE_PAT', { method: 'POST' })).toBe(true);
    expect(isConfirmedAction(MODULES.PERSONAL_ACCESS_TOKENS, 'DELETE_PAT', { method: 'DELETE' })).toBe(false);
  });

  it('should hold back reading secret values, but not global constants', () => {
    const decrypted = (query: Record<string, unknown>) =>
      isConfirmedAction(MODULES.ORGANIZATION_CONSTANT, 'get_decrypted', { method: 'GET', query });
    expect(decrypted({})).toBe(true);
    expect(decrypted({ type: 'Secret' })).toBe(true);
    expect(decrypted({ type: 'Server' })).toBe(true);
    expect(decrypted({ type: 'Global' })).toBe(false);
  });

  it('should leave modules that are not listed alone', () => {
    expect(isConfirmedAction(MODULES.APP, 'create', { method: 'POST' })).toBe(false);
    expect(isConfirmedAction(undefined, undefined, { method: 'POST' })).toBe(false);
  });

  it('should name the action for the confirm window', () => {
    expect(actionName(MODULES.GROUP_PERMISSIONS, 'change_user_role')).toBe("Change a user's role");
    expect(actionName(MODULES.SMTP, 'update')).toBe('Change the email (SMTP) settings');
  });
});

describe('needsConfirmation', () => {
  const user = (fields: Record<string, unknown>) => ({ id: 'u', sessionId: 's', ...fields }) as any;

  it('should ask a browser login signed in with a password', () => {
    expect(needsConfirmation(user({ isPasswordLogin: true }))).toBe(true);
    expect(needsConfirmation(user({ isPasswordLogin: true, isSSOLogin: true }))).toBe(true);
  });

  it('should not ask a browser login signed in with SSO only, for now: it has no password to give', () => {
    expect(needsConfirmation(user({ isSSOLogin: true, isPasswordLogin: false }))).toBe(false);
    expect(needsConfirmation(user({ isSSOLogin: false, isPasswordLogin: false }))).toBe(false);
  });

  it('should ask an embedded app session, where app code runs', () => {
    expect(needsConfirmation(user({ isPATLogin: true, patScope: PersonalAccessTokenScope.APP, patAppId: 'a' }))).toBe(
      true
    );
    expect(needsConfirmation(user({ isPATLogin: true, patAppId: 'a' }))).toBe(true);
  });

  it('should not ask tokens: CLI, API and MCP', () => {
    expect(needsConfirmation(user({ isPATLogin: true, patScope: PersonalAccessTokenScope.WORKSPACE }))).toBe(false);
    expect(needsConfirmation(user({ oauthGrantId: 'g' }))).toBe(false);
  });

  it('should not ask a request without a signed-in session', () => {
    expect(needsConfirmation(undefined)).toBe(false);
    expect(needsConfirmation({ id: 'u', isPasswordLogin: true } as any)).toBe(false);
  });
});

describe('requestHash', () => {
  const base = {
    method: 'POST',
    url: '/api/organization-users',
    workspaceId: 'w',
    body: { email: 'a@x.io', role: 'admin' },
  };

  it('should not depend on the order of body fields', () => {
    expect(requestHash(base)).toBe(requestHash({ ...base, body: { role: 'admin', email: 'a@x.io' } }));
  });

  it('should change with the method, URL, query, workspace or body', () => {
    const hash = requestHash(base);
    expect(requestHash({ ...base, method: 'PUT' })).not.toBe(hash);
    expect(requestHash({ ...base, url: '/api/organization-users/1' })).not.toBe(hash);
    expect(requestHash({ ...base, url: '/api/organization-users?x=1' })).not.toBe(hash);
    expect(requestHash({ ...base, workspaceId: 'other' })).not.toBe(hash);
    expect(requestHash({ ...base, body: { email: 'a@x.io', role: 'end-user' } })).not.toBe(hash);
  });
});

describe('actionDetails', () => {
  it('should list the fields and hide the ones that look secret', () => {
    expect(actionDetails({ id: '42' }, { email: 'bob@x.io', password: 'hunter2', options: { apiKey: 'k' } })).toEqual([
      { name: 'id', value: '42' },
      { name: 'email', value: 'bob@x.io' },
      { name: 'password', value: '(hidden)' },
      { name: 'options', value: '{"apiKey":"k"}' },
    ]);
  });

  it('should leave out fields with nothing to show', () => {
    expect(
      actionDetails(undefined, { email: 'bob@x.io', lastName: '', groups: [], userMetadata: {}, note: null })
    ).toEqual([{ name: 'email', value: 'bob@x.io' }]);
  });

  it('should shorten long values', () => {
    const [{ value }] = actionDetails(undefined, { note: 'x'.repeat(500) });
    expect(value.length).toBe(120);
  });
});

describe('isOwnWindowLoad', () => {
  const load = (headers: Record<string, string>, method = 'GET') => isOwnWindowLoad({ method, headers } as any);
  const popup = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'same-origin' };

  it('should accept a popup or tab opened from ToolJet (also on another port or subdomain), or a typed address', () => {
    expect(load(popup)).toBe(true);
    expect(load({ ...popup, 'sec-fetch-site': 'none' })).toBe(true);
    expect(load({ ...popup, 'sec-fetch-site': 'same-site' })).toBe(true);
  });

  it('should refuse a frame, a script fetch, another site, a POST or a request without fetch metadata', () => {
    expect(load({ ...popup, 'sec-fetch-dest': 'iframe' })).toBe(false);
    expect(load({ ...popup, 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' })).toBe(false);
    expect(load({ ...popup, 'sec-fetch-site': 'cross-site' })).toBe(false);
    expect(load(popup, 'POST')).toBe(false);
    expect(load({})).toBe(false);
  });
});

describe('confirm page', () => {
  const confirmation = {
    id: 'c',
    userId: 'u',
    email: 'olivia@example.com',
    expiresAt: new Date(),
    summary: {
      action: 'Invite a user to the workspace',
      method: 'POST',
      path: '/api/organization-users',
      details: [{ name: 'email', value: '<script>alert(1)</script>' }],
    },
  };

  // Every ToolJet page sends `same-origin` (helmet). Two same-origin pages with that same policy stay connected, so a
  // page on ToolJet's own address (app code in the editor or a member's app) that opened the window could read the
  // password as it's typed. `noopener-allow-popups` cuts even a same-origin opener off.
  it('should keep the opening page out, allow no frames and run only its own script', () => {
    const headers = confirmPageHeaders('n0nce');
    expect(headers['Cross-Origin-Opener-Policy']).toBe('noopener-allow-popups');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Cache-Control']).toBe('no-store');
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['Content-Security-Policy']).toContain("script-src 'nonce-n0nce'");
  });

  it('should show the action and escape what the request sent', () => {
    const html = renderConfirmPage({ nonce: 'n', confirmation, pageKey: 'key</script>', approveUrl: '/api/x/approve' });
    expect(html).toContain('Invite a user to the workspace');
    expect(html).toContain('olivia@example.com');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('key</script>');
  });

  it('should show the fields in plain words, without the API request', () => {
    const html = renderConfirmPage({ nonce: 'n', confirmation, pageKey: 'k', approveUrl: '/api/x/approve' });
    expect(html).toContain('<dt>Email</dt>');
    expect(html).not.toContain('/api/organization-users');
    expect(fieldLabel('firstName')).toBe('First name');
    expect(fieldLabel('group_id')).toBe('Group ID');
    expect(fieldLabel('id')).toBe('ID');
  });
});

describe('confirmWindowOpenerPolicy', () => {
  const openerPolicyFor = (path: string) => {
    const headers: Record<string, string> = { 'Cross-Origin-Opener-Policy': 'same-origin' };
    const res = { setHeader: (name: string, value: string) => (headers[name] = value) } as unknown as Response;
    const next = jest.fn();
    confirmWindowOpenerPolicy('/tooljet/api')({ path } as Request, res, next);
    expect(next).toHaveBeenCalled();
    return headers['Cross-Origin-Opener-Policy'];
  };

  // Any page there, error pages included: app code could otherwise open one, keep its handle and draw a fake password
  // form under a link that looks like the confirm window's.
  it.each([
    ['/tooljet/api/action-confirmations/6f1c9a5e-0d6c-4c55-9d43-1f6f8f6f0c11/page'],
    ['/tooljet/api/action-confirmations/not-an-id/page'],
    ['/tooljet/api/action-confirmations/6f1c9a5e-0d6c-4c55-9d43-1f6f8f6f0c11/pag'],
    ['/tooljet/API/Action-Confirmations/x/page'],
    ['/tooljet/api/%61ction-confirmations/x/page'],
    ['/tooljet/api//action-confirmations/x/page'],
  ])('should cut the opening page off from %s', (path) => {
    expect(openerPolicyFor(path)).toBe('noopener-allow-popups');
  });

  it.each([['/tooljet/api/organization-users'], ['/tooljet/applications/action-confirmations/x']])(
    "should leave helmet's policy on %s",
    (path) => {
      expect(openerPolicyFor(path)).toBe('same-origin');
    }
  );
});

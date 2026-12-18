'use strict';

jest.mock('got', () => ({ __esModule: true, default: jest.fn().mockResolvedValue({ body: '{"ok":true}' }) }));

const got = require('got').default;
const ZendeskQueryService = require('../lib').default;

describe('zendesk subdomain', () => {
  const service = new ZendeskQueryService();
  const run = (subdomain) =>
    service.run({ subdomain, access_token: 'token' }, { operation: 'list_users' }, 'data-source');

  beforeEach(() => got.mockClear());

  it('sends the request to the account on zendesk.com', async () => {
    await run('acme-support').catch(() => undefined);
    expect(got.mock.calls[0][0]).toMatch(/^https:\/\/acme-support\.zendesk\.com\/api\/v2\//);
  });

  it.each([
    ['a subdomain that names another host', 'example.com/x?'],
    ['a subdomain with a path', 'acme/../x'],
    ['a subdomain with credentials', 'user@example.com#'],
    ['a subdomain with a dot', 'acme.example'],
    ['an empty subdomain', ''],
    ['a missing subdomain', undefined],
  ])('refuses %s, and sends nothing', async (_name, subdomain) => {
    await expect(run(subdomain)).rejects.toMatchObject({ name: 'QueryError', message: 'Invalid subdomain' });
    expect(got).not.toHaveBeenCalled();
  });

  it('refuses the same subdomains when it builds the OAuth URLs', async () => {
    expect(() => service.authUrl({ subdomain: 'example.com/x?', client_id: 'id' })).toThrow('Invalid subdomain');
    await expect(
      service.accessDetailsFrom('code', [
        { key: 'subdomain', value: 'example.com/x?' },
        { key: 'client_id', value: 'id' },
        { key: 'client_secret', value: 'secret' },
        { key: 'access_type', value: 'read' },
      ])
    ).rejects.toThrow('Invalid subdomain');
    expect(service.authUrl({ subdomain: 'acme', client_id: 'id' })).toContain('https://acme.zendesk.com/oauth/');
    expect(got).not.toHaveBeenCalled();
  });
});

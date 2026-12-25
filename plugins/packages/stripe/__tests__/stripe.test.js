'use strict';

jest.mock('got', () => ({ __esModule: true, default: jest.fn().mockResolvedValue({ body: '{"ok":true}' }) }));

const got = require('got').default;
const StripeQueryService = require('../lib').default;

describe('stripe', () => {
  const run = (path, pathParams = {}) =>
    new StripeQueryService().run(
      { api_key: 'sk_test' },
      { operation: 'get', path, params: { path: pathParams, query: {}, request: {} } },
      'data-source'
    );

  beforeEach(() => got.mockClear());

  it('sends the request to the Stripe API host', async () => {
    await expect(run('/v1/customers/{id}', { id: 'cus_1' })).resolves.toMatchObject({ status: 'ok' });
    expect(got.mock.calls[0][0]).toBe('https://api.stripe.com/v1/customers/cus_1');
  });

  it.each([
    ['a path that turns the API host into credentials', '@example.com/v1/customers', {}],
    ['a path that extends the host name', '.example.com/v1/customers', {}],
    ['a path parameter that does the same', '{id}', { id: '@example.com/' }],
    ['a path that leaves no valid URL', ':not-a-port/v1/customers', {}],
  ])('refuses %s, and sends nothing', async (_name, path, pathParams) => {
    await expect(run(path, pathParams)).rejects.toMatchObject({ name: 'QueryError' });
    expect(got).not.toHaveBeenCalled();
  });
});

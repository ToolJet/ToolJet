/** @group platform */
import { HttpException, HttpStatus } from '@nestjs/common';
import { AllExceptionsFilter } from '@modules/app/filters/all-exceptions-filter';

const bodyFor = (url: string, originalUrl = url) => {
  const response = { status: jest.fn(), json: jest.fn() };
  response.status.mockReturnValue(response);
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: 'POST', url, originalUrl, headers: {} }),
    }),
  } as any;
  new AllExceptionsFilter({ error: jest.fn() } as any).catch(
    new HttpException(
      { message: 'Connection test is not supported', code: 'TEST_NOT_SUPPORTED' },
      HttpStatus.BAD_REQUEST
    ),
    host
  );
  return response.json.mock.calls[0][0] as { message: string; code?: string };
};

describe('AllExceptionsFilter | External API v2 error code', () => {
  it.each([
    ['/api/v2/ext/workspaces/w/data-sources/d/test-connection'],
    ['/tooljet/api/v2/ext/workspaces/w/data-sources/d/test-connection'],
  ])('should pass the code through on %s', (url) => {
    expect(bodyFor(url)).toMatchObject({ message: 'Connection test is not supported', code: 'TEST_NOT_SUPPORTED' });
  });

  it.each([['/api/data-sources/d/test-connection'], ['/api/ext/users']])(
    'should leave the code out on dashboard and v1 routes (%s)',
    (url) => {
      expect(bodyFor(url).code).toBeUndefined();
    }
  );
});

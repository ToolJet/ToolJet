import { ExecutionContext } from '@nestjs/common';
import { WhitelistPluginGuard } from '../../../../src/modules/data-sources/guards/whitelist-plugin.guard';

const contextFor = (kind: string, body: Record<string, unknown> = { method: 'listTools' }) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ tj_data_source: { kind }, body }) }),
  }) as unknown as ExecutionContext;

describe('WhitelistPluginGuard', () => {
  const guard = new WhitelistPluginGuard();

  it('lets an MCP server data source list its tools for the query editor', () => {
    expect(guard.canActivate(contextFor('mcp'))).toBe(true);
  });

  it('still refuses kinds that are not on the list', () => {
    expect(guard.canActivate(contextFor('restapi'))).toBe(false);
  });

  it('refuses a request without a method name', () => {
    expect(guard.canActivate(contextFor('mcp', {}))).toBe(false);
  });
});

/**
 * @jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js
 */
import manifest from '../lib/manifest.json';
import operations from '../lib/operations.json';
import Mcp from '../lib';

describe('mcp manifest', () => {
  it('should declare the mcp kind with an encrypted bearer token and plain headers', () => {
    expect(manifest.source).toMatchObject({
      kind: 'mcp',
      name: 'MCP server',
      options: { bearer_token: { encrypted: true }, headers: { type: 'array' } },
    });
    expect(manifest.required).toEqual(['url']);
    expect(manifest.defaults.auth_type).toEqual({ value: 'none' });
    expect(operations).toEqual({});
  });

  it('should export a QueryService class', () => {
    const service = new Mcp();
    expect(typeof service.run).toBe('function');
    expect(typeof service.testConnection).toBe('function');
    expect(typeof service.invokeMethod).toBe('function');
  });
});

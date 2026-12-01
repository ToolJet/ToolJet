/** @type {import('ts-jest/dist/types').InitialOptionsTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  // marketplace/ has no Jest runner of its own; run its shared SSRF copy's tests from here.
  roots: ['<rootDir>', '<rootDir>/../marketplace/plugins/common'],
  // Jest 27 can't read package.json "exports"; point the MCP SDK's subpaths at its CommonJS build. Also redirect the SDK's ESM-only dependencies (pkce-challenge is stubbed, OAuth is unused).
  moduleNameMapper: {
    '^@modelcontextprotocol/sdk/(.*)\\.js$': '<rootDir>/node_modules/@modelcontextprotocol/sdk/dist/cjs/$1.js',
    '^pkce-challenge$': '<rootDir>/packages/mcp/__tests__/helpers/pkce-challenge-stub.js',
    '^hono/ws$': '<rootDir>/node_modules/hono/dist/cjs/helper/websocket/index.js',
    '^@hono/node-server$': '<rootDir>/node_modules/@hono/node-server/dist/index.cjs',
  },
  modulePaths: ['<rootDir>/node_modules'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/__tests__/helpers/'],
};

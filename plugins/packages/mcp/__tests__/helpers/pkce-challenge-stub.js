// The MCP SDK imports pkce-challenge for OAuth, which this plugin never uses. The real CommonJS build
// calls a dynamic import() that Jest 27 can't run, so tests map the module to this stub.
module.exports = {
  __esModule: true,
  default: async () => {
    throw new Error('pkce-challenge is stubbed in tests; OAuth is not used by the MCP plugin');
  },
};

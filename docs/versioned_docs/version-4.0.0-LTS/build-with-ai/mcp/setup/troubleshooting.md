---
id: troubleshooting
title: Troubleshooting
---

Fixes for common problems when connecting ToolJet MCP to [Claude Code](/docs/build-with-ai/mcp/setup/claude-code), [Codex](/docs/build-with-ai/mcp/setup/codex), or [other MCP clients](/docs/build-with-ai/mcp/setup/other-clients).

| Symptom | Cause and fix |
| ------- | ------------- |
| The agent only has a `tooljet_status` tool, which says the token is missing | The server didn't get your personal access token. In Claude Code, run `/plugin configure tooljet-app-builder@tooljet` and enter it. For Codex, set `TOOLJET_PAT` in the shell you launch Codex from. For other clients, add it to the `env` block in your MCP configuration. Then restart your client, which reads these values at launch. |
| Tools don't appear at all | Your client didn't start the server. Confirm `node --version` is 20 or newer and that your client can see it. For other MCP clients, also check that the path to `bundle/index.js` is absolute and correct. |
| Calls fail with an authentication error | The token has passed its expiry date, was revoked, or was copied incompletely. Create a fresh one under **Workspace settings > Personal access token**. |
| Calls fail with a connection error | The ToolJet URL is wrong or unreachable from your machine. If your API and UI are on different origins, also set the API URL: **ToolJet API URL** in Claude Code's plugin configuration, or `TOOLJET_URL` for other clients. |
| The agent can't see the workspace you expected | A token's session is pinned to the workspace it was created in. Create a token in that workspace instead. |
| App links or calls go to localhost | The server didn't get your ToolJet URL, so it fell back to a local instance. Set the **ToolJet deployment URL** in Claude Code's plugin configuration, or `TOOLJET_DEPLOYMENT_URL` for other clients. |
| OAuth sign-in says AI client connections are unavailable or the request has expired | A connection request is valid for 10 minutes. Start again from your client. On a self-hosted instance, OAuth works only while a super admin has **Hosted MCP** turned on; otherwise, use a personal access token. |
| OAuth sign-in says you don't have access to connect an AI client | Your account can't access that workspace. Contact your workspace administrator. |
| OAuth sign-in asks you to open the connection in a separate tab | The sign-in page can't run inside an embedded frame. Open the link in its own browser tab. |
| An OAuth connection that worked before stops working | The connection expired, was disconnected under **Profile settings > Connected AI clients**, or was revoked after a password, membership, or login-settings change. Reconnect from your client, for example with `/mcp` in Claude Code or `codex mcp login tooljet-oauth` in Codex. |

## Related

- [Setup](/docs/build-with-ai/mcp/setup)
- [Supported Tools](/docs/build-with-ai/mcp/supported-tools)
- [Security](/docs/build-with-ai/mcp/security)

# MCP server data source (`mcp`)

ToolJet as an MCP **client**: a builder connects a remote MCP server and each query calls one of its tools. Not to be confused with ToolJet acting as an MCP server for AI clients (`frontend/src/McpOAuth`).

## Key files

| File | Purpose |
|---|---|
| `lib/index.ts` | `Mcp` QueryService: `testConnection`, `invokeMethod('listTools')`, `run` (one `tools/call`) |
| `lib/session.ts` | `openSession`: Streamable HTTP first, legacy SSE on a 4xx other than 401/403/429; auth headers |
| `lib/fetch.ts` | The only network path: SSRF URL check + safe DNS lookup, redirects refused, response byte cap |
| `lib/sdk.ts` | The only file that loads the MCP SDK, via untyped require(); hand-written types, because plugins/ compiles with TypeScript 4.9 and the SDK's typings need 5.x |
| `lib/errors.ts` | `toQueryError`: one message per failure kind, never with credentials |
| `lib/saved-tool.ts` | Encode and decode the saved tool copy (`options.savedTool`); the query editor and the Agent node use the same format |
| `lib/arguments.ts`, `lib/result.ts` | Pure: argument clean-up and coercion by schema type, pinned/model merge; tool result mapping |

The query editor lives in `frontend/src/AppBuilder/QueryManager/QueryEditors/Mcp/` (`mcpTool.js` mirrors `lib/saved-tool.ts`; both tests share one encoded vector). App Builder and Workflows use the same editor through `allSources.Mcp`.

## Invariants

- Every request goes through `createMcpFetch`. Don't pass the SDK another `fetch`, and don't let it follow redirects.
- SSRF follows the instance setting and admin allowlist, like REST API. There is no MCP-specific switch.
- A connection lives for one call (`openSession` … `close()` in `finally`). There is no pooling. `close()` gives the Streamable HTTP session DELETE `TERMINATE_BUDGET_MS` (2 s), then closes the client, which aborts it: a server that never answers the DELETE can't hold the caller.
- Listing reads at most `MAX_TOOL_PAGES` (20) pages. A server still sending a `nextCursor` after that fails the listing instead of returning a partial list (a partial list would silently hide the rest from the tool picker, and Refresh would report them as removed).
- The query saves a copy of the tool as `options.savedTool`: base64 of the UTF-8 JSON `{ name, title?, description?, inputSchema, savedAt }` (`lib/saved-tool.ts`). Base64 keeps ToolJet's `{{ }}` resolution away from server-supplied text. `run` decodes it and never lists tools first.
- Only `lib/sdk.ts` may import `@modelcontextprotocol/sdk`; importing it elsewhere breaks the plugins build and can split the SDK's error classes so `instanceof` checks fail.
- Sign-in is none, bearer token (encrypted) or custom headers (not encrypted, like REST API). MCP OAuth is not supported yet.
- `options.modelArguments` (base64 JSON object, written only by the Agent node) is merged under the pinned `options.arguments` (`mergeArguments` in `lib/arguments.ts`): pinned values win and model values are not coerced. A pinned value wins only when filled (not undefined, null or `''`): an empty pinned entry never overrides the model's value. Without `modelArguments` (a plain app query) a required-but-empty value is still sent.
- A call ends at once when the transport reports its response stream gone (`lib/stream-errors.ts`). The Streamable HTTP transport answers a GET without a `Last-Event-ID` header (the optional listen stream) with a local 405, so the SDK never opens it; a GET with `Last-Event-ID` resumes the call's own stream (after the server closed it or the connection dropped) and is allowed through. So "SSE stream disconnected", "Maximum reconnection attempts" and "Failed to reconnect:" can only mean the call's own stream. Exception: once the call's stream has sent an event id (`onresumptiontoken` fired), "SSE stream disconnected" is not final, because the SDK resumes the stream; a resume that keeps failing still ends the call through "Maximum reconnection attempts". On legacy SSE only an `SseError` (the EventSource connection failing) ends the call.

## Tests

`npm test --prefix plugins -- packages/mcp` runs against an in-process MCP server (`__tests__/helpers/test-mcp-server.ts`) on 127.0.0.1, opened through the SSRF runtime allowlist (`__tests__/helpers/ssrf.ts`). Test files importing the SDK need the `@jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js` docblock. CI builds and lints plugins but does not run plugin Jest suites; run them locally.

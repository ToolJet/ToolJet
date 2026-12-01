import { SavedTool } from './types';

// Stored as base64 so ToolJet's {{ }} resolution (which walks every string in query options) never
// touches text that came from the MCP server. The query editor and the Agent node use the same format.
export function encodeSavedTool(tool: SavedTool): string {
  const { name, title, description, inputSchema, savedAt } = tool;
  const ordered = {
    name,
    ...(title ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    inputSchema,
    savedAt,
  };
  return Buffer.from(JSON.stringify(ordered), 'utf8').toString('base64');
}

export function decodeSavedTool(value: unknown): SavedTool | undefined {
  if (typeof value !== 'string' || value === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined;
  try {
    const tool = JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
    const isTool =
      tool &&
      typeof tool.name === 'string' &&
      tool.inputSchema !== null &&
      typeof tool.inputSchema === 'object' &&
      !Array.isArray(tool.inputSchema);
    return isTool ? (tool as SavedTool) : undefined;
  } catch {
    return undefined;
  }
}

// The Agent node's arguments travel the same way: base64 keeps the workflow engine from resolving any
// {{ }} the model wrote, which would otherwise read workflow state or secrets.
export function encodeModelArguments(args: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(args), 'utf8').toString('base64');
}

export function decodeModelArguments(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string' || value === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined;
  try {
    const args = JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
    return args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

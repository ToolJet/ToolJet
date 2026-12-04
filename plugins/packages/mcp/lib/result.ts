export type ContentBlock = { type: string; text?: string; data?: string; mimeType?: string; [key: string]: unknown };
export type CallToolResultLike = { content?: ContentBlock[]; structuredContent?: unknown; isError?: boolean };

const parseText = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const mapBlock = (block: ContentBlock): unknown => {
  if (block.type === 'text') return parseText(block.text ?? '');
  if (block.type === 'image' || block.type === 'audio') {
    return { type: block.type, mimeType: block.mimeType, data: block.data };
  }
  return block;
};

export function mapToolResult(result: CallToolResultLike): unknown {
  if (result.structuredContent !== undefined && result.structuredContent !== null) return result.structuredContent;
  const blocks = (result.content ?? []).map(mapBlock);
  if (blocks.length === 0) return null;
  return blocks.length === 1 ? blocks[0] : blocks;
}

export function toolErrorText(result: CallToolResultLike): string {
  const text = (result.content ?? [])
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n')
    .trim();
  return text || 'The tool reported an error without a message';
}

import { mapToolResult, toolErrorText } from '../lib/result';

describe('mapToolResult', () => {
  it('should prefer structured content', () => {
    expect(mapToolResult({ structuredContent: { total: 3 }, content: [{ type: 'text', text: 'ignored' }] })).toEqual({
      total: 3,
    });
  });

  it('should parse a single JSON text block and keep plain text as a string', () => {
    expect(mapToolResult({ content: [{ type: 'text', text: '{"total":3}' }] })).toEqual({ total: 3 });
    expect(mapToolResult({ content: [{ type: 'text', text: 'hello' }] })).toBe('hello');
  });

  it('should return an array for several blocks and keep media and resources as blocks', () => {
    expect(
      mapToolResult({
        content: [
          { type: 'text', text: 'one' },
          { type: 'image', data: 'iVBOR', mimeType: 'image/png', annotations: { audience: ['user'] } },
          { type: 'resource_link', uri: 'file:///a.txt', name: 'a.txt' },
        ],
      })
    ).toEqual([
      'one',
      { type: 'image', mimeType: 'image/png', data: 'iVBOR' },
      { type: 'resource_link', uri: 'file:///a.txt', name: 'a.txt' },
    ]);
  });

  it('should return null for an empty result', () => {
    expect(mapToolResult({ content: [] })).toBeNull();
    expect(mapToolResult({})).toBeNull();
  });
});

describe('toolErrorText', () => {
  it('should join the text blocks', () => {
    expect(
      toolErrorText({
        isError: true,
        content: [
          { type: 'text', text: 'Invoice 9' },
          { type: 'text', text: 'is locked' },
        ],
      })
    ).toBe('Invoice 9\nis locked');
  });

  it('should fall back when the error has no text', () => {
    expect(toolErrorText({ isError: true, content: [] })).toBe('The tool reported an error without a message');
  });
});

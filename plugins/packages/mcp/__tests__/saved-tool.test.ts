import { decodeModelArguments, decodeSavedTool, encodeModelArguments, encodeSavedTool } from '../lib/saved-tool';

const VECTOR_TOOL = {
  name: 'echo',
  description: 'Say {{secrets.x}} — café',
  inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
  savedAt: '2026-12-01T00:00:00.000Z',
};
const VECTOR_BASE64 =
  'eyJuYW1lIjoiZWNobyIsImRlc2NyaXB0aW9uIjoiU2F5IHt7c2VjcmV0cy54fX0g4oCUIGNhZsOpIiwiaW5wdXRTY2hlbWEiOnsidHlwZSI6Im9iamVjdCIsInByb3BlcnRpZXMiOnsiaWQiOnsidHlwZSI6Im51bWJlciJ9fSwicmVxdWlyZWQiOlsiaWQiXX0sInNhdmVkQXQiOiIyMDI2LTEyLTAxVDAwOjAwOjAwLjAwMFoifQ==';

describe('saved tool copy', () => {
  it('should encode to the shared vector, with no template braces left', () => {
    const encoded = encodeSavedTool(VECTOR_TOOL);
    expect(encoded).toBe(VECTOR_BASE64);
    expect(encoded).not.toContain('{');
  });

  it('should decode the shared vector unchanged, including the {{ }} text', () => {
    expect(decodeSavedTool(VECTOR_BASE64)).toEqual(VECTOR_TOOL);
  });

  it('should keep a title and leave out an absent one', () => {
    const withTitle = { ...VECTOR_TOOL, title: 'Echo' };
    expect(decodeSavedTool(encodeSavedTool(withTitle))).toEqual(withTitle);
    expect(Object.keys(decodeSavedTool(encodeSavedTool(VECTOR_TOOL)))).toEqual([
      'name',
      'description',
      'inputSchema',
      'savedAt',
    ]);
  });

  it('should return undefined for anything that is not a readable copy', () => {
    expect(decodeSavedTool(undefined)).toBeUndefined();
    expect(decodeSavedTool('')).toBeUndefined();
    expect(decodeSavedTool('not base64 !!')).toBeUndefined();
    expect(decodeSavedTool(Buffer.from('{"name":1}').toString('base64'))).toBeUndefined();
    expect(decodeSavedTool(Buffer.from('{"name":"x"}').toString('base64'))).toBeUndefined();
    expect(decodeSavedTool({ name: 'echo' })).toBeUndefined();
  });
});

describe('model arguments', () => {
  it('should round-trip typed values and keep template text as plain text', () => {
    const args = { id: 7, paid: false, tags: ['a'], note: '{{secrets.api_key}}', nested: { x: null } };
    const encoded = encodeModelArguments(args);
    expect(encoded).not.toContain('{');
    expect(decodeModelArguments(encoded)).toEqual(args);
  });

  it('should return undefined for anything that is not an encoded object', () => {
    expect(decodeModelArguments(undefined)).toBeUndefined();
    expect(decodeModelArguments('')).toBeUndefined();
    expect(decodeModelArguments('not base64 !!')).toBeUndefined();
    expect(decodeModelArguments(Buffer.from('[1,2]').toString('base64'))).toBeUndefined();
    expect(decodeModelArguments(Buffer.from('5').toString('base64'))).toBeUndefined();
    expect(decodeModelArguments({ id: 1 })).toBeUndefined();
  });
});

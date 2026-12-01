import {
  argumentFields,
  argumentText,
  compareTools,
  decodeSavedTool,
  encodeSavedTool,
  reconcileArguments,
} from '../mcpTool';

const VECTOR_TOOL = {
  name: 'echo',
  description: 'Say {{secrets.x}} — café',
  inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
  savedAt: '2026-12-01T00:00:00.000Z',
};
const VECTOR_BASE64 =
  'eyJuYW1lIjoiZWNobyIsImRlc2NyaXB0aW9uIjoiU2F5IHt7c2VjcmV0cy54fX0g4oCUIGNhZsOpIiwiaW5wdXRTY2hlbWEiOnsidHlwZSI6Im9iamVjdCIsInByb3BlcnRpZXMiOnsiaWQiOnsidHlwZSI6Im51bWJlciJ9fSwicmVxdWlyZWQiOlsiaWQiXX0sInNhdmVkQXQiOiIyMDI2LTEyLTAxVDAwOjAwOjAwLjAwMFoifQ==';

describe('saved tool copy', () => {
  it('should match the plugin encoding for the shared vector', () => {
    expect(encodeSavedTool(VECTOR_TOOL)).toBe(VECTOR_BASE64);
    expect(decodeSavedTool(VECTOR_BASE64)).toEqual(VECTOR_TOOL);
  });

  it('should round-trip a large schema and a title', () => {
    const big = {
      ...VECTOR_TOOL,
      title: 'Echo',
      inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'é'.repeat(70000) } } },
    };
    expect(decodeSavedTool(encodeSavedTool(big))).toEqual(big);
  });

  it('should return null for unreadable values', () => {
    expect(decodeSavedTool(undefined)).toBeNull();
    expect(decodeSavedTool('')).toBeNull();
    expect(decodeSavedTool('not base64 !!')).toBeNull();
    expect(decodeSavedTool(btoa('{"name":"x"}'))).toBeNull();
    expect(decodeSavedTool({ name: 'echo' })).toBeNull();
  });
});

describe('compareTools', () => {
  const saved = {
    ...VECTOR_TOOL,
    inputSchema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } } },
  };

  it('should say unchanged when only key order differs', () => {
    const listed = {
      name: 'echo',
      description: VECTOR_TOOL.description,
      inputSchema: { properties: { b: { type: 'number' }, a: { type: 'string' } }, type: 'object' },
    };
    expect(compareTools(saved, [listed])).toEqual({ status: 'unchanged' });
  });

  it('should return the listed tool when it changed', () => {
    const listed = { name: 'echo', description: 'New text', inputSchema: saved.inputSchema };
    expect(compareTools(saved, [listed])).toEqual({ status: 'updated', tool: listed });
  });

  it('should say removed when the tool is not listed', () => {
    expect(compareTools(saved, [{ name: 'other', description: '', inputSchema: {} }])).toEqual({ status: 'removed' });
  });
});

describe('argumentFields', () => {
  it('should describe each property with its kind, placeholder and help', () => {
    const fields = argumentFields({
      type: 'object',
      properties: {
        note: { type: 'string', description: 'Free text' },
        status: { type: 'string', enum: ['open', 'paid'] },
        amount: { type: 'integer' },
        paid: { type: 'boolean' },
        filters: { type: 'object' },
        tags: { type: 'array' },
        anything: {},
      },
      required: ['amount'],
    });
    expect(fields).toEqual([
      { name: 'note', required: false, kind: 'string', placeholder: '', helpText: 'Free text' },
      { name: 'status', required: false, kind: 'enum', placeholder: 'open', helpText: 'One of: open, paid' },
      { name: 'amount', required: true, kind: 'number', placeholder: 'Number', helpText: '' },
      { name: 'paid', required: false, kind: 'boolean', placeholder: 'true or false', helpText: '' },
      { name: 'filters', required: false, kind: 'json', placeholder: '{ }', helpText: '' },
      { name: 'tags', required: false, kind: 'json', placeholder: '[ ]', helpText: '' },
      { name: 'anything', required: false, kind: 'string', placeholder: '', helpText: '' },
    ]);
  });

  it('should return no fields for a schema without properties', () => {
    expect(argumentFields({ type: 'object' })).toEqual([]);
    expect(argumentFields(undefined)).toEqual([]);
  });
});

describe('reconcileArguments', () => {
  it('should keep values for fields still in the schema and list removed ones that had a value', () => {
    const schema = { type: 'object', properties: { a: { type: 'string' }, c: { type: 'string' } } };
    expect(reconcileArguments({ a: 'x', b: '{{y}}', d: '' }, schema)).toEqual({
      arguments: { a: 'x' },
      removed: ['b'],
    });
  });
});

describe('argumentText', () => {
  it('should show strings as typed and other values as JSON', () => {
    expect(argumentText('abc')).toBe('abc');
    expect(argumentText(undefined)).toBe('');
    expect(argumentText(null)).toBe('');
    expect(argumentText(5)).toBe('5');
    expect(argumentText({ a: 1 })).toBe('{"a":1}');
  });
});

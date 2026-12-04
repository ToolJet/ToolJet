import { parseEvalImport } from '../../../../src/modules/workflows/helpers/agent-eval-import';

describe('parseEvalImport (json)', () => {
  it('reads cases and expands shorthand expected values to exact', async () => {
    const text = JSON.stringify([
      {
        name: 'Unpaid',
        input: { start: { id: 3 } },
        expected: { total: 375, status: { rule: 'oneOf', values: ['open'] } },
      },
    ]);
    await expect(parseEvalImport('json', text)).resolves.toEqual({
      cases: [
        {
          name: 'Unpaid',
          input: { start: { id: 3 } },
          expected: { total: { rule: 'exact', value: 375 }, status: { rule: 'oneOf', values: ['open'] } },
        },
      ],
      errors: [],
    });
  });

  it('reports bad rows by number and bad JSON as row 0', async () => {
    const text = JSON.stringify([
      { name: '', input: {}, expected: {} },
      { name: 'ok', input: [], expected: {} },
    ]);
    await expect(parseEvalImport('json', text)).resolves.toMatchObject({
      cases: [],
      errors: [
        { row: 1, message: 'name must be 1 to 200 characters' },
        { row: 2, message: 'input must be an object of at most 200 KB' },
      ],
    });
    await expect(parseEvalImport('json', '{nope')).resolves.toEqual({
      cases: [],
      errors: [{ row: 0, message: 'The file is not valid JSON' }],
    });
    await expect(parseEvalImport('json', '{"a":1}')).resolves.toEqual({
      cases: [],
      errors: [{ row: 0, message: 'The JSON must be an array of cases' }],
    });
  });
});

describe('parseEvalImport (mixed rows)', () => {
  it('keeps the valid rows next to the errors of the bad ones', async () => {
    const text = JSON.stringify([
      { name: 'good', input: { a: 1 }, expected: { total: 1 } },
      { name: '', input: {}, expected: {} },
    ]);
    await expect(parseEvalImport('json', text)).resolves.toEqual({
      cases: [{ name: 'good', input: { a: 1 }, expected: { total: { rule: 'exact', value: 1 } } }],
      errors: [{ row: 2, message: 'name must be 1 to 200 characters' }],
    });
  });
});

describe('parseEvalImport (csv)', () => {
  it('builds nested input and exact expected fields from dotted columns', async () => {
    const text =
      'name,input.start.id,input.start.note,expected.total,expected.invoice.status\nUnpaid,3,hello,375,"""open"""\n';
    await expect(parseEvalImport('csv', text)).resolves.toEqual({
      cases: [
        {
          name: 'Unpaid',
          input: { start: { id: 3, note: 'hello' } },
          expected: { total: { rule: 'exact', value: 375 }, 'invoice.status': { rule: 'exact', value: 'open' } },
        },
      ],
      errors: [],
    });
  });

  it('needs a name column and reports rows without a name', async () => {
    await expect(parseEvalImport('csv', 'input.a\n1\n')).resolves.toEqual({
      cases: [],
      errors: [{ row: 0, message: 'The CSV needs a name column' }],
    });
    await expect(parseEvalImport('csv', 'name,input.a\n,1\n')).resolves.toEqual({
      cases: [],
      errors: [{ row: 1, message: 'name must be 1 to 200 characters' }],
    });
  });

  it('skips empty cells', async () => {
    await expect(parseEvalImport('csv', 'name,input.a,expected.b\nx,,\n')).resolves.toEqual({
      cases: [{ name: 'x', input: {}, expected: {} }],
      errors: [],
    });
  });
});

describe('parseEvalImport prototype columns', () => {
  it('rejects a __proto__ column and does not pollute Object.prototype', async () => {
    await expect(parseEvalImport('csv', 'name,input.__proto__.polluted\nx,1\n')).resolves.toEqual({
      cases: [],
      errors: [{ row: 0, message: 'Column "input.__proto__.polluted" is not allowed' }],
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('parseEvalImport (csv blank lines)', () => {
  it('skips blank lines but keeps counting them, so a bad row reports its line in the file', async () => {
    await expect(parseEvalImport('csv', 'name,input.a\nGood,1\n\n,2\n')).resolves.toEqual({
      cases: [{ name: 'Good', input: { a: 1 }, expected: {} }],
      errors: [{ row: 3, message: 'name must be 1 to 200 characters' }],
    });
  });
});

describe('parseEvalImport (json prototype keys in input)', () => {
  it('reports a prototype key nested in a row input', async () => {
    await expect(
      parseEvalImport('json', '[{"name":"x","input":{"a":{"__proto__":{"x":1}}},"expected":{}}]')
    ).resolves.toEqual({ cases: [], errors: [{ row: 1, message: 'input: "a.__proto__" is not allowed' }] });
  });
});

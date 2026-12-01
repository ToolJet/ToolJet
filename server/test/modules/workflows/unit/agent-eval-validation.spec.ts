import {
  validateCaseInput,
  validateExpected,
  validateToolSettings,
} from '../../../../src/modules/workflows/helpers/agent-eval-validation';

describe('validateCaseInput', () => {
  it('accepts a plain object and rejects anything else or anything over 200 KB', () => {
    expect(validateCaseInput({ start: { id: 3 } })).toEqual([]);
    for (const bad of [null, [], 'x', 5])
      expect(validateCaseInput(bad)).toEqual(['input must be an object of at most 200 KB']);
    expect(validateCaseInput({ big: 'x'.repeat(204_800) })).toEqual(['input must be an object of at most 200 KB']);
  });
});

describe('validateExpected', () => {
  it('accepts every rule in its valid shape', () => {
    expect(
      validateExpected({
        total: { rule: 'number', value: 375, tolerance: 0.5 },
        'invoice.status': { rule: 'exact', value: 'open' },
        'ids.0': { rule: 'contains', value: 3 },
        currency: { rule: 'oneOf', values: ['USD', 'EUR'] },
        note: { rule: 'ignore' },
        summary: { rule: 'judge', rubric: 'Mentions the unpaid total' },
      })
    ).toEqual([]);
  });

  it('reports each problem with its path', () => {
    expect(
      validateExpected({
        'bad path!': { rule: 'exact', value: 1 },
        a: { rule: 'fuzzy' },
        b: { rule: 'number', value: '5' },
        c: { rule: 'number', value: 5, tolerance: -1 },
        d: { rule: 'oneOf', values: [] },
        e: { rule: 'judge', rubric: '' },
        f: { rule: 'judge', rubric: 'x'.repeat(2001) },
      })
    ).toEqual([
      'expected: "bad path!" is not a field path',
      'expected.a: rule must be one of exact, number, contains, oneOf, ignore, judge',
      'expected.b: number rule needs a numeric value',
      'expected.c: tolerance must be a number of 0 or more',
      'expected.d: oneOf rule needs a non-empty values list',
      'expected.e: judge rule needs a rubric of 1 to 2000 characters',
      'expected.f: judge rule needs a rubric of 1 to 2000 characters',
    ]);
  });

  it('rejects a non-object expected value', () => {
    expect(validateExpected([])).toEqual(['expected must be an object']);
  });
});

describe('validateToolSettings', () => {
  it('checks the mode and the canned result size', () => {
    expect(validateToolSettings({ n1: { mode: 'stub', result: { ok: true } }, n2: { mode: 'real' } }, 'tools')).toEqual(
      []
    );
    expect(validateToolSettings({ n1: { mode: 'maybe' } }, 'tools')).toEqual(['tools.n1: mode must be stub or real']);
    expect(validateToolSettings({ n1: { mode: 'stub', result: 'x'.repeat(204_800) } }, 'tools')).toEqual([
      'tools.n1: result is larger than 200 KB',
    ]);
  });

  it('checks case stubs without a mode', () => {
    expect(validateToolSettings({ n1: { result: [1, 2] } }, 'stubs')).toEqual([]);
    expect(validateToolSettings({ n1: { result: 'x'.repeat(204_800) } }, 'stubs')).toEqual([
      'stubs.n1: result is larger than 200 KB',
    ]);
  });
});

describe('validateExpected prototype keys', () => {
  it('rejects a __proto__ key as an own field path', () => {
    expect(validateExpected(JSON.parse('{"__proto__": {"rule":"exact","value":1}}'))).toEqual([
      'expected: "__proto__" is not a field path',
    ]);
  });
});

describe('validateCaseInput prototype keys', () => {
  it('rejects a prototype key at any depth with its path', () => {
    expect(validateCaseInput(JSON.parse('{"a":{"__proto__":{"x":1}}}'))).toEqual([
      'input: "a.__proto__" is not allowed',
    ]);
    expect(validateCaseInput({ list: [{ constructor: 1 }] })).toEqual(['input: "list.0.constructor" is not allowed']);
    expect(validateCaseInput({ prototype: 1 })).toEqual(['input: "prototype" is not allowed']);
  });
});

describe('size caps across a whole value', () => {
  it('caps expected at 200 KB in total', () => {
    expect(validateExpected({ a: { rule: 'exact', value: 'x'.repeat(204_800) } })).toEqual([
      'expected must be at most 200 KB',
    ]);
    expect(validateExpected({ a: { rule: 'oneOf', values: ['x'.repeat(204_800)] } })).toEqual([
      'expected must be at most 200 KB',
    ]);
  });

  it('caps the tool settings at 200 KB in total, only once every entry passes', () => {
    const half = { mode: 'stub', result: 'x'.repeat(110_000) };
    expect(validateToolSettings({ n1: half, n2: half }, 'tools')).toEqual(['tools must be at most 200 KB in total']);
    expect(validateToolSettings({ n1: { result: half.result }, n2: { result: half.result } }, 'stubs')).toEqual([
      'stubs must be at most 200 KB in total',
    ]);
    expect(validateToolSettings({ n1: { mode: 'stub', result: 'x'.repeat(204_800) } }, 'tools')).toEqual([
      'tools.n1: result is larger than 200 KB',
    ]);
  });
});

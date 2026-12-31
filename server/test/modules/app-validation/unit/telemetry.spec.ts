/** @group platform */
import type { ValidationResult } from '@modules/app-validation/types';

const issue = (code: string, severity: 'critical' | 'info') => ({
  code,
  severity,
  message: 'customer text',
  path: 'p',
});
const result = {
  errors: [issue('E1', 'critical')],
  warnings: [issue('W1', 'info')],
} as unknown as ValidationResult;

describe('App validation counter', () => {
  const load = async () => (await import('@modules/app-validation/core/telemetry')).countValidationIssues;
  beforeEach(() => jest.resetModules());
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['enforce', 'blocked'],
    ['report', 'reported'],
  ] as const)(
    'in %s mode counts errors as %s and warnings as warned, without message or path',
    async (mode, outcome) => {
      const add = jest.fn();
      const otel = await import('@opentelemetry/api');
      jest.spyOn(otel.metrics, 'getMeter').mockReturnValue({ createCounter: () => ({ add }) } as never);
      (await load())('components', 'ui', mode, result);
      expect(add.mock.calls).toEqual([
        [1, { area: 'components', source: 'ui', mode, code: 'E1', severity: 'critical', outcome }],
        [1, { area: 'components', source: 'ui', mode, code: 'W1', severity: 'info', outcome: 'warned' }],
      ]);
    }
  );

  it('never throws', async () => {
    const otel = await import('@opentelemetry/api');
    jest.spyOn(otel.metrics, 'getMeter').mockImplementation(() => {
      throw new Error('broken');
    });
    const count = await load();
    expect(() => count('components', 'ui', 'enforce', result)).not.toThrow();
  });
});

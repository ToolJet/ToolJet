/** @group platform */
import { UnprocessableEntityException } from '@nestjs/common';
import { planConstantValuesV2 } from '@modules/organization-constants/helpers/v2-values';

const ENVIRONMENTS = ['dev', 'stg', 'prd'];

describe('Workspace Constants v2 | values plan', () => {
  it('should write "*" to every environment', () => {
    expect(planConstantValuesV2([{ environment_id: '*', value: 'x' }], ENVIRONMENTS)).toEqual([
      { value: 'x', environmentIds: ENVIRONMENTS },
    ]);
  });

  it('should group environments that share a value, in request order', () => {
    expect(
      planConstantValuesV2(
        [
          { environment_id: 'dev', value: 'a' },
          { environment_id: 'prd', value: 'b' },
          { environment_id: 'stg', value: 'a' },
        ],
        ENVIRONMENTS
      )
    ).toEqual([
      { value: 'a', environmentIds: ['dev', 'stg'] },
      { value: 'b', environmentIds: ['prd'] },
    ]);
  });

  it.each([
    [
      '"*" combined with another entry',
      [
        { environment_id: '*', value: 'a' },
        { environment_id: 'dev', value: 'b' },
      ],
    ],
    [
      'a repeated environment',
      [
        { environment_id: 'dev', value: 'a' },
        { environment_id: 'dev', value: 'b' },
      ],
    ],
    ['an environment of another workspace', [{ environment_id: 'elsewhere', value: 'a' }]],
  ])('should refuse %s', (_label, values) => {
    expect(() => planConstantValuesV2(values, ENVIRONMENTS)).toThrow(UnprocessableEntityException);
  });
});

/** @group platform */
import LicenseBase from '@modules/licensing/configs/LicenseBase';
import { BASIC_PLAN_TERMS } from '@modules/licensing/constants/PlanTerms';
import { LICENSE_FIELD, LICENSE_TYPE } from '@modules/licensing/constants';
import { getLicenseFieldValue } from '@modules/licensing/helper';

// App tests are on trial and Team and above.
describe('app tests licence term', () => {
  const nextMonth = () => {
    const date = new Date();
    date.setDate(date.getDate() + 30);
    return date;
  };
  const licence = (terms: Record<string, unknown>, plan?: string, expiry: Date = nextMonth()) =>
    new LicenseBase(
      BASIC_PLAN_TERMS,
      { type: LICENSE_TYPE.ENTERPRISE, ...terms },
      new Date(),
      new Date(),
      expiry,
      plan
    );

  it('is on for a trial, which has no plan name', () => {
    expect(licence({ type: LICENSE_TYPE.TRIAL }).appTests).toBe(true);
  });

  it.each(['team', 'Team', 'enterprise', 'flexible', 'business'])('is on for the %s plan', (plan) => {
    expect(licence({}, plan).appTests).toBe(true);
  });

  it.each(['pro', 'starter', 'basicplus', 'Pro'])('is off for the %s plan', (plan) => {
    expect(licence({}, plan).appTests).toBe(false);
  });

  it('is off once the licence has expired', () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    expect(licence({}, 'team', yesterday).appTests).toBe(false);
  });

  it('follows the licence when it names the feature either way', () => {
    expect(licence({ app: { features: { appTests: false } } }, 'team').appTests).toBe(false);
    expect(licence({ app: { features: { appTests: true } } }, 'pro').appTests).toBe(true);
  });

  it('is reported to the frontend and through the licence field', () => {
    const team = licence({}, 'team');
    const pro = licence({}, 'pro');
    expect((team.features as Record<string, unknown>).appTests).toBe(true);
    expect((pro.features as Record<string, unknown>).appTests).toBe(false);
    expect(getLicenseFieldValue(LICENSE_FIELD.APP_TESTS, team)).toBe(true);
    expect(getLicenseFieldValue(LICENSE_FIELD.APP_TESTS, pro)).toBe(false);
  });
});

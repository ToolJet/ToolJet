import { getResourceLimitState } from '../resourceLimit';

// Mirrors the server's generatePayloadForLimits: percentage is null (NaN/Infinity in JSON) when total is 0.
const limited = (current, total) => ({
  canAddUnlimited: false,
  current,
  total,
  percentage: total === 0 ? null : (current / total) * 100,
});

describe('getResourceLimitState', () => {
  const noLimit = {
    isLimitReached: false,
    isLimitReaching: false,
    current: null,
    total: null,
    percentage: null,
  };

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty object (EE before the fetch resolves)', {}],
    ['unlimited plan', { canAddUnlimited: true }],
    ['payload without total (e.g. a workflow level the plan does not define)', { canAddUnlimited: false, current: 4 }],
  ])('reports no limit for %s', (_label, input) => {
    expect(getResourceLimitState(input)).toEqual(noLimit);
    expect(getResourceLimitState(input, { treatZeroTotalAsReached: true })).toEqual(noLimit);
  });

  it('is neither reached nor reaching below 90%', () => {
    expect(getResourceLimitState(limited(5, 20))).toEqual({
      isLimitReached: false,
      isLimitReaching: false,
      current: 5,
      total: 20,
      percentage: 25,
    });
  });

  it('is reaching at exactly 90%', () => {
    expect(getResourceLimitState(limited(18, 20))).toMatchObject({ isLimitReached: false, isLimitReaching: true });
  });

  it('is reaching with one slot left on a small plan, even below 90%', () => {
    // 4/5 = 80%
    expect(getResourceLimitState(limited(4, 5))).toMatchObject({ isLimitReached: false, isLimitReaching: true });
  });

  it('is reaching with one slot left on a 2-workspace plan (50%)', () => {
    expect(getResourceLimitState(limited(1, 2))).toMatchObject({ isLimitReached: false, isLimitReaching: true });
  });

  it('is not reaching two slots below the limit on a plan larger than 10', () => {
    // 10/12 = 83%
    expect(getResourceLimitState(limited(10, 12))).toMatchObject({ isLimitReaching: false });
  });

  it('is reached, and no longer reaching, at 100%', () => {
    expect(getResourceLimitState(limited(5, 5))).toEqual({
      isLimitReached: true,
      isLimitReaching: false,
      current: 5,
      total: 5,
      percentage: 100,
    });
  });

  it('is reached above 100%', () => {
    expect(getResourceLimitState(limited(6, 5))).toMatchObject({ isLimitReached: true, isLimitReaching: false });
  });

  describe('total of 0', () => {
    it.each([0, 3])('is neither reached nor reaching by default (current %i)', (current) => {
      expect(getResourceLimitState(limited(current, 0))).toEqual({
        isLimitReached: false,
        isLimitReaching: false,
        current,
        total: 0,
        percentage: null,
      });
    });

    it.each([0, 3])('is reached with treatZeroTotalAsReached (current %i)', (current) => {
      expect(getResourceLimitState(limited(current, 0), { treatZeroTotalAsReached: true })).toEqual({
        isLimitReached: true,
        isLimitReaching: false,
        current,
        total: 0,
        percentage: null,
      });
    });

    it('does not change any result when the total is above 0', () => {
      [limited(5, 20), limited(18, 20), limited(4, 5), limited(5, 5), limited(6, 5)].forEach((limit) => {
        expect(getResourceLimitState(limit, { treatZeroTotalAsReached: true })).toEqual(getResourceLimitState(limit));
      });
    });
  });
});

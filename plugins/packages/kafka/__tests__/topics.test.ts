// plugins/packages/kafka/__tests__/topics.test.ts
import { isTopicAllowed } from '../lib/topics';

describe('isTopicAllowed', () => {
  it('allows everything when the list is empty', () => {
    expect(isTopicAllowed('x', '')).toBe(true);
    expect(isTopicAllowed('x', undefined)).toBe(true);
  });
  it('matches exact names and prefix* patterns only', () => {
    const list = 'orders, audit.*';
    expect(isTopicAllowed('orders', list)).toBe(true);
    expect(isTopicAllowed('orders2', list)).toBe(false);
    expect(isTopicAllowed('audit.login', list)).toBe(true);
    expect(isTopicAllowed('audit', list)).toBe(false);
  });
});

import { isReleasedAppView } from '../releasedAppView';

describe('isReleasedAppView', () => {
  it('is true for the viewer without any preview parameter', () => {
    expect(isReleasedAppView('view', {})).toBe(true);
    expect(isReleasedAppView('view')).toBe(true);
  });

  it('is false in the editor', () => {
    expect(isReleasedAppView('edit', {})).toBe(false);
  });

  it.each([['version'], ['env'], ['snapshot']])('is false when previewing with a %s parameter', (key) => {
    expect(isReleasedAppView('view', { [key]: 'x' })).toBe(false);
  });
});

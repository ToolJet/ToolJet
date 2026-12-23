import { getDisplayName } from '../items';

describe('getDisplayName', () => {
  test('decodes the escaped characters in an app name', () => {
    expect(getDisplayName({ kind: 'app', name: 'Sales &amp; Ops &lt;beta&gt;' })).toBe('Sales & Ops <beta>');
  });

  test('leaves a folder name as it is', () => {
    expect(getDisplayName({ kind: 'folder', name: 'R&amp;D' })).toBe('R&amp;D');
  });
});

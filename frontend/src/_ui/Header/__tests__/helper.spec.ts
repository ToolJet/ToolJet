import { isWorkspaceGitPage } from '../helper';

describe('isWorkspaceGitPage', () => {
  test.each(['/ws1', '/ws1/data-sources', '/ws1/database', '/ws1/modules', '/ws1/workflows'])(
    'should be a git page for %s',
    (path) => {
      expect(isWorkspaceGitPage(path)).toBe(true);
    }
  );

  test('should not be a git page for the workspace settings', () => {
    expect(isWorkspaceGitPage('/ws1/workspace-settings')).toBe(false);
  });
});

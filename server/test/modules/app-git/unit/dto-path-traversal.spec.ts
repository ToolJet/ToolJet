import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AppGitPushDto, AppGitPullDto, AppGitPullUpdateDto } from '@modules/app-git/dto';

// gitAppName / gitVersionName are joined into the git clone path, so they must reject path
// separators and parent-directory traversal. The one exception is a push's gitAppName, where a
// bare '/' is a legacy resource name handled by the richer 409 invalid_name conflict instead.
function errorsFor(cls: any, payload: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(cls, payload)).map((e) => e.property);
}

describe('app-git DTOs | path-traversal validation', () => {
  const base = { gitAppName: 'my-app', versionId: 'v', lastCommitMessage: 'm', gitVersionName: 'v1' };

  describe('AppGitPushDto', () => {
    it('accepts plain names', () => {
      expect(errorsFor(AppGitPushDto, base)).toEqual([]);
    });

    it.each([
      ['gitAppName', { ...base, gitAppName: '../../tmp/evil' }],
      ['gitAppName', { ...base, gitAppName: 'a\\b' }],
      ['gitVersionName', { ...base, gitVersionName: '../x' }],
      ['gitVersionName', { ...base, gitVersionName: 'a/b' }],
    ])('rejects %s containing a path separator or ..', (field, payload) => {
      expect(errorsFor(AppGitPushDto, payload)).toContain(field);
    });

    // A bare '/' in the pushed app name is a legacy resource name, not a traversal attempt: it is
    // left to the push's 409 invalid_name conflict so the modal can name the resource to rename.
    // '..' and '\' stay rejected here, including in combination with '/'.
    it("lets a bare '/' through to the push's invalid_name conflict check", () => {
      expect(errorsFor(AppGitPushDto, { ...base, gitAppName: 'a/b' })).toEqual([]);
    });

    it("still rejects traversal that also contains '/'", () => {
      expect(errorsFor(AppGitPushDto, { ...base, gitAppName: 'a/../../etc' })).toContain('gitAppName');
    });
  });

  describe('AppGitPullDto', () => {
    it('accepts an omitted (optional) gitAppName', () => {
      expect(errorsFor(AppGitPullDto, { gitAppId: 'x' })).toEqual([]);
    });

    it('rejects a traversal gitAppName when present', () => {
      expect(errorsFor(AppGitPullDto, { gitAppName: '../../etc' })).toContain('gitAppName');
    });
  });

  describe('AppGitPullUpdateDto', () => {
    it('rejects a traversal gitVersionName when present', () => {
      expect(errorsFor(AppGitPullUpdateDto, { gitVersionName: '..\\..\\x' })).toContain('gitVersionName');
    });
  });
});

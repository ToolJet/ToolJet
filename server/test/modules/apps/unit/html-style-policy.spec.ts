import { keepHtmlStylePolicy, withNewAppHtmlStylePolicy } from 'src/modules/apps/html-style-policy';

/**
 * Apps created from now on render HTML content without <style> tags. The policy lives in the
 * version's globalSettings as `stripHtmlStyleTags: true`; settings without the key belong to an
 * older app and keep their styles.
 */
describe('html style policy', () => {
  describe('withNewAppHtmlStylePolicy', () => {
    it("should add the flag to a new app version's settings and keep everything else", () => {
      expect(withNewAppHtmlStylePolicy({ appMode: 'light', canvasMaxWidth: 100 })).toEqual({
        appMode: 'light',
        canvasMaxWidth: 100,
        stripHtmlStyleTags: true,
      });
    });

    it('should set the flag even when the incoming settings turn it off', () => {
      expect(withNewAppHtmlStylePolicy({ stripHtmlStyleTags: false })).toEqual({ stripHtmlStyleTags: true });
    });

    it('should create settings when there are none', () => {
      expect(withNewAppHtmlStylePolicy(undefined)).toEqual({ stripHtmlStyleTags: true });
    });
  });

  describe('keepHtmlStylePolicy', () => {
    it('should keep the flag on when an update tries to turn it off', () => {
      expect(keepHtmlStylePolicy({ stripHtmlStyleTags: true }, { appMode: 'dark', stripHtmlStyleTags: false })).toEqual(
        {
          appMode: 'dark',
          stripHtmlStyleTags: true,
        }
      );
    });

    it('should leave an older app without the flag as it is', () => {
      expect(keepHtmlStylePolicy({ appMode: 'light' }, { appMode: 'dark' })).toEqual({ appMode: 'dark' });
    });
  });
});

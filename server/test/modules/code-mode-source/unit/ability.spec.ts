/** @group platform */
import { FeatureAbilityFactory } from '@modules/code-mode-source/ability';
import { FEATURE_KEY } from '@modules/code-mode-source/constants';
import { MODULES } from '@modules/app/constants/modules';

const granted = (permissions: Record<string, unknown>, appId = 'app-1'): string[] => {
  const keys: string[] = [];
  const can = (features: string | string[]) => keys.push(...([] as string[]).concat(features));
  const factory = Object.create(FeatureAbilityFactory.prototype) as {
    defineAbilityFor: (can: unknown, permissions: unknown, metadata: unknown, request: unknown) => void;
  };
  factory.defineAbilityFor(can, permissions, undefined, { tj_resource_id: appId });
  return keys;
};

const editor = (appRelease: boolean) => ({
  userPermission: { appRelease, [MODULES.APP]: { isAllEditable: true } },
});

describe('FeatureAbilityFactory | Code mode source abilities', () => {
  it('should let an admin record Publish anyway', () => {
    expect(granted({ isAdmin: true })).toContain(FEATURE_KEY.OVERRIDE_TESTS);
  });

  it('should let an editor with the release permission record Publish anyway', () => {
    expect(granted(editor(true))).toContain(FEATURE_KEY.OVERRIDE_TESTS);
  });

  it('should not let an editor without the release permission record Publish anyway', () => {
    const keys = granted(editor(false));
    expect(keys).toContain(FEATURE_KEY.WRITE_SOURCE);
    expect(keys).not.toContain(FEATURE_KEY.OVERRIDE_TESTS);
  });
});

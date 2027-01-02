// Git sync locks table schema authoring the way it locks apps (the server enforces the same rules):
// - creating a table is blocked on the default branch in multi-branch mode;
// - editing or dropping a table is blocked there while the table is synced;
// - a lapsed git licence blocks both. Data actions are never locked, so this hook has no data rule.
import { renderHook } from '@testing-library/react';
import { useTjdbGitLock } from '../useTjdbGitLock';
import { GIT_LOCK_CREATE_REASON, GIT_LOCK_EDIT_REASON, GIT_LOCK_LICENSE_REASON } from '../../constants';

let mockBranchState: {
  isGitSyncConfigured: boolean;
  isGitSyncLicensed?: boolean;
  isMultiBranchingEnabled: boolean;
  currentBranch: { is_default?: boolean; isDefault?: boolean } | null;
};
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) => selector(mockBranchState),
}));

const synced = { is_synced: true };
const unsynced = { is_synced: false };
const neverPushed = { is_synced: null };

const setup = (state: Partial<typeof mockBranchState> = {}) => {
  mockBranchState = {
    isGitSyncConfigured: true,
    isGitSyncLicensed: true,
    isMultiBranchingEnabled: true,
    currentBranch: { is_default: true },
    ...state,
  };
  return renderHook(() => useTjdbGitLock()).result.current;
};

describe('useTjdbGitLock', () => {
  describe('multi-branch mode on the default branch', () => {
    test('should lock creating a table', () => {
      expect(setup().createLockReason).toBe(GIT_LOCK_CREATE_REASON);
    });

    test('should lock editing a synced table', () => {
      expect(setup().editLockReason(synced)).toBe(GIT_LOCK_EDIT_REASON);
    });

    test.each([
      ['unsynced', unsynced],
      ['never pushed', neverPushed],
      ['missing', undefined],
    ])('should let a %s table be edited', (_label, table) => {
      expect(setup().editLockReason(table)).toBeNull();
    });

    test('should read the camelCase default flag too', () => {
      const lock = setup({ currentBranch: { isDefault: true } });
      expect(lock.createLockReason).toBe(GIT_LOCK_CREATE_REASON);
    });
  });

  describe('where the server does not lock', () => {
    test('should not lock on a feature branch', () => {
      const lock = setup({ currentBranch: { is_default: false } });
      expect(lock.createLockReason).toBeNull();
      expect(lock.editLockReason(synced)).toBeNull();
    });

    test('should not lock in single-branch mode', () => {
      const lock = setup({ isMultiBranchingEnabled: false });
      expect(lock.createLockReason).toBeNull();
      expect(lock.editLockReason(synced)).toBeNull();
    });

    test('should not lock when git sync is not configured, whatever the multi-branch default says', () => {
      const lock = setup({ isGitSyncConfigured: false });
      expect(lock.createLockReason).toBeNull();
      expect(lock.editLockReason(synced)).toBeNull();
    });

    test('should not lock before the branch has resolved', () => {
      const lock = setup({ currentBranch: null });
      expect(lock.createLockReason).toBeNull();
      expect(lock.editLockReason(synced)).toBeNull();
    });
  });

  describe('lapsed git licence', () => {
    test('should lock create and every edit, even in single-branch mode or on a feature branch', () => {
      const lock = setup({
        isGitSyncLicensed: false,
        isMultiBranchingEnabled: false,
        currentBranch: { is_default: false },
      });
      expect(lock.createLockReason).toBe(GIT_LOCK_LICENSE_REASON);
      expect(lock.editLockReason(unsynced)).toBe(GIT_LOCK_LICENSE_REASON);
    });

    test('should not lock when git sync is not configured at all', () => {
      const lock = setup({ isGitSyncConfigured: false, isGitSyncLicensed: false });
      expect(lock.createLockReason).toBeNull();
    });

    test('should treat an unknown licence state as licensed', () => {
      const lock = setup({ isGitSyncLicensed: undefined, isMultiBranchingEnabled: false });
      expect(lock.createLockReason).toBeNull();
    });
  });
});

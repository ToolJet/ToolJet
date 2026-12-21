import {
  canReadDataSource,
  canUpdateDataSource,
  canCreateDataSource,
  canDeleteDataSource,
} from '../global-datasources';
import { authenticationService } from '@/_services';

jest.mock('@/_services', () => ({
  authenticationService: { currentSessionValue: {} },
}));

const setSession = (session) => {
  authenticationService.currentSessionValue = session;
};

const withGrants = (grants, userPermissions = {}) => ({
  admin: false,
  super_admin: false,
  user_permissions: userPermissions,
  data_source_group_permissions: grants,
});

describe('global data source permission helpers', () => {
  describe('with an explicit null id (page-level check: does the user hold any grant?)', () => {
    it('allows update and read when the user can configure specific data sources', () => {
      setSession(withGrants({ configurable_data_source_id: ['ds-1'] }));
      expect(canUpdateDataSource(null)).toBe(true);
      expect(canReadDataSource(null)).toBe(true);
    });

    it('allows read, but not update, when the user can only use specific data sources', () => {
      setSession(withGrants({ usable_data_sources_id: ['ds-1'] }));
      expect(canReadDataSource(null)).toBe(true);
      expect(canUpdateDataSource(null)).toBe(false);
    });

    it('denies both when the user holds no grant', () => {
      setSession(withGrants({ configurable_data_source_id: [], usable_data_sources_id: [] }));
      expect(canReadDataSource(null)).toBe(false);
      expect(canUpdateDataSource(null)).toBe(false);
    });

    it('returns a boolean, not a list length', () => {
      setSession(withGrants({ configurable_data_source_id: ['ds-1', 'ds-2'] }));
      expect(canUpdateDataSource(null)).toBe(true);
    });

    it('does not treat an omitted id as a page-level check', () => {
      setSession(withGrants({ configurable_data_source_id: ['ds-1'], usable_data_sources_id: ['ds-1'] }));
      expect(canUpdateDataSource()).toBe(false);
      expect(canReadDataSource(undefined)).toBe(false);
    });
  });

  describe('with an id (that data source only)', () => {
    it('allows update only for a configurable id', () => {
      setSession(withGrants({ configurable_data_source_id: ['ds-1'] }));
      expect(canUpdateDataSource('ds-1')).toBe(true);
      expect(canUpdateDataSource('ds-2')).toBe(false);
    });

    it('allows read only for a usable id', () => {
      setSession(withGrants({ usable_data_sources_id: ['ds-1'] }));
      expect(canReadDataSource('ds-1')).toBe(true);
      expect(canReadDataSource('ds-2')).toBe(false);
    });

    it('lets a configurable id also be read', () => {
      setSession(withGrants({ configurable_data_source_id: ['ds-1'] }));
      expect(canReadDataSource('ds-1')).toBe(true);
    });
  });

  describe('workspace-wide grants', () => {
    it('allows every id with is_all_configurable', () => {
      setSession(withGrants({ is_all_configurable: true }));
      expect(canUpdateDataSource('anything')).toBe(true);
      expect(canUpdateDataSource()).toBe(true);
    });

    it('allows every id with is_all_usable, read only', () => {
      setSession(withGrants({ is_all_usable: true }));
      expect(canReadDataSource('anything')).toBe(true);
      expect(canUpdateDataSource('anything')).toBe(false);
    });

    it('treats create permission as full configure access', () => {
      setSession(withGrants({}, { data_source_create: true }));
      expect(canCreateDataSource()).toBe(true);
      expect(canUpdateDataSource('anything')).toBe(true);
    });

    it('treats admin as allowed for every action', () => {
      setSession({ admin: true, data_source_group_permissions: {} });
      expect(canCreateDataSource()).toBe(true);
      expect(canDeleteDataSource()).toBe(true);
      expect(canUpdateDataSource('x')).toBe(true);
    });
  });
});

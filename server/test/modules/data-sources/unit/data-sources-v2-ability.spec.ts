/** @group platform */
import { Ability, AbilityBuilder } from '@casl/ability';
import { DataSource } from '@entities/data_source.entity';
import { User } from '@entities/user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { UserAllPermissions } from '@modules/app/types';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';
import { FEATURE_KEY } from '@modules/data-sources/constants';
import { FeatureAbility, FeatureAbilityFactory } from '@modules/data-sources/ability';
import { loadViewableDataSourceIdsV2, viewableDataSourceIdsV2 } from '@modules/data-sources/ability/v2-visibility';

const DATA_SOURCE_ID = 'ds-1';

type DataSourcePermission = {
  isAllConfigurable?: boolean;
  isAllUsable?: boolean;
  configurableDataSourceId?: string[];
  usableDataSourcesId?: string[];
};

type Shape = {
  role?: 'superAdmin' | 'admin' | 'builder' | 'endUser';
  dataSourceCreate?: boolean;
  dataSourceDelete?: boolean;
  dataSource?: DataSourcePermission;
};

const permissionsFor = ({
  role = 'builder',
  dataSourceCreate = false,
  dataSourceDelete = false,
  dataSource = {},
}: Shape) =>
  ({
    isAdmin: role === 'admin',
    isSuperAdmin: role === 'superAdmin',
    isBuilder: role === 'builder',
    isEndUser: role === 'endUser',
    dataSourceCreate,
    dataSourceDelete,
    [MODULES.GLOBAL_DATA_SOURCE]: {
      isAllConfigurable: false,
      isAllUsable: false,
      configurableDataSourceId: [],
      usableDataSourcesId: [],
      ...dataSource,
    },
  }) as unknown as UserPermissions;

const buildAbility = (shape: Shape, resourceId = DATA_SOURCE_ID): FeatureAbility => {
  const userPermission = permissionsFor(shape);
  const { can, build } = new AbilityBuilder<FeatureAbility>(Ability);
  const factory = new FeatureAbilityFactory({} as AbilityService);
  const all = {
    superAdmin: userPermission.isSuperAdmin,
    isAdmin: userPermission.isAdmin,
    isBuilder: userPermission.isBuilder,
    isEndUser: userPermission.isEndUser,
    user: { id: 'u1' },
    resource: [],
    userPermission,
  } as unknown as UserAllPermissions;
  (factory as unknown as { defineAbilityFor: (...args: unknown[]) => void }).defineAbilityFor(can, all, undefined, {
    tj_resource_id: resourceId,
  });
  return build({ detectSubjectType: (item) => (item as unknown as { constructor: typeof DataSource }).constructor });
};

const SHAPES: [string, Shape][] = [
  ['super admin', { role: 'superAdmin' }],
  ['admin', { role: 'admin' }],
  ['builder with create', { dataSourceCreate: true }],
  ['builder with delete only', { dataSourceDelete: true }],
  ['builder who may configure all', { dataSource: { isAllConfigurable: true } }],
  ['builder who may use all', { dataSource: { isAllUsable: true } }],
  ['builder who may configure this one', { dataSource: { configurableDataSourceId: [DATA_SOURCE_ID] } }],
  ['builder who may configure another one', { dataSource: { configurableDataSourceId: ['ds-other'] } }],
  ['builder who may use this one', { dataSource: { usableDataSourcesId: [DATA_SOURCE_ID] } }],
  ['builder who may use another one', { dataSource: { usableDataSourcesId: ['ds-other'] } }],
  ['end user', { role: 'endUser' }],
  ['end user who may use this one', { role: 'endUser', dataSource: { usableDataSourcesId: [DATA_SOURCE_ID] } }],
];

const SHARED_RULES: [FEATURE_KEY, FEATURE_KEY][] = [
  [FEATURE_KEY.LIST_DATA_SOURCES_V2, FEATURE_KEY.GET],
  [FEATURE_KEY.GET_DATA_SOURCE_V2, FEATURE_KEY.GET],
  [FEATURE_KEY.LIST_DATA_SOURCE_QUERIES_V2, FEATURE_KEY.QUERIES_LINKED_TO_DATASOURCE],
  [FEATURE_KEY.TEST_DATA_SOURCE_CONNECTION_V2, FEATURE_KEY.TEST_CONNECTION],
];

describe('Data Sources v2 ability | dashboard and External API v2 rules in one place', () => {
  describe.each(SHAPES)('%s', (_, shape) => {
    const ability = buildAbility(shape);

    it.each(SHARED_RULES)('should allow %s exactly when the dashboard allows %s', (v2Key, dashboardKey) => {
      expect(ability.can(v2Key, DataSource)).toBe(ability.can(dashboardKey, DataSource));
    });
  });

  it('should let an end user read data sources but not list their queries or test them', () => {
    const ability = buildAbility({ role: 'endUser' });
    expect(ability.can(FEATURE_KEY.GET_DATA_SOURCE_V2, DataSource)).toBe(true);
    expect(ability.can(FEATURE_KEY.LIST_DATA_SOURCE_QUERIES_V2, DataSource)).toBe(false);
    expect(ability.can(FEATURE_KEY.TEST_DATA_SOURCE_CONNECTION_V2, DataSource)).toBe(false);
  });

  it('should let a user test a data source they may use, but not list its queries', () => {
    const ability = buildAbility({ dataSource: { usableDataSourcesId: [DATA_SOURCE_ID] } });
    expect(ability.can(FEATURE_KEY.TEST_DATA_SOURCE_CONNECTION_V2, DataSource)).toBe(true);
    expect(ability.can(FEATURE_KEY.LIST_DATA_SOURCE_QUERIES_V2, DataSource)).toBe(false);
  });

  it('should not let a user test a data source they were not granted', () => {
    const ability = buildAbility({ dataSource: { usableDataSourcesId: ['ds-other'] } });
    expect(ability.can(FEATURE_KEY.TEST_DATA_SOURCE_CONNECTION_V2, DataSource)).toBe(false);
  });

  it('should let the delete permission list queries but not test a connection', () => {
    const ability = buildAbility({ dataSourceDelete: true });
    expect(ability.can(FEATURE_KEY.LIST_DATA_SOURCE_QUERIES_V2, DataSource)).toBe(true);
    expect(ability.can(FEATURE_KEY.TEST_DATA_SOURCE_CONNECTION_V2, DataSource)).toBe(false);
  });
});

describe('Data Sources v2 visibility', () => {
  it.each<[string, Shape]>([
    ['super admin', { role: 'superAdmin' }],
    ['admin', { role: 'admin' }],
    ['create permission', { dataSourceCreate: true }],
    ['delete permission', { dataSourceDelete: true }],
    ['configure all', { dataSource: { isAllConfigurable: true } }],
    ['use all', { dataSource: { isAllUsable: true } }],
  ])('should show every data source to a caller with %s', (_, shape) => {
    expect(viewableDataSourceIdsV2(permissionsFor(shape))).toBeNull();
  });

  it('should show the data sources a caller may use or configure, once each', () => {
    const permissions = permissionsFor({
      dataSource: { usableDataSourcesId: ['ds-a', 'ds-b'], configurableDataSourceId: ['ds-b', 'ds-c'] },
    });
    expect(viewableDataSourceIdsV2(permissions)).toEqual(['ds-a', 'ds-b', 'ds-c']);
  });

  it('should show no granted data source to a caller without data source permissions', () => {
    expect(viewableDataSourceIdsV2(permissionsFor({ role: 'endUser' }))).toEqual([]);
    const withoutModule = { isAdmin: false, isSuperAdmin: false } as UserPermissions;
    expect(viewableDataSourceIdsV2(withoutModule)).toEqual([]);
  });

  describe('loadViewableDataSourceIdsV2', () => {
    const user = { id: 'u1', organizationId: 'ws-1', userType: 'workspace' } as User;

    it('should not look up permissions for a super admin', async () => {
      const abilityService = { resourceActionsPermission: jest.fn() } as unknown as AbilityService;

      await expect(
        loadViewableDataSourceIdsV2(abilityService, { ...user, userType: 'instance' } as User, 'ws-1')
      ).resolves.toBeNull();
      expect(abilityService.resourceActionsPermission).not.toHaveBeenCalled();
    });

    it('should load the permissions in the target workspace and leave them for the permission check', async () => {
      const permissions = permissionsFor({ dataSource: { usableDataSourcesId: ['ds-a'] } });
      const resourceActionsPermission = jest.fn().mockResolvedValue(permissions);
      const holder: { tj_user_permissions?: UserPermissions } = {};

      const ids = await loadViewableDataSourceIdsV2(
        { resourceActionsPermission } as unknown as AbilityService,
        user,
        'ws-2',
        holder
      );

      expect(ids).toEqual(['ds-a']);
      expect(resourceActionsPermission).toHaveBeenCalledWith(user, {
        organizationId: 'ws-2',
        resources: [{ resource: MODULES.GLOBAL_DATA_SOURCE }],
      });
      expect(holder.tj_user_permissions).toBe(permissions);
    });

    it('should reuse permissions already on the request', async () => {
      const resourceActionsPermission = jest.fn();
      const holder = { tj_user_permissions: permissionsFor({ dataSource: { usableDataSourcesId: ['ds-z'] } }) };

      const ids = await loadViewableDataSourceIdsV2(
        { resourceActionsPermission } as unknown as AbilityService,
        user,
        'ws-1',
        holder
      );

      expect(ids).toEqual(['ds-z']);
      expect(resourceActionsPermission).not.toHaveBeenCalled();
    });
  });
});

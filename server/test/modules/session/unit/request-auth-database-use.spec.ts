/** @group platform */
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { ormconfig } from 'ormconfig';
import { UserSessions } from '@entities/user_sessions.entity';
import { LicenseRepository } from '@modules/licensing/repository';
import { MetadataUtilService } from '@modules/meta/util.service';
import { SessionUtilService } from '@modules/session/util.service';
import { UserRepository } from '@modules/users/repositories/repository';
import { setConnectionInstance } from '@helpers/database.helper';

// These reads run on every authenticated request, so each extra statement is paid by every endpoint.
describe('Database use of request authentication', () => {
  const [organizationId, otherOrganizationId, userId, branchId] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const email = `${userId}@orchard.test`;
  const statements: string[] = [];
  let dataSource: DataSource;
  let session: SessionUtilService;
  let users: UserRepository;

  const count = (pattern: RegExp) => statements.filter((sql) => pattern.test(sql)).length;
  const record = async <T>(operation: () => Promise<T>): Promise<T> => {
    statements.length = 0;
    return operation();
  };
  const addSession = async (expiry = `now() + interval '5 minutes'`) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO user_sessions (id, user_id, device, expiry, last_logged_in) VALUES ($1, $2, 'test', ${expiry}, now())`,
      [id, userId]
    );
    return id;
  };
  const storedSession = (id: string) => dataSource.getRepository(UserSessions).findOneBy({ id });
  const eventually = async (condition: () => Promise<boolean>) => {
    for (let attempt = 0; attempt < 100 && !(await condition()); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(await condition()).toBe(true);
  };

  beforeAll(async () => {
    const ignore = () => undefined;
    dataSource = await new DataSource({
      ...ormconfig,
      logging: ['query'],
      logger: {
        logQuery: (sql: string) => statements.push(sql),
        logQueryError: ignore,
        logQuerySlow: ignore,
        logSchemaBuild: ignore,
        logMigration: ignore,
        log: ignore,
      },
    } as never).initialize();
    setConnectionInstance(dataSource);
    for (const id of [organizationId, otherOrganizationId]) {
      await dataSource.query(`INSERT INTO organizations (id, name, slug) VALUES ($1::uuid, $1::text, $1::text)`, [id]);
    }
    await dataSource.query(`INSERT INTO users (id, email, status) VALUES ($1, $2, 'active')`, [userId, email]);
    await dataSource.query(
      `INSERT INTO organization_users (user_id, organization_id, status, role) VALUES ($1, $2, 'active', 'all_users')`,
      [userId, organizationId]
    );
    await dataSource.query(
      `INSERT INTO organization_git_sync_branches (id, organization_id, branch_name, is_default) VALUES ($1, $2, 'main', true)`,
      [branchId, organizationId]
    );
    users = new UserRepository(dataSource);
    session = Object.assign(Object.create(SessionUtilService.prototype), {
      userRepository: users,
      configService: { get: () => undefined },
      organizationRepository: { touchLastAccessedAt: jest.fn() },
    });
  });

  afterAll(async () => {
    await dataSource.query(`DELETE FROM users WHERE id = $1`, [userId]);
    await dataSource.query(`DELETE FROM organizations WHERE id = ANY($1)`, [[organizationId, otherOrganizationId]]);
    await dataSource.destroy();
  });

  describe('validateUserSession()', () => {
    it('should check and extend a session with one read and one write', async () => {
      const id = await addSession();
      const before = await storedSession(id);

      await record(() => session.validateUserSession(userId, id, organizationId));
      await eventually(async () => (await storedSession(id)).expiry > before.expiry);

      expect(count(/^UPDATE/)).toBe(1);
      expect(count(/TRANSACTION|COMMIT/)).toBe(0);
      // Every read after the first is this test polling for the write.
      expect(statements.findIndex((sql) => /^UPDATE/.test(sql))).toBe(1);
      expect((await storedSession(id)).lastLoggedIn > before.lastLoggedIn).toBe(true);
    });

    it('should not bring back a session that is deleted while it is being extended', async () => {
      const id = await addSession();
      jest.spyOn(session as any, 'getSessionExpiry').mockImplementationOnce(() => {
        deleted = dataSource.query(`DELETE FROM user_sessions WHERE id = $1`, [id]);
        return new Date(Date.now() + 60_000);
      });
      let deleted: Promise<unknown>;

      await session.validateUserSession(userId, id);
      await deleted;
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(await storedSession(id)).toBeNull();
    });

    it.each([
      ['an expired session', async () => [userId, await addSession(`now() - interval '1 minute'`)]],
      ["another user's session", async () => [randomUUID(), await addSession()]],
      ['a revoked session', async () => [userId, randomUUID()]],
    ])('should reject %s and write nothing', async (_, arrange) => {
      const [user, id] = await arrange();

      await record(() => expect(session.validateUserSession(user, id)).rejects.toMatchObject({ status: 401 }));

      expect(count(/^(UPDATE|INSERT)/)).toBe(0);
    });

    it('should reject the session of an archived user', async () => {
      const id = await addSession();
      await dataSource.query(`UPDATE users SET status = 'archived' WHERE id = $1`, [userId]);

      await expect(session.validateUserSession(userId, id)).rejects.toMatchObject({ status: 401 });

      await dataSource.query(`UPDATE users SET status = 'active' WHERE id = $1`, [userId]);
    });
  });

  describe('findByEmail()', () => {
    it('should load a workspace member with one statement', async () => {
      const user = await record(() => users.findByEmail(email, organizationId, 'active'));

      expect(user).toMatchObject({
        id: userId,
        organizationUsers: [{ organizationId, organization: { id: organizationId } }],
      });
      expect(statements).toHaveLength(1);
    });

    it('should load a user without a workspace with one statement', async () => {
      const user = await record(() => users.findByEmail(email));

      expect(user).toMatchObject({ id: userId, organizationUsers: [{ organizationId }] });
      expect(statements).toHaveLength(1);
    });

    it('should not find a user in a workspace they do not belong to', async () => {
      expect(await users.findByEmail(email, otherOrganizationId, 'active')).toBeUndefined();
    });

    it('should return null for an unknown email', async () => {
      expect(await users.findByEmail('nobody@orchard.test')).toBeNull();
    });
  });

  it('should not open a transaction for single reads', async () => {
    const metadata = Object.create(MetadataUtilService.prototype) as MetadataUtilService;

    await record(async () => {
      expect(await session.findOrganization(organizationId)).toMatchObject({ id: organizationId });
      expect(await session.isForeignBranch(branchId, organizationId)).toBe(false);
      expect(await session.isForeignBranch(branchId, otherOrganizationId)).toBe(true);
      expect(await session.getDefaultBranchId(organizationId)).toBe(branchId);
      expect(await session.getActiveOrDefaultBranchId(organizationId, userId)).toBe(branchId);
      expect(await session.checkUserWorkspaceStatus(userId)).toBe(false);
      await metadata.fetchMetadata();
      await new LicenseRepository().getLicense().catch(() => undefined);
    });

    expect(count(/TRANSACTION|COMMIT|ROLLBACK/)).toBe(0);
  });

  it('should read on the transaction of the caller', async () => {
    await dataSource.transaction(async (manager) => {
      await manager.query(`UPDATE users SET first_name = 'Uncommitted' WHERE id = $1`, [userId]);

      expect(await users.findByEmail(email, organizationId, 'active', manager)).toMatchObject({
        firstName: 'Uncommitted',
      });
    });
  });
});

/** @group database */
/**
 * ToolJet Database never guesses a branch: every entry point names one, and the resolver fails when none did.
 */
import { CanActivate, Controller, ExecutionContext, INestApplication, Logger, Post, UseGuards } from '@nestjs/common';
import { UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { EntityManager } from 'typeorm';
import * as request from 'supertest';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { DEFAULT_BRANCH, RequestContext } from '@modules/request-context/service';
import { TjdbBranchScope } from '@modules/tooljet-db/interceptors/tjdb-branch.interceptor';
import { TooljetDbRelationResolverService } from '@modules/tooljet-db/services/relation-resolver.service';

describe('ToolJet Database branch scope', () => {
  describe('resolving a branch', () => {
    const resolver = new TooljetDbRelationResolverService({} as never, {} as never, {} as never, {} as never);
    const workspaceWith = ({ otherBranches }: { otherBranches: number }) =>
      ({
        findOne: jest.fn().mockResolvedValue({ id: 'default-branch' }),
        count: jest.fn().mockResolvedValue(otherBranches),
      }) as unknown as EntityManager;
    const resolveBranch = (manager: EntityManager) => resolver.resolveBranchIdFor('org-1', manager);
    const inProduction = async (fn: () => Promise<unknown>) => {
      process.env.NODE_ENV = 'production';
      try {
        return await fn();
      } finally {
        process.env.NODE_ENV = 'test';
      }
    };

    afterEach(() => jest.restoreAllMocks());

    it('should fail with no scope under test, whatever the workspace has', async () => {
      await expect(resolveBranch(workspaceWith({ otherBranches: 0 }))).rejects.toThrow('branch is not set');
    });

    it('should fail with no scope in a workspace that has another branch', async () => {
      await expect(inProduction(() => resolveBranch(workspaceWith({ otherBranches: 1 })))).rejects.toThrow(
        'branch is not set'
      );
    });

    it('should log and use the default branch with no scope when it is the only branch', async () => {
      const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      await expect(inProduction(() => resolveBranch(workspaceWith({ otherBranches: 0 })))).resolves.toBe(
        'default-branch'
      );
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('org-1'), expect.stringContaining('at '));
    });

    it('should answer with the default branch in the default scope', async () => {
      const manager = workspaceWith({ otherBranches: 1 });

      await expect(RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () => resolveBranch(manager))).resolves.toBe(
        'default-branch'
      );
      expect(manager.count).not.toHaveBeenCalled();
    });

    it("should answer with the scoped branch when it is the workspace's own, and refuse it otherwise", async () => {
      const branchId = '11111111-1111-4111-8111-111111111111';
      const owned = { findOne: jest.fn().mockResolvedValue({ id: branchId }) } as unknown as EntityManager;
      const foreign = { findOne: jest.fn().mockResolvedValue(null) } as unknown as EntityManager;

      await expect(RequestContext.runWithTjdbBranch(branchId, () => resolveBranch(owned))).resolves.toBe(branchId);
      expect(owned.findOne).toHaveBeenCalledWith(expect.anything(), {
        where: { id: branchId, organizationId: 'org-1' },
      });
      await expect(RequestContext.runWithTjdbBranch(branchId, () => resolveBranch(foreign))).rejects.toThrow(
        'Branch not found'
      );
      await expect(RequestContext.runWithTjdbBranch('not-a-uuid', () => resolveBranch(owned))).rejects.toThrow(
        'Branch not found'
      );
    });

    it('should let the innermost scope win', () => {
      RequestContext.runWithTjdbBranch('outer', () => {
        RequestContext.runWithTjdbBranch('inner', () => expect(RequestContext.tjdbBranch).toBe('inner'));
        expect(RequestContext.tjdbBranch).toBe('outer');
      });
    });
  });

  // Multer hands over from stream events, where a scope opened around the subscription alone would be lost.
  describe('on a multipart route', () => {
    let app: INestApplication;
    let isMultiBranchingEnabled: boolean;

    const scope = async () => {
      await new Promise(setImmediate);
      const branch = RequestContext.tjdbBranch;
      return { branch: branch === DEFAULT_BRANCH ? 'default' : branch };
    };

    class SignedInOnFeatureBranch implements CanActivate {
      canActivate(context: ExecutionContext): boolean {
        context.switchToHttp().getRequest().user = { organizationId: 'org-1', branchId: 'feature-branch' };
        return true;
      }
    }

    // Scope on the class and multer on the method, as the real controller has them, so multer runs inside it.
    @Controller('probe/request')
    @UseGuards(SignedInOnFeatureBranch)
    @TjdbBranchScope('request')
    class ProbeController {
      @Post()
      @UseInterceptors(FileInterceptor('file'))
      request(@UploadedFile() _file: unknown) {
        return scope();
      }
    }

    @Controller('probe/default')
    @UseGuards(SignedInOnFeatureBranch)
    @TjdbBranchScope('default')
    class DefaultProbeController {
      @Post()
      @UseInterceptors(FileInterceptor('file'))
      fixed(@UploadedFile() _file: unknown) {
        return scope();
      }
    }

    const upload = async (route: string) =>
      (await request(app.getHttpServer()).post(`/probe/${route}`).attach('file', Buffer.from('a'), 'a.csv')).body;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [ProbeController, DefaultProbeController],
        providers: [
          {
            provide: GitSyncConfigsUtilService,
            useValue: { getDetails: async () => ({ isMultiBranchingEnabled }) },
          },
        ],
      }).compile();
      app = moduleRef.createNestApplication();
      await app.init();
    });

    afterAll(async () => app.close());

    it("should run in the caller's branch when multi-branching is on", async () => {
      isMultiBranchingEnabled = true;
      await expect(upload('request')).resolves.toEqual({ branch: 'feature-branch' });
    });

    it('should run on the default branch when multi-branching is off', async () => {
      isMultiBranchingEnabled = false;
      await expect(upload('request')).resolves.toEqual({ branch: 'default' });
    });

    it("should run on the default branch on a 'default' route", async () => {
      isMultiBranchingEnabled = true;
      await expect(upload('default')).resolves.toEqual({ branch: 'default' });
    });
  });
});

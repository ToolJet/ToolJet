/** @group platform */
import { NextFunction, Request, Response } from 'express';
import { Logger } from 'nestjs-pino';
import {
  ASYNC_MODE_WRITE_ALLOWLIST,
  buildApiPrefix,
  MigrationGateMiddleware,
  MIGRATION_IN_PROGRESS_MESSAGE,
} from '@modules/app/middlewares/migration-gate.middleware';
import { MigrationRunsService, MigrationState } from '@modules/app/migration-runs/service';

/** Nest 11 mounts forRoutes('*') middleware on the full path, so req.path is always '/'. */
function buildRequest(path: string, method = 'GET'): Request {
  return { path: '/', originalUrl: `${path}?x=1`, method } as Request;
}

/** Absolute-form request target (`POST http://host/api/apps HTTP/1.1`): Express routes on its pathname. */
function buildAbsoluteFormRequest(url: string, method: string): Request {
  return { path: '/', originalUrl: url, method } as Request;
}

function buildResponse() {
  const res = {
    setHeader: jest.fn(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    locals: {} as Record<string, unknown>,
  };
  return res as unknown as Response & typeof res;
}

/** Caching, single flight and failing open live in MigrationRunsService.status (e2e). */
function buildMiddleware(state: MigrationState) {
  const logger = { warn: jest.fn(), log: jest.fn(), error: jest.fn() } as unknown as Logger;
  const status = jest.fn().mockResolvedValue({ state });
  const runs = { status } as unknown as MigrationRunsService;
  return { middleware: new MigrationGateMiddleware(logger, runs), logger, status };
}

describe('MigrationGateMiddleware', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.MIGRATION_MODE = 'async';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.resetAllMocks();
  });

  describe('in blocking mode (the default) | nothing changes from before the gate', () => {
    it.each([['running'], ['failed']] as [MigrationState][])(
      'should pass every API request without reading the status while %s',
      async (state) => {
        process.env.MIGRATION_MODE = 'blocking';
        const { middleware, status } = buildMiddleware(state);
        const res = buildResponse();
        const next = jest.fn() as NextFunction;

        await middleware.use(buildRequest('/api/apps', 'POST'), res, next);

        expect(next).toHaveBeenCalled();
        expect(status).not.toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      }
    );
  });

  describe('buildApiPrefix | matches the prefix main.ts installs', () => {
    it.each([
      [undefined, '/api'],
      ['', '/api'],
      ['/tooljet/', '/tooljet/api'],
      ['tooljet', '/tooljet/api'],
    ])('should map SUB_PATH %s to %s', (subPath, expected) => {
      expect(buildApiPrefix(subPath)).toBe(expected);
    });
  });

  describe('while a migration runs | API traffic is cut', () => {
    it('should answer an API request with a retryable 503 instead of hitting a half-migrated schema', async () => {
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest('/api/apps', 'POST'), res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '30');
      expect(res.json).toHaveBeenCalledWith({
        statusCode: 503,
        timestamp: expect.any(String),
        path: '/api/apps?x=1',
        message: MIGRATION_IN_PROGRESS_MESSAGE,
        code: 'MIGRATION_IN_PROGRESS',
      });
    });

    it.each([
      ['/health', 'the un-prefixed health route'],
      ['/api/health', 'the orchestrator probe — gating it would get the waiting pods killed'],
      ['/api/metrics', 'the scrape endpoint'],
    ])('should never gate %s (%s)', async (path) => {
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest(path), res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it.each([['/'], ['/applications/my-app'], ['/assets/main.js']])(
      'should leave %s alone so the SPA shell still loads and can show the upgrade state',
      async (path) => {
        const { middleware } = buildMiddleware('running');
        const res = buildResponse();
        const next = jest.fn() as NextFunction;

        await middleware.use(buildRequest(path), res, next);

        expect(next).toHaveBeenCalled();
      }
    );

    it('should gate the subpath API prefix when SUB_PATH is configured', async () => {
      process.env.SUB_PATH = '/tooljet/';
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();

      await middleware.use(buildRequest('/tooljet/api/apps', 'POST'), res, jest.fn() as NextFunction);
      expect(res.status).toHaveBeenCalledWith(503);

      const other = buildResponse();
      const next = jest.fn() as NextFunction;
      await middleware.use(buildRequest('/tooljet/api/health'), other, next);
      expect(next).toHaveBeenCalled();
    });

    it('should log that it is rejecting traffic, but not once per request', async () => {
      const { middleware, logger } = buildMiddleware('running');

      for (let i = 0; i < 5; i++) {
        await middleware.use(buildRequest('/api/apps', 'POST'), buildResponse(), jest.fn() as NextFunction);
      }

      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Migration running'));
    });
  });

  describe('normal service | the gate is invisible', () => {
    it.each([['idle'], ['succeeded']] as [MigrationState][])(
      'should pass the request through when %s',
      async (state) => {
        const { middleware, status } = buildMiddleware(state);
        const res = buildResponse();
        const next = jest.fn() as NextFunction;

        await middleware.use(buildRequest('/api/apps', 'POST'), res, next);

        expect(status).toHaveBeenCalled();
        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      }
    );

    it('should say so at boot when the gate is switched off, naming the env variable', () => {
      process.env.DISABLE_MIGRATION_TRAFFIC_GATE = 'true';
      const { logger } = buildMiddleware('idle');

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Skipping the upgrade gate — disabled by env variable')
      );
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('DISABLE_MIGRATION_TRAFFIC_GATE=true'));
    });

    it('should stay quiet at boot when the gate is on, so the log is not noise', () => {
      const { logger } = buildMiddleware('idle');

      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('should not read the status at all when DISABLE_MIGRATION_TRAFFIC_GATE is set', async () => {
      process.env.DISABLE_MIGRATION_TRAFFIC_GATE = 'true';
      const { middleware, status } = buildMiddleware('running');
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest('/api/apps'), buildResponse(), next);

      expect(status).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalled();
    });

    it("should still refuse writes during a migration when DISABLE_MIGRATION_TRAFFIC_GATE is 'false'", async () => {
      process.env.DISABLE_MIGRATION_TRAFFIC_GATE = 'false';
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest('/api/apps', 'POST'), res, next);

      expect(res.status).toHaveBeenCalledWith(503);
      expect(next).not.toHaveBeenCalled();
    });

    it('should not read the status for a path it would never gate', async () => {
      const { middleware, status } = buildMiddleware('running');

      await middleware.use(buildRequest('/api/health'), buildResponse(), jest.fn() as NextFunction);

      expect(status).not.toHaveBeenCalled();
    });
  });

  describe('in async migration mode | the app keeps serving, writes fail', () => {
    beforeEach(() => {
      process.env.MIGRATION_MODE = 'async';
    });

    it('should not read the migration status for a request that always passes', async () => {
      const { middleware, status } = buildMiddleware('running');
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest('/api/apps', 'GET'), buildResponse(), next);

      expect(next).toHaveBeenCalled();
      expect(status).not.toHaveBeenCalled();
    });

    /** Every write the gate lets through. A new allowlist route needs its case here. */
    const ALLOWED_WRITES = [
      ['POST', '/api/authenticate'],
      ['POST', '/api/authenticate/w1'],
      ['POST', '/api/session/invited-user-session'],
      ['POST', '/api/oauth/sign-in/c1'],
      ['POST', '/api/data-queries/q1/run'],
      ['POST', '/api/data-queries/q1/versions/v1/run/e1'],
      ['POST', '/api/data-queries/q1/stream'],
      ['POST', '/api/data-queries/q1/versions/v1/stream/e1'],
      ['POST', '/api/sso/saml/c1'],
      ['POST', '/api/workflow_executions'],
      ['POST', '/api/workflow_executions/w1/trigger'],
      ['POST', '/api/workflow_executions/states?appVersionId=v1'],
      ['POST', '/api/v2/webhooks/workflows/w1/trigger'],
      ['POST', '/api/v2/webhooks/workflows/w1/trigger-async'],
      ['POST', '/api/v2/resources/export'],
      ['PUT', '/api/workspace-branches/b1/activate'],
      ['POST', '/api/app-environments/post-action/environment_changed'],
    ];

    it.each([['GET', '/api/apps'], ['GET', '/api/session'], ...ALLOWED_WRITES])(
      'should let %s %s through',
      async (method, path) => {
        const { middleware } = buildMiddleware('running');
        const next = jest.fn() as NextFunction;

        await middleware.use(buildRequest(path, method), buildResponse(), next);

        expect(next).toHaveBeenCalled();
      }
    );

    it.each(ASYNC_MODE_WRITE_ALLOWLIST.map((pattern) => [pattern.source, pattern]))(
      'should list a case for the allowlisted route %s',
      (_source, pattern) => {
        const paths = ALLOWED_WRITES.map(([, path]) => path.replace(/^\/api/, '').split('?')[0]);

        expect(paths.some((path) => pattern.test(path))).toBe(true);
      }
    );

    it('should tell a write it lets through that writes are paused, so the query run skips its save', async () => {
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();

      await middleware.use(buildRequest('/api/data-queries/q1/versions/v1/run/e1', 'POST'), res, jest.fn());

      expect(res.locals.writesPaused).toBe(true);
    });

    it('should not mark writes as paused once the migrations succeeded', async () => {
      const { middleware } = buildMiddleware('idle');
      const res = buildResponse();

      await middleware.use(buildRequest('/api/data-queries/q1/versions/v1/run/e1', 'POST'), res, jest.fn());

      expect(res.locals.writesPaused).toBeUndefined();
    });

    it.each([
      ['POST', '/api/apps'],
      ['PUT', '/api/apps/a1'],
      ['DELETE', '/api/data-queries/q1'],
      ['POST', '/API/apps'],
      ['POST', '/api/sessions'],
      ['POST', '/api/data-queries/q1/run/extra'],
      ['POST', '/api/data-queries/q1/stream/extra'],
      ['PATCH', '/api/v2/webhooks/workflows/w1'],
      ['POST', '/api/workflow_executions/previewQueryNode'],
      ['POST', '/api/v2/resources/import'],
      ['POST', '/api/workspace-branches/pull'],
      ['PUT', '/api/workspace-branches/b1/activate/extra'],
      ['POST', '/api/app-environments/post-action/version_deleted'],
    ])('should answer %s %s with 503', async (method, path) => {
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest(path, method), res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(503);
    });

    it('should answer an absolute-form write with 503, as Express routes it to the same handler', async () => {
      const { middleware } = buildMiddleware('running');
      const res = buildResponse();
      const next = jest.fn() as NextFunction;

      await middleware.use(buildAbsoluteFormRequest('http://tooljet.local/API/apps?x=1', 'POST'), res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(503);
    });

    it.each([['/api/apps/..\\..\\..\\x'], ['/api/tooljet-db/proxy/%2e%2e/%2e%2e/%2e%2e/x']])(
      'should gate %s on the path Express routes, not a dot-segment-resolved one',
      async (url) => {
        const { middleware } = buildMiddleware('running');
        const res = buildResponse();
        const next = jest.fn() as NextFunction;

        await middleware.use(buildAbsoluteFormRequest(url, 'PUT'), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(503);
      }
    );

    it('should answer writes with 503 MIGRATION_FAILED after a failed run, until a fixed server restarts', async () => {
      const { middleware } = buildMiddleware('failed');
      const res = buildResponse();

      await middleware.use(buildRequest('/api/apps', 'POST'), res, jest.fn() as NextFunction);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'MIGRATION_FAILED',
          message: 'The latest ToolJet upgrade failed. Changes cannot be saved until it is fixed and ToolJet restarts.',
        })
      );
    });

    it('should let writes through once the migrations succeeded', async () => {
      const { middleware } = buildMiddleware('succeeded');
      const next = jest.fn() as NextFunction;

      await middleware.use(buildRequest('/api/apps', 'POST'), buildResponse(), next);

      expect(next).toHaveBeenCalled();
    });
  });
});

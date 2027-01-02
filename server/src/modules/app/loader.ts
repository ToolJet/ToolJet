import { sanitizeOAuthRequest, sanitizeOAuthUrl } from '@otel/sanitize';
import { DynamicModule } from '@nestjs/common';
import { getImportPath } from './constants';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { getEnvVars } from '../../../scripts/database-config-utils';
import { LoggerModule } from 'nestjs-pino';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ormconfig, tooljetDbOrmconfig } from '../../../ormconfig';
import { RequestContextModule } from '@modules/request-context/module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join, sep } from 'path';
import { GuardValidatorModule } from './validators/feature-guard.validator';
import { LoggingModule } from '@modules/logging/module';
import { TypeormLoggerService } from '@modules/logging/services/typeorm-logger.service';
import { buildBaseLogger } from '@modules/logging/base-logger';
import { OpenTelemetryModule } from 'nestjs-otel';
import { SentryModule } from '@sentry/nestjs/setup';
import { RedisModule } from '@modules/redis/module';
import { getMigrationMode } from '../../migration-helpers/migration-mode';

/**
 * Async mode serves while a data run can hold an ACCESS EXCLUSIVE table lock until it commits. A read on that
 * table fails after this instead of holding a pool connection, so the pool and the health check stay free.
 */
const ASYNC_MODE_LOCK_TIMEOUT_MS = 5000;

export class AppModuleLoader {
  static async loadModules(configs: {
    IS_GET_CONTEXT: boolean;
  }): Promise<(DynamicModule | typeof GuardValidatorModule)[]> {
    const isTest = process.env.NODE_ENV === 'test';
    const mainDbTestOverrides = isTest ? { retryAttempts: 0 } : {};
    const mainDbOptions = {
      ...ormconfig,
      ...mainDbTestOverrides,
      ...(getMigrationMode() === 'async' && {
        extra: { ...(ormconfig as { extra?: object }).extra, lock_timeout: ASYNC_MODE_LOCK_TIMEOUT_MS },
      }),
    };

    const getMainDBConnectionModule = (): DynamicModule => {
      return process.env.DISABLE_CUSTOM_QUERY_LOGGING !== 'true'
        ? TypeOrmModule.forRootAsync({
            inject: [TypeormLoggerService],
            useFactory: (profilerLogger: TypeormLoggerService) => ({
              ...mainDbOptions,
              logger: profilerLogger,
            }),
          })
        : TypeOrmModule.forRoot(mainDbOptions);
    };

    // Static imports that are always loaded
    const staticModules = [
      EventEmitterModule.forRoot({
        wildcard: false,
        newListener: false,
        removeListener: false,
        maxListeners: isTest ? 20 : 5,
        verboseMemoryLeak: true,
        ignoreErrors: false,
      }),
      // ScheduleModule registers cron timers that accumulate across test files.
      // Excluding it in test mode makes @Cron decorators inert (no timers fire).
      // Also excluded in migration/get-context mode: a data migration only needs DB + DI, not
      // cron timers — booting them (and the schedulers they drive) idles the shared migration
      // transaction long enough to be killed. See AppModule.register conditional providers.
      ...(isTest || configs.IS_GET_CONTEXT ? [] : [ScheduleModule.forRoot()]),
      BullModule.forRoot({
        // Tests: per-process queues so a worker never takes another jest process's job.
        ...(isTest && { prefix: `bull-test-${process.pid}` }),
        // Fallback for queues and jobs that set no retention; finished jobs otherwise stay in Redis forever
        defaultJobOptions: {
          removeOnComplete: { age: 3600, count: 100 },
          removeOnFail: { age: 86400, count: 500 },
        },
        connection: {
          host: process.env.REDIS_HOST || 'localhost',
          port: parseInt(process.env.REDIS_PORT) || 6379,
          ...(process.env.REDIS_USERNAME && { username: process.env.REDIS_USERNAME }),
          ...(process.env.REDIS_PASSWORD && { password: process.env.REDIS_PASSWORD }),
          ...(process.env.REDIS_DB && { db: parseInt(process.env.REDIS_DB) }),
          ...(process.env.REDIS_TLS === 'true' && { tls: {} }),
          // In test mode: disable ioredis reconnection to prevent zombie connections
          // accumulating across test files in a long-lived Node.js process.
          // lazyConnect defers the TCP connection until a command is actually sent,
          // preventing open handles when unit tests don't use BullMQ queues.
          ...(isTest && {
            maxRetriesPerRequest: null,
            // Few reconnects: BullMQ's BZPOPMIN watchdog needs one, or a busy test loop kills the worker.
            retryStrategy: (attempt: number) => (attempt > 5 ? null : 100),
            lazyConnect: true,
          }),
        },
      }),
      await ConfigModule.forRoot({
        isGlobal: true,
        envFilePath: [`../.env.${process.env.NODE_ENV}`, '../.env'],
        load: [() => getEnvVars()],
      }),
      LoggerModule.forRoot({
        pinoHttp: (() => {
          const autoLogging =
            process.env.NODE_ENV === 'test'
              ? false
              : {
                  ignore: (req) => req.url === '/api/health' || req.url === '/api/metrics',
                };

          return {
            // Shared with TransactionLogger (service.ts) — buildBaseLogger() is memoized,
            // so both resolve to the same pino instance and both reach the OTLP stream.
            logger: buildBaseLogger(),
            autoLogging,
            serializers: {
              req: sanitizeOAuthRequest,
              res: (response) => ({
                ...response,
                ...(response.headers
                  ? { headers: { ...response.headers, location: sanitizeOAuthUrl(response.headers.location) } }
                  : {}),
              }),
            },
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                // Second layer for log calls that pass raw headers under a top-level `headers` key.
                'headers.authorization',
                'headers.cookie',
                'headers["x-api-key"]',
                'headers["tj-admin-api-key"]',
                'headers["x-tooljet-delegation"]',
                'headers["proxy-authorization"]',
                'res.headers.authorization',
                'res.headers["set-cookie"]',
                'req.headers["proxy-authorization"]',
                'req.headers["www-authenticate"]',
                'req.headers["authentication-info"]',
                'req.headers["x-forwarded-for"]',
                'req.body.password',
                'req.body.current_password',
                'req.body.new_password',
                'req.body.token',
                'req.body.invitation_token',
                'req.body.access_token',
                'req.body.refresh_token',
                'req.body.subject_token',
                'req.body.code',
                'req.body.code_verifier',
                'req.body.ticket',
                'req.body.bootstrap',
                'req.body.nonce',
                'req.headers["x-tooljet-delegation"]',
                'req.headers["x-tooljet-oauth-csrf"]',
                'req.body.secret',
                'req.body.api_key',
                'req.headers["x-api-key"]',
                'req.headers["x-auth-token"]',
                ...(process.env.LOGGER_REDACT ? process.env.LOGGER_REDACT?.split(',') : []),
              ],
              censor: '[REDACTED]',
            },
            customProps: (req, res) => {
              const id = res?.['locals']?.tj_transactionId;
              return id ? { transactionId: id } : {};
            },
            customLogLevel: (_req, res, err) => {
              if (err || res.statusCode >= 500) return 'error';
              if (res.statusCode >= 400) return 'warn';
              return 'info';
            },
          };
        })(),
      }),
      getMainDBConnectionModule(),
      TypeOrmModule.forRoot({
        ...tooljetDbOrmconfig,
        ...(process.env.NODE_ENV === 'test' && { retryAttempts: 0 }),
      }),
      RequestContextModule,
      GuardValidatorModule,
      LoggingModule.forRoot(),
      RedisModule.forRoot(configs),
    ];

    // Add OpenTelemetry Module if enabled
    if (process.env.ENABLE_OTEL === 'true') {
      staticModules.push(
        OpenTelemetryModule.forRoot({
          metrics: {
            hostMetrics: true,
          },
        })
      );
    }

    if (process.env.SERVE_CLIENT !== 'false' && process.env.NODE_ENV === 'production') {
      staticModules.unshift(
        ServeStaticModule.forRoot({
          // Have to remove trailing slash of SUB_PATH.
          serveRoot: process.env.SUB_PATH === undefined ? '' : process.env.SUB_PATH.replace(/\/$/, ''),
          rootPath: join(__dirname, '../../../../../', 'frontend/build'),
          serveStaticOptions: {
            // Webpack names bundles `[name].[contenthash:8].js` and assets `assets/[contenthash:8].ext`, so those never
            // change under the same name. Other files under assets/ (custom components) are mutable. index.html must revalidate so a new deploy is picked up.
            setHeaders: (res, filePath) => {
              if (/(\.[0-9a-f]{8}\.(chunk\.)?js|[\\/]assets[\\/][0-9a-f]{8}\.\w+)$/.test(filePath)) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
              } else if (filePath.endsWith('.html')) {
                res.setHeader('Cache-Control', 'no-cache');
              }
              // Sandboxed shell iframe sends `Origin: null` — see
              // ee/custom-component-libraries/controller.ts's allowSandboxedIframeOrigin.
              if (filePath.includes(`${sep}custom-components${sep}`)) {
                res.setHeader('Access-Control-Allow-Origin', 'null');
                // Sandbox the shell to an opaque origin, so a direct frame from another origin
                // can't make a posted "load" bundle act on the ToolJet origin.
                if (filePath.endsWith('shell.html')) {
                  res.setHeader('Content-Security-Policy', 'sandbox allow-scripts');
                }
              }
            },
          },
        })
      );
    }

    if (process.env.APM_VENDOR == 'sentry') {
      staticModules.unshift(SentryModule.forRoot());
    }

    /**
     * ███████████████████████████████████████████████████████████████████████████████
     * █                                                                             █
     * █                            DYNAMIC MODULES                                  █
     * █                                                                             █
     * █     Modules added here can be easily enabled with minimal code changes.     █
     * █     Not keeping the code on base directories.                               █
     * █                                                                             █
     * ███████████████████████████████████████████████████████████████████████████████
     */
    const dynamicModules: DynamicModule[] = [];

    if (!configs.IS_GET_CONTEXT) {
      // Load dynamic modules only when not in migration context
      try {
        if (process.env.LOG_FILE_PATH) {
          // Add log-to-file module if LOG_FILE_PATH is set
          const { LogToFileModule } = await import(`${await getImportPath(configs.IS_GET_CONTEXT)}/log-to-file/module`);
          dynamicModules.push(await LogToFileModule.register(configs));
        }

        const { AuditLogsModule } = await import(`${await getImportPath(configs.IS_GET_CONTEXT)}/audit-logs/module`);
        dynamicModules.push(await AuditLogsModule.register(configs));
      } catch (error) {
        console.error('Error loading dynamic modules:', error);
      }
    }

    return [...staticModules, ...dynamicModules];
  }
}

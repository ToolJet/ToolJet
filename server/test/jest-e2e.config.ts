/**
 * @jest-config-loader ts-node
 *
 * Node >= 22.18 strips TypeScript natively, so Jest would import this file as ESM
 * and fail on the extensionless relative import below. Keep the ts-node loader.
 */
import type { Config } from '@jest/types';
import { existsSync } from 'fs';
import { join } from 'path';
import { coverageConfig } from './jest-coverage.config';
import { editionProjects } from './jest-projects.config';

// CE when asked for, or when the private test tree is absent (public clone).
const isCE = process.env.TOOLJET_EDITION === 'ce' || !existsSync(join(__dirname, '../ee/test'));

// Per-tree options. `roots`, `rootDir` and the `test-helper` mapping are set per project by editionProjects().
const shared: Config.InitialProjectOptions = {
  moduleFileExtensions: ['js', 'json', 'ts', 'node'],
  testEnvironment: '<rootDir>/test/jest-test-environment.cjs',
  globalSetup: '<rootDir>/test/jest-global-setup.ts',
  globalTeardown: '<rootDir>/test/jest-global-teardown.ts',
  setupFiles: ['<rootDir>/test/jest-setup.ts'],
  setupFilesAfterEnv: ['<rootDir>/test/jest-transaction-setup.ts', '<rootDir>/test/jest-retry-setup.ts'],
  // NOTE: git-sync-gitlab.spec.ts is NOT quarantined — it self-guards, skipping the whole
  // suite at runtime when the GitLab env (TEST_GITLAB_TOKEN et al.) is absent instead of
  // throwing at import, so it runs for real wherever the GitLab simulator env is configured.
  testRegex: 'test/modules/.*/e2e/.*spec\\.ts$',
  modulePathIgnorePatterns: ['<rootDir>/dist/'],
  runner: 'groups',
  // sanitize-html >= 2.18 depends on ESM-only htmlparser2 v12 and its dom* / entities deps (nested under sanitize-html).
  transformIgnorePatterns: [
    'node_modules/(?!(lib0|y-protocols|@octokit|before-after-hook|universal-user-agent|universal-github-app-jwt|cookie-parser|(sanitize-html/node_modules/)?(htmlparser2|domhandler|domutils|domelementtype|dom-serializer|entities))/)(?!(thrift/node_modules/)?uuid/dist-node/)',
  ],
  transform: {
    '^.+\\.(t|j)s$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.json',
        diagnostics: false,
      },
    ],
  },
  moduleNameMapper: {
    '^lib/utils$': '<rootDir>/lib/utils.ts',
    '^ormconfig$': '<rootDir>/ormconfig.ts',
    '^src/(.*)': '<rootDir>/src/$1',
    '^scripts/(.*)': '<rootDir>/scripts/$1',
    '@plugins/(.*)': '<rootDir>/plugins/$1',
    '@dto/(.*)': '<rootDir>/src/dto/$1',
    '@services/(.*)': '<rootDir>/src/services/$1',
    '@entities/(.*)': '<rootDir>/src/entities/$1',
    '@controllers/(.*)': '<rootDir>/src/controllers/$1',
    '@modules/(.*)': '<rootDir>/src/modules/$1',
    '^@migrations/(.*)': '<rootDir>/migrations/$1',
    '@ee/(.*)': '<rootDir>/ee/$1',
    '@helpers/(.*)': '<rootDir>/src/helpers/$1',
    '@licensing/(.*)': '<rootDir>/ee/licensing/$1',
    '@instance-settings/(.*)': '<rootDir>/ee/instance-settings/$1',
    '@otel/(.*)': '<rootDir>/src/otel/$1',
    '^mariadb$': '<rootDir>/test/__mocks__/mariadb.ts',
  },
};

const config: Config.InitialOptions = {
  // rootDir is server/ (not server/test/) so the v8 coverage provider — which
  // hard-filters collected coverage to files under rootDir — doesn't drop every
  // src/** and ee/** file before collectCoverageFrom even gets consulted.
  rootDir: '..',
  projects: editionProjects(join(__dirname, '..'), isCE, shared),
  // Global-only options: Jest ignores these inside a project.
  // Also the hook timeout: initTestApp (Nest bootstrap + entity loading) can pass 60s on a loaded CI runner.
  testTimeout: 120000,
  verbose: true,
  slowTestThreshold: 0,
  // Keep the shard serial while recycling workers whose heap grows across suites.
  ...(process.env.CI
    ? { workerIdleMemoryLimit: '1500MB', reporters: ['default', '<rootDir>/test/jest-parent-memory-reporter.cjs'] }
    : {}),
  ...coverageConfig(isCE),
  // run-e2e.sh always overrides this per-shard (--coverageDirectory=.coverage/shard-N);
  // this is only the default for direct `jest --config test/jest-e2e.config.ts` invocations.
  coverageDirectory: '<rootDir>/coverage-e2e',
};

export default config;

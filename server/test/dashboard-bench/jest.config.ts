/** @jest-config-loader ts-node */
import type { Config } from '@jest/types';
import e2e from '../jest-e2e.config';

const projects = (e2e.projects as Config.InitialProjectOptions[]).map((project) => ({
  ...project,
  globalSetup: undefined,
  globalTeardown: undefined,
  setupFiles: [...project.setupFiles, '<rootDir>/test/dashboard-bench/isolate.ts'],
  roots: ['<rootDir>/test/dashboard-bench'],
  testRegex: 'apps\\.bench\\.ts$',
}));

export default { rootDir: '../..', projects, testTimeout: 900000 };

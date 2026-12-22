/** Isolated OAuth tests. Never loads ToolJet's database-truncating global setup. */
module.exports = {
  rootDir: '..',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/modules/mcp-oauth/**/*.spec.ts', '<rootDir>/ee/test/modules/mcp-oauth/**/*.spec.ts', '<rootDir>/test/modules/personal-access-tokens/unit/route-inventory.spec.ts'],
  moduleNameMapper: {
    '^scripts/(.*)$': '<rootDir>/scripts/$1',
    '^src/(.*)$': '<rootDir>/src/$1',
    '^lib/(.*)$': '<rootDir>/lib/$1',
    '^@modules/(.*)$': '<rootDir>/src/modules/$1',
    '^@migrations/(.*)$': '<rootDir>/migrations/$1',
    '^@entities/(.*)$': '<rootDir>/src/entities/$1',
    '^@helpers/(.*)$': '<rootDir>/src/helpers/$1',
    '^@otel/(.*)$': '<rootDir>/src/otel/$1',
    '^@dto/(.*)$': '<rootDir>/src/dto/$1',
    '^@ee/(.*)$': '<rootDir>/ee/$1',
  },
  // The plugin registry loads thrift's ESM-only uuid through the Databricks connector.
  transformIgnorePatterns: ['node_modules/(?!(thrift/node_modules/)?uuid/dist-node/)'],
  transform: {
    '^.+\\.[jt]s$': [
      'ts-jest',
      { tsconfig: { types: ['node', 'jest'], allowJs: true, isolatedModules: true } },
    ],
  },
};

/** For specs that use setupPolly(): a docblock environment replaces the configured one, app cleanup included. */
const { PollyEnvironmentFactory } = require('setup-polly-jest/lib/jest-environment-polly');
const ToolJetTestEnvironment = require('./jest-test-environment.cjs');

module.exports = PollyEnvironmentFactory(ToolJetTestEnvironment);

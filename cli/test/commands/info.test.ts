import { expect } from 'chai';
import { getPackageVersion } from '../../src/commands/info';

const pkg = require('../../package.json');

describe('info', () => {
  it('returns the CLI package version from cli/package.json instead of N/A', () => {
    expect(getPackageVersion()).to.equal(pkg.version);
    expect(getPackageVersion()).to.not.equal('N/A');
  });
});

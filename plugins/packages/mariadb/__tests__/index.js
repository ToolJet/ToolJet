'use strict';

// A malicious MariaDB server can only make this backend read local files (e.g. /proc/self/environ)
// if the connection is built with permitLocalInfile enabled. A builder must not be able to turn it on
// through the free-form `connection_options`, and the pool must never enable it.
jest.mock('mariadb');

const mariadb = require('mariadb');
const Mariadb = require('../lib').default;

describe('mariadb LOCAL INFILE hardening', () => {
  beforeEach(() => jest.clearAllMocks());

  const baseOptions = {
    host: 'db.example.com',
    port: 3306,
    user: 'user',
    password: 'pass',
    database: 'app',
    ssh_enabled: 'false',
  };

  it('strips security-sensitive driver flags from connection_options, case-insensitively', () => {
    const instance = new Mariadb();

    const result = instance.connectionOptions({
      connection_options: [
        ['permitLocalInfile', 'true'],
        ['PermitLocalInfile', 'true'],
        ['infileStreamFactory', 'x'],
        ['charset', 'utf8mb4'], // benign option must survive
      ],
    });

    expect(result).not.toHaveProperty('permitLocalInfile');
    expect(result).not.toHaveProperty('PermitLocalInfile');
    expect(result).not.toHaveProperty('infileStreamFactory');
    expect(result.charset).toBe('utf8mb4');
  });

  it('forces permitLocalInfile:false on the pool even when connection_options tries to enable it', async () => {
    const fakePool = { on: jest.fn(), end: jest.fn() };
    mariadb.createPool.mockReturnValue(fakePool);

    const instance = new Mariadb();
    await instance.buildConnectionPool({
      ...baseOptions,
      connection_options: [['permitLocalInfile', 'true']],
    });

    expect(mariadb.createPool).toHaveBeenCalledTimes(1);
    const poolConfig = mariadb.createPool.mock.calls[0][0];
    expect(poolConfig.permitLocalInfile).toBe(false);
  });
});

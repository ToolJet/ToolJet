// The normal connection factory gives .env.test precedence over process.env.
// Redirect both TypeORM connections before Nest loads its modules.
jest.mock('ormconfig', () => {
  const name = process.env.DASHBOARD_BENCH_DB;
  if (!/^tj_bench_[0-9a-f]{16}_test$/.test(name ?? '')) throw Error('Use dashboard-bench/run.sh');
  const original = jest.requireActual<typeof import('ormconfig')>('ormconfig');
  const local = { host: '127.0.0.1', url: undefined, port: 5432 };
  const ormconfig = { ...original.ormconfig, ...local, database: name };
  const tooljetDbOrmconfig = { ...original.tooljetDbOrmconfig, ...local, database: name + '_tjdb' };
  return { ...original, __esModule: true, default: ormconfig, ormconfig, tooljetDbOrmconfig };
});

import type { Pool } from 'pg';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { getDefaultDataSource } from 'test-helper';

export type Measurement = { body: unknown; ms: number; bytes: number };
export type Load = (index: number) => Promise<Measurement>;

export async function measure(load: Load, controls: unknown[], concurrency: number, rounds: number) {
  const pool = (getDefaultDataSource().driver as unknown as { master: Pool }).master;
  let active = 0;
  let peak = 0;
  const acquire = () => {
    peak = Math.max(peak, ++active);
  };
  const release = () => {
    active--;
  };
  pool.on('acquire', acquire);
  pool.on('release', release);
  try {
    const times: number[] = [];
    let bytes = 0;
    const batch = async (record: boolean) => {
      const results = await Promise.all(Array.from({ length: concurrency }, (_, i) => load(i)));
      results.forEach(({ body, ms, bytes: length }, i) => {
        expect(body).toEqual(controls[i]);
        if (record) {
          times.push(ms);
          bytes += length;
        }
      });
    };
    await batch(false);
    await batch(false);
    peak = 0;
    const sql = jest.spyOn(PostgresQueryRunner.prototype, 'query');
    let statements = 0;
    const start = performance.now();
    try {
      for (let round = 0; round < rounds; round++) {
        await batch(true);
        statements += sql.mock.calls.length;
        sql.mockClear();
      }
      const elapsed = performance.now() - start;
      times.sort((a, b) => a - b);
      const percentile = (p: number) => Number(times[Math.ceil(times.length * p) - 1].toFixed(2));
      if (concurrency > 1) expect(peak).toBeGreaterThan(1);
      return {
        concurrency,
        n: times.length,
        p50: percentile(0.5),
        p95: percentile(0.95),
        peak,
        poolSize: pool.options.max,
        sqlPerRequest: statements / times.length,
        bytesPerRequest: Math.round(bytes / times.length),
        requestsPerSecond: Number(((times.length * 1000) / elapsed).toFixed(1)),
      };
    } finally {
      sql.mockRestore();
    }
  } finally {
    pool.off('acquire', acquire);
    pool.off('release', release);
  }
}

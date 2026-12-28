// plugins/packages/kafka/__tests__/offsets.test.ts
import { computeStartOffsets } from '../lib/offsets';

const partitions = [
  { partition: 0, low: 0, high: 100 },
  { partition: 1, low: 50, high: 60 },
];

describe('computeStartOffsets', () => {
  it('starts at the high watermark for latest', () => {
    expect(computeStartOffsets({ partitions, startFrom: 'latest', lastN: 0, maxInitial: 100 })).toEqual([
      { partition: 0, offset: 100, skipped: 0 },
      { partition: 1, offset: 60, skipped: 0 },
    ]);
  });

  it('goes back N per partition, never below low, capped by maxInitial', () => {
    expect(computeStartOffsets({ partitions, startFrom: 'last_n', lastN: 20, maxInitial: 15 })).toEqual([
      { partition: 0, offset: 85, skipped: 0 },
      { partition: 1, offset: 50, skipped: 0 },
    ]);
  });

  it('resumes after the last seen offset and reports a gap beyond the cap as skipped', () => {
    expect(
      computeStartOffsets({
        partitions,
        startFrom: 'latest',
        lastN: 0,
        maxInitial: 10,
        resumeFrom: { '0': 49, '1': 55 },
      })
    ).toEqual([
      { partition: 0, offset: 90, skipped: 40 }, // wanted 50, cap allows 10 back from 100
      { partition: 1, offset: 56, skipped: 0 },
    ]);
  });
});

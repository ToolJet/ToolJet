// plugins/packages/kafka/lib/offsets.ts
import { PartitionWatermarks } from './adapter';

export function computeStartOffsets(input: {
  partitions: PartitionWatermarks[];
  startFrom: 'latest' | 'last_n';
  lastN: number;
  maxInitial: number;
  resumeFrom?: Record<string, number>;
}): Array<{ partition: number; offset: number; skipped: number }> {
  const { partitions, startFrom, lastN, maxInitial, resumeFrom } = input;
  return partitions.map(({ partition, low, high }) => {
    const earliestAllowed = Math.max(low, high - Math.max(0, maxInitial));
    const resumeAt = resumeFrom?.[String(partition)];
    if (typeof resumeAt === 'number' && Number.isFinite(resumeAt)) {
      const wanted = Math.max(low, Math.min(high, resumeAt + 1));
      if (wanted >= earliestAllowed) return { partition, offset: wanted, skipped: 0 };
      return { partition, offset: earliestAllowed, skipped: earliestAllowed - wanted };
    }
    if (startFrom === 'last_n') {
      return { partition, offset: Math.max(earliestAllowed, high - Math.max(0, lastN)), skipped: 0 };
    }
    return { partition, offset: high, skipped: 0 };
  });
}

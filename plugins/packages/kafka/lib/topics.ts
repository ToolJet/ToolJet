// plugins/packages/kafka/lib/topics.ts
export function isTopicAllowed(topic: string, allowedTopics?: string): boolean {
  const patterns = (allowedTopics || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (patterns.length === 0) return true;
  return patterns.some((p) => (p.endsWith('*') ? topic.startsWith(p.slice(0, -1)) : topic === p));
}

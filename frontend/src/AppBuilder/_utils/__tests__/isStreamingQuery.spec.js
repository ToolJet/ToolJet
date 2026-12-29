jest.mock('@tooljet/plugins/client', () => ({
  allManifests: {},
  allSvgs: {},
  allOperations: { Kafka: { streamingOperations: ['subscribe'], properties: {} } },
}));
import { isStreamingQuery } from '@/AppBuilder/_utils/queryPanel';

describe('isStreamingQuery', () => {
  it('is true only for an operation the plugin lists as streaming', () => {
    expect(isStreamingQuery({ kind: 'kafka', options: { operation: 'subscribe' } })).toBe(true);
    expect(isStreamingQuery({ kind: 'kafka', options: { operation: 'produce' } })).toBe(false);
    expect(isStreamingQuery({ kind: 'restapi', options: {} })).toBe(false);
    expect(isStreamingQuery(undefined)).toBe(false);
  });
});

import { isStreamingService } from '../lib';

describe('isStreamingService', () => {
  it('is true only for services that implement subscribe', () => {
    expect(isStreamingService({ run: jest.fn(), subscribe: jest.fn() })).toBe(true);
    expect(isStreamingService({ run: jest.fn() })).toBe(false);
    expect(isStreamingService(undefined)).toBe(false);
  });
});

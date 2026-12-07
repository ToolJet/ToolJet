import { StreamLimiter } from '@modules/workflows/admission/stream-limiter';

/** @group workflows */
describe('StreamLimiter', () => {
  it('should allow up to the limit per run, refuse the next, and free a slot when a stream closes', () => {
    const limiter = new StreamLimiter(2, 100);
    const first = limiter.admit('run-1');
    limiter.admit('run-1');

    expect(() => limiter.admit('run-1')).toThrow('WORKFLOW_LIMIT_STREAMS_PER_RUN');
    expect(() => limiter.admit('run-2')).not.toThrow();

    first();
    first(); // releasing twice frees one slot only
    expect(() => limiter.admit('run-1')).not.toThrow();
    expect(() => limiter.admit('run-1')).toThrow();
  });

  it('should refuse a stream of any run once the pod total is reached, until one closes', () => {
    const limiter = new StreamLimiter(5, 2);
    const first = limiter.admit('run-1');
    limiter.admit('run-2');

    expect(() => limiter.admit('run-3')).toThrow('Too many open workflow run streams');

    first();
    expect(() => limiter.admit('run-3')).not.toThrow();
  });
});

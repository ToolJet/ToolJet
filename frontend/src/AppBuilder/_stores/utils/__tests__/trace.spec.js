import { mergeTraceChanges, traceSummary } from '@/AppBuilder/_stores/utils/trace';

/*
  A trace that ended and then ran again (a confirmed query, a late call from a Code mode app) is compared in stretches:
  its changes read as one diff from its start would.
*/
describe('mergeTraceChanges', () => {
  const change = (path, before, after) => ({ path, before, after });

  it("keeps each value's first before and latest after, and adds values that changed later", () => {
    expect(
      mergeTraceChanges(
        [change('variables.step', 'undefined', '1')],
        [change('variables.step', '1', '2'), change('queries.saveOrder', 'not run', '3 rows')]
      )
    ).toEqual([change('variables.step', 'undefined', '2'), change('queries.saveOrder', 'not run', '3 rows')]);
  });

  it('leaves out a value that ended back where it started', () => {
    expect(
      mergeTraceChanges(
        [change('variables.loading', 'false', 'true'), change('variables.step', 'undefined', '1')],
        [change('variables.loading', 'true', 'false')]
      )
    ).toEqual([change('variables.step', 'undefined', '1')]);
  });
});

describe("a running trace's line in the Debugger list", () => {
  const line = (...steps) =>
    traceSummary({
      trigger: { kind: 'query', title: 'one · Run' },
      status: 'running',
      startedAt: 0,
      changes: [],
      steps: steps.map((step, index) => ({ id: `s${index}`, kind: 'query', startedAt: 0, ...step })),
    });
  const running = (label, extra = {}) => ({ label, status: 'running', ...extra });

  test('names the query running, not the one that ran before it', () => {
    expect(line({ label: 'Run query one', status: 'ok' }, running('Run query two'))).toBe('2 steps · running two');
    expect(line(running('Preview query one'))).toBe('1 step · running one');
  });

  test('names the query a RunJS query is waiting for, not the RunJS query', () => {
    expect(line(running('Run query parent'), running('Run query child', { parentId: 's0' }))).toBe(
      '2 steps · running child'
    );
  });

  test('names two of them and counts the rest', () => {
    const steps = ['one', 'two', 'three', 'four'].map((name) => running(`Run query ${name}`));
    expect(line(...steps)).toBe('4 steps · running one, two and 2 more');
  });

  test('names no step while none runs: one is delayed', () => {
    expect(line({ label: 'Run query one', status: 'delayed' })).toBe('1 step · running…');
  });
});

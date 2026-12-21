import { mergeTraceChanges } from '@/AppBuilder/_stores/utils/trace';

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

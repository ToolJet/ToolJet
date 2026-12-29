/** @group workflows */

import { toExecutionListItem, describeSchedule } from '@modules/workflows/helpers/execution-list-item';

const baseRow: any = {
  id: 'exec-1',
  status: 'success',
  executed: true,
  triggerType: 'schedule',
  organizationId: 'org-1',
  scheduleId: 'sch-1',
  createdAt: new Date('2026-01-01T10:00:00.000Z'),
  startedAt: new Date('2026-01-01T10:00:01.000Z'),
  finishedAt: new Date('2026-01-01T10:00:31.000Z'),
  app: { id: 'app-1', name: 'Daily Data Sync' },
  appVersion: { id: 'ver-1', name: 'v2.3' },
  environment: { id: 'env-1', name: 'production' },
  schedule: { id: 'sch-1', name: 'Every Monday', type: 'interval', details: {} },
};

describe('toExecutionListItem', () => {
  it('maps a decorated row onto the response shape', () => {
    expect(toExecutionListItem(baseRow)).toEqual({
      id: 'exec-1',
      workflow: { id: 'app-1', name: 'Daily Data Sync' },
      status: 'success',
      executed: true,
      triggerType: 'schedule',
      schedule: { id: 'sch-1', name: 'Every Monday' },
      startedAt: '2026-01-01T10:00:01.000Z',
      finishedAt: '2026-01-01T10:00:31.000Z',
      createdAt: '2026-01-01T10:00:00.000Z',
      version: { id: 'ver-1', name: 'v2.3' },
      environment: { id: 'env-1', name: 'production' },
    });
  });

  it('reports unknown rather than guessing when history has no trigger type', () => {
    expect(toExecutionListItem({ ...baseRow, triggerType: null }).triggerType).toBe('unknown');
  });

  it('leaves an unfinished run without a finish time', () => {
    expect(toExecutionListItem({ ...baseRow, finishedAt: null }).finishedAt).toBeNull();
  });

  // Mirrors BackfillWorkspaceColumnsOnWorkflowExecutions, which fills these after the upgrade reopens writes.
  describe('for a run the run history backfill has not reached yet', () => {
    const legacyRow = {
      ...baseRow,
      organizationId: null,
      triggerType: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: new Date('2026-01-01T10:00:45.000Z'),
    };

    it('starts it at its creation and finishes it at its last update once executed', () => {
      expect(toExecutionListItem(legacyRow)).toMatchObject({
        startedAt: '2026-01-01T10:00:00.000Z',
        finishedAt: '2026-01-01T10:00:45.000Z',
      });
    });

    it('leaves a run that has not executed without a finish time', () => {
      expect(toExecutionListItem({ ...legacyRow, executed: false }).finishedAt).toBeNull();
    });

    it.each([
      ['sch-1', 'schedule'],
      [null, 'unknown'],
    ])('reports schedule_id %s as a %s run', (scheduleId, triggerType) => {
      expect(toExecutionListItem({ ...legacyRow, scheduleId }).triggerType).toBe(triggerType);
    });
  });

  // leftJoinAndMapOne yields null, not undefined, for an unmatched join.
  describe.each([
    ['app', 'workflow'],
    ['appVersion', 'version'],
    ['environment', 'environment'],
    ['schedule', 'schedule'],
  ] as const)('when %s is missing', (rowKey, resultKey) => {
    it(`yields a null ${resultKey} for the real runtime case (${rowKey}: null)`, () => {
      expect(toExecutionListItem({ ...baseRow, [rowKey]: null })[resultKey]).toBeNull();
    });

    it(`also yields a null ${resultKey} for ${rowKey}: undefined`, () => {
      expect(toExecutionListItem({ ...baseRow, [rowKey]: undefined })[resultKey]).toBeNull();
    });
  });
});

describe('describeSchedule', () => {
  it('prefers the schedule name when one was given', () => {
    expect(describeSchedule({ name: 'Every Monday', type: 'interval', details: { frequency: 'minute' } })).toBe(
      'Every Monday'
    );
  });

  it('describes the cadence of an unnamed interval schedule', () => {
    expect(describeSchedule({ name: null, type: 'interval', details: { frequency: 'day', hour: '9:00 AM' } })).toBe(
      'Daily at 9:00 AM'
    );
  });

  it('shows the expression of an unnamed cron schedule', () => {
    expect(
      describeSchedule({
        name: null,
        type: 'cron',
        details: { minute: '0', hours: '9', dayOfMonth: '*', month: '*', dayOfWeek: '1' },
      })
    ).toBe('0 9 * * 1');
  });

  it('returns null when there is no schedule at all', () => {
    expect(describeSchedule(null)).toBeNull();
  });
});

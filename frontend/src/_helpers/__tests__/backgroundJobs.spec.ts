import { branchJobKey, jobToastFor, settleWaitingModal, waitForJob } from '@/_helpers/backgroundJobs';

const failure = (extra = {}) => ({
  type: 'error',
  metadata: { source: 'git-sync', action: 'git-create-branch', branchName: 'feature-x', ...extra },
});

describe('settleWaitingModal', () => {
  test('lets the waiting modal take over a failure it handled, so no error toast is shown', () => {
    waitForJob(branchJobKey('feature-x'), () => true);

    // Catches: the generic error toast shown on top of the modal's own conflict list.
    expect(settleWaitingModal(failure())).toBe(true);
  });

  test('still shows the error toast for a failure the modal did not handle', () => {
    waitForJob(branchJobKey('feature-x'), () => undefined);

    expect(settleWaitingModal(failure())).toBe(false);
  });

  test('takes over a success as before', () => {
    waitForJob(branchJobKey('feature-x'), () => undefined);

    expect(settleWaitingModal({ ...failure(), type: 'success' })).toBe(true);
  });
});

describe('jobToastFor', () => {
  const created = (extra = {}) => ({ ...failure(extra), type: 'success' });

  test('names the tables a created branch is missing', () => {
    const safeMessage = "Couldn't add these ToolJet Database tables: orders.";
    const toast = jobToastFor(created({ error: { code: 'TJDB_PULL_FAILED', safeMessage } }));

    expect(toast?.message).toBe(`Branch created successfully! ${safeMessage}`);
  });

  test('keeps the plain copy when nothing is missing', () => {
    expect(jobToastFor(created())?.message).toBe('Branch created successfully!');
  });
});

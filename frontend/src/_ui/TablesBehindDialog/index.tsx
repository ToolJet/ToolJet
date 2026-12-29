import React, { useEffect } from 'react';
import DialogMessage from '@/components/ui/Rocket/Dialog/DialogMessage';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import type { ITablesBehindRequest, IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

const cancelOpenQuestion = () =>
  (useWorkspaceBranchesStore.getState() as IWorkspaceBranchesStore).tablesBehindRequest?.answer(false);

/** Asks before a push leaves its tables out. Mounted once, at the app root; `gitPush` waits for its answer. */
export function TablesBehindDialog() {
  const request = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.tablesBehindRequest);

  // The push waits on this dialog: without it nobody could answer.
  useEffect(() => () => void cancelOpenQuestion(), []);

  if (!request) return null;

  return (
    <DialogMessage
      open
      onOpenChange={(open: boolean) => !open && request.answer(false)}
      type="warning"
      title="Git has newer table changes"
      description={`Your app can be pushed without its tables: ${request.tables.join(
        ', '
      )}. Pull afterwards to update them, then push again if you changed them here.`}
      showCloseButton
      cancelAction={{}}
      primaryAction={{ label: 'Push without tables', onClick: () => request.answer(true) }}
      // Above the commit dialogs, and their Escape and Enter handlers must not see keys meant for this one.
      overlayClassName="tw-z-[10000]"
      className="tw-z-[10000]"
      onEscapeKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
      onKeyDown={(event: React.KeyboardEvent) => event.stopPropagation()}
    >
      {request.overwrites.length > 0 && (
        <p className="tw-m-0 tw-font-body-default tw-text-text-default">
          This may also replace newer changes in git to:{' '}
          {request.overwrites.map((resource: ITablesBehindRequest['overwrites'][number]) => resource.name).join(', ')}.
        </p>
      )}
    </DialogMessage>
  );
}

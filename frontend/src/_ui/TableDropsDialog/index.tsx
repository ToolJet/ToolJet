import React, { useEffect } from 'react';
import DialogMessage from '@/components/ui/Rocket/Dialog/DialogMessage';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import type { IWorkspaceBranchesStore, ITableDrop } from '@/_stores/types/workspaceBranchesStore';

const cancelOpenQuestion = () =>
  (useWorkspaceBranchesStore.getState() as IWorkspaceBranchesStore).tableDropRequest?.answer(false);

const sentence = (environments: string[]) => {
  const list = environments.join(' and ');
  return list.charAt(0).toUpperCase() + list.slice(1);
};

function TableDrop({ drop }: { drop: ITableDrop }) {
  return (
    <li className="tw-flex tw-flex-col">
      <span className="tw-font-title-default tw-text-text-default">{drop.name}</span>
      {drop.usedBy.length > 0 && <span>Used by {drop.usedBy.map((app) => app.name).join(', ')}</span>}
      {drop.keptIn.length > 0 && (
        <span>
          {sentence(drop.keptIn)} {drop.keptIn.length > 1 ? 'keep their copy' : 'keeps its copy'} until you delete it
        </span>
      )}
    </li>
  );
}

/** Asks before a pull drops tables. Mounted once, at the app root; `pullWorkspace` waits for its answer. */
export function TableDropsDialog() {
  const request = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.tableDropRequest);

  // The pull waits on this dialog: without it nobody could answer.
  useEffect(() => () => void cancelOpenQuestion(), []);

  if (!request) return null;
  const count = request.drops.length;

  return (
    <DialogMessage
      open
      onOpenChange={(open: boolean) => !open && request.answer(false)}
      type="error"
      title={count > 1 ? 'Pull and delete tables?' : 'Pull and delete a table?'}
      description={`${
        count > 1 ? 'These tables were' : 'This table was'
      } dropped in git. Rows in development will be deleted.`}
      showCloseButton
      cancelAction={{}}
      primaryAction={{
        label: `Pull and drop ${count} ${count > 1 ? 'tables' : 'table'}`,
        onClick: () => request.answer(true),
      }}
      // Above the branch dialogs, and their Escape and Enter handlers must not see keys meant for this one.
      overlayClassName="tw-z-[10000]"
      className="tw-z-[10000]"
      onEscapeKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
      onKeyDown={(event: React.KeyboardEvent) => event.stopPropagation()}
    >
      <ul className="tw-m-0 tw-flex tw-list-none tw-flex-col tw-gap-3 tw-p-0 tw-font-body-default tw-text-text-medium">
        {request.drops.map((drop: ITableDrop) => (
          <TableDrop key={drop.dropId} drop={drop} />
        ))}
      </ul>
      <p className="tw-mb-0 tw-mt-3 tw-font-body-small tw-text-text-placeholder">
        Reverting the drop in git keeps a table only until the workspace that dropped it pushes its tables again.
      </p>
    </DialogMessage>
  );
}

import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import DialogMessage from '@/components/ui/Rocket/Dialog/DialogMessage';
import { PullConflictModal } from '@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal';
import {
  UncommittedChangesPullModal,
  parseUncommittedChangesConflict,
} from '@/_ui/WorkspaceGitSyncModal/UncommittedChangesPullModal';
import { isTableNoticeFor, useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import type { IMissingTable, ITableNotice, IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import { onGitTables } from '@/_services/gitTablesReport';
import { authenticationService } from '@/_services/authentication.service';
import { queryClient } from '@/_helpers/queryClient';
import { refreshAfterPull } from '@/TooljetDatabase/TablesPanel/tablesQuery';

// A pull of one app can bring tables too, and it sends no notification for the Database page to hear.
onGitTables((result: { broughtTables?: boolean }) => {
  if (result.broughtTables) {
    refreshAfterPull(queryClient, authenticationService.currentSessionValue?.current_organization_id);
  }
});

const NEXT_STEP: Record<IMissingTable['reason'], string> = {
  in_git: 'Pull this branch to get it',
  left_out: 'Pull this branch to update it',
  dropped_in_git: 'Dropped in git',
  not_in_git: 'Ask whoever has the table to push it',
  on_default_only: 'Push the table from a feature branch',
};

type Row = { key: string; name: string; lines: string[] };

/** What a push or pull said about ToolJet Database tables. Mounted once, at the app root. */
export function TableSyncDialog() {
  const notice: ITableNotice | null = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.tableNotice);
  const branch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);
  // The table dialogs never stack.
  const waiting = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.tableNoticeHeld || !!state.tableDropRequest || !!state.tablesBehindRequest
  );
  const actions = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.actions);
  const [isPulling, setIsPulling] = useState(false);
  // `list` is the part of the notice whose pull ran into them.
  const [conflicts, setConflicts] = useState<{
    list: 'missingTables' | 'tableReport';
    conflictGroups: never[];
    multiDraftResources: never[];
  } | null>(null);
  const [uncommitted, setUncommitted] = useState<unknown[] | null>(null);

  const pull = async (list: 'missingTables' | 'tableReport') => {
    setIsPulling(true);
    try {
      const result = await actions.pullWorkspace();
      if (result?.cancelled) return;
      toast.success(
        result?.upToDate
          ? `Already up to date. There are no new commits on ${branch?.name} to pull.`
          : 'Pulling latest changes.'
      );
      actions.dismissTableNotice(list);
    } catch (error: any) {
      if (error?.statusCode === 409) {
        const resources = parseUncommittedChangesConflict(error);
        if (resources) return setUncommitted(resources);
        try {
          const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
          if (parsed?.conflictGroups?.length || parsed?.multiDraftResources?.length) {
            return setConflicts({
              list,
              conflictGroups: (parsed.conflictGroups || []) as never[],
              multiDraftResources: (parsed.multiDraftResources || []) as never[],
            });
          }
        } catch {
          /* fall through to generic toast */
        }
      }
      toast.error(error?.error || error?.message || 'Pull failed');
    } finally {
      setIsPulling(false);
    }
  };

  const resolveConflicts = async (resolutions: unknown) => {
    try {
      await actions.resolveConflicts(resolutions);
      // Before the reload, or the notice would come back on the new page.
      if (conflicts) actions.dismissTableNotice(conflicts.list);
      setConflicts(null);
      // The affected apps changed on the server; App.jsx shows this toast on the reloaded page.
      sessionStorage.setItem('sync_success_toast', 'Resource(s) synced successfully!');
      window.location.reload();
    } catch (error: any) {
      toast.error(error?.error || error?.message || 'Failed to resolve conflicts');
    }
  };

  if (conflicts) {
    return (
      <PullConflictModal
        show
        conflictGroups={conflicts.conflictGroups}
        multiDraftResources={conflicts.multiDraftResources}
        context="pull"
        branchName={undefined}
        onClose={() => setConflicts(null)}
        onResolve={resolveConflicts}
      />
    );
  }
  if (uncommitted) {
    return (
      <UncommittedChangesPullModal
        show
        resources={uncommitted as never[]}
        branchName={branch?.name}
        onClose={() => setUncommitted(null)}
      />
    );
  }
  if (waiting || !notice || !isTableNoticeFor(notice, branch)) return null;

  const afterPush = notice.missingTables.length > 0;
  const list = afterPush ? 'missingTables' : 'tableReport';
  const rows: Row[] = afterPush
    ? notice.missingTables.map((table) => ({
        key: table.id,
        name: table.name ?? table.id,
        lines: [table.usedBy?.length ? `Used by ${table.usedBy.join(', ')}` : '', NEXT_STEP[table.reason]],
      }))
    : notice.tableReport.map((table) => ({ key: table.coRelationId, name: table.name, lines: [table.message] }));
  const one = rows.length === 1;
  const close = () => actions.dismissTableNotice(list);

  // A pull brings a table that isn't here yet and updates one the push left out.
  const canPull = !afterPush || notice.missingTables.some((table) => ['in_git', 'left_out'].includes(table.reason));
  const onlyLeftOut = afterPush && notice.missingTables.every((table) => table.reason === 'left_out');

  return (
    <DialogMessage
      key={list}
      open
      onOpenChange={(open: boolean) => !open && close()}
      type="warning"
      title={
        onlyLeftOut
          ? 'Pushed without its tables'
          : afterPush
            ? `Pushed, but ${one ? 'a table is' : 'some tables are'} missing`
            : `${one ? 'A table was' : 'Some tables were'} not updated`
      }
      description={
        afterPush
          ? `The push went through. ${one ? 'This table was' : 'These tables were'} not part of it.`
          : `The pull finished and left ${one ? 'this table as it was' : 'these tables as they were'}.`
      }
      cancelAction={{ label: 'Close' }}
      primaryAction={
        canPull
          ? { label: afterPush ? 'Pull' : 'Review and pull', onClick: () => pull(list), loading: isPulling }
          : undefined
      }
      // Above the git dialogs, and their Escape and Enter handlers must not see keys meant for this one.
      overlayClassName="tw-z-[10000]"
      className="tw-z-[10000]"
      onEscapeKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
      onKeyDown={(event: React.KeyboardEvent) => event.stopPropagation()}
    >
      <ul className="tw-m-0 tw-flex tw-list-none tw-flex-col tw-gap-3 tw-p-0 tw-font-body-default tw-text-text-medium">
        {rows.map((row) => (
          <li key={row.key} className="tw-flex tw-flex-col">
            <span className="tw-font-title-default tw-text-text-default">{row.name}</span>
            {row.lines.filter(Boolean).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </li>
        ))}
      </ul>
    </DialogMessage>
  );
}

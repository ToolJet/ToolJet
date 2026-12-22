import { useEffect, useState } from 'react';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';

// What a Save version button does, from the server's save gate for the draft (workspaceBranchesService.getSaveGate).
// Where the workspace needs reviewers, a draft is saved as a version only once its review is approved; the button says
// why instead of refusing after the modal is filled in.
export const saveVersionAction = (gate) =>
  // Unknown (still loading, or no gate on this edition): the server still refuses an unapproved save.
  !gate || gate.allowed ? { disabled: false, reason: null } : { disabled: true, reason: gate.reason };

// The save gate of a draft, asked each time `enabled` turns on (the menu opening); null while unknown.
export const useSaveGate = (appId, versionId, enabled) => {
  const [gate, setGate] = useState(null);
  useEffect(() => {
    if (!enabled || !appId || !versionId) return;
    let cancelled = false;
    setGate(null);
    workspaceBranchesService
      .getSaveGate(appId, versionId)
      .then((answer) => !cancelled && setGate(answer))
      .catch(() => !cancelled && setGate(null));
    return () => {
      cancelled = true;
    };
  }, [appId, versionId, enabled]);
  return gate;
};

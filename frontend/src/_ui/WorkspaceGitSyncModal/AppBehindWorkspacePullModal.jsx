import React from 'react';
import Modal from 'react-bootstrap/Modal';
import { AlertCircle } from 'lucide-react';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';

const shortSha = (sha) => (sha ? sha.slice(0, 7) : '');

/**
 * Opening an app in the builder normally loads it at the workspace's last pulled commit. When the
 * app is behind that commit but has uncommitted changes, the server keeps the changes and skips
 * the update (the open response's `workspace_pull_skipped`). This tells the user why the app does
 * not show what the workspace pulled.
 *
 * @param skipped { commitSha, commitMessage } of the pulled commit the app was not updated to.
 */
export function AppBehindWorkspacePullModal({ skipped, onClose }) {
  if (!skipped) return null;

  return (
    <Modal show onHide={onClose} centered size="sm" backdrop="static" contentClassName="home-modal-component">
      <div className="tw-relative tw-p-5" data-cy="app-behind-workspace-pull-modal">
        <button
          className="btn-close tw-absolute tw-right-4 tw-top-4"
          aria-label="Close"
          onClick={onClose}
          data-cy="app-behind-workspace-pull-modal-close-button"
        />
        <div className="tw-flex tw-flex-col tw-gap-2">
          <AlertCircle size={40} className="tw-shrink-0 tw-text-icon-accent" />
          <div className="tj-text-md tw-font-semibold">App not updated to the latest pull</div>
          <div className="tj-text-sm tw-text-text-placeholder">
            The workspace was pulled at{' '}
            <span className="tw-font-mono" data-cy="app-behind-workspace-pull-commit-sha">
              {shortSha(skipped.commitSha)}
            </span>
            {skipped.commitMessage ? ` (${skipped.commitMessage.trim()})` : ''}, but this app has uncommitted changes,
            so it was not updated. Your changes are kept. Commit them, then pull to get the latest version.
          </div>
          <div className="tw-mt-2 tw-flex tw-justify-end">
            <ButtonSolid
              size="lg"
              variant="primary"
              onClick={onClose}
              data-cy="app-behind-workspace-pull-understand-button"
            >
              I understand
            </ButtonSolid>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default AppBehindWorkspacePullModal;

import React from 'react';

import { Button } from '@/components/ui/Button/Button';

interface IBaseCreateWorkspaceBtnProps {
  onAddWorkspace: () => void;
  disabled?: boolean;
}

export default function BaseCreateWorkspaceBtn({ onAddWorkspace }: IBaseCreateWorkspaceBtnProps) {
  return (
    <Button
      isLucid
      leadingIcon="plus"
      variant="ghostBrand"
      className="tw-w-full"
      data-cy="add-new-workspace-button"
      onClick={onAddWorkspace}
    >
      Add new workspace
    </Button>
  );
}

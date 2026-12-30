import React from 'react';
import { Folder } from 'lucide-react';

interface DataSourceToMoveCardProps {
  name: string;
  /** Null for a stray data source. */
  folderName: string | null;
}

// The data source a single-row move or remove acts on, with the folder it sits in now.
export default function DataSourceToMoveCard({ name, folderName }: DataSourceToMoveCardProps) {
  return (
    <div data-cy="datasource-to-move">
      <p className="tw-mb-1 tw-font-title-default tw-text-text-default">Datasource to move</p>
      <div className="tw-rounded-md tw-border tw-border-solid tw-border-border-weak tw-px-3 tw-py-2">
        <p className="tw-mb-0 tw-truncate tw-font-body-default tw-text-text-default">{name}</p>
        <p className="tw-mb-0 tw-flex tw-items-center tw-gap-1 tw-font-body-small tw-text-text-placeholder">
          <Folder size={12} className="tw-shrink-0 tw-text-icon-default" />
          <span className="tw-truncate">{folderName || 'No folder'}</span>
        </p>
      </div>
    </div>
  );
}

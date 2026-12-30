import React from 'react';
import { generateCypressDataCy } from '@/modules/common/helpers/cypressHelpers';
import type { Row } from '@tanstack/react-table';
import { ChevronDown, ChevronRight, Folder, FolderOpen, TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useSearchStore } from '@/_stores/searchStore';
import { DATA_SOURCE_TYPE } from '@/_helpers/constants';
import { decodeEntities } from '@/_helpers/utils';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import TruncatedText from '@/components/ui/Rocket/Tooltip/TruncatedText';
import DataSourceIcon from '@/pages/components/DataSourceIcon';
import FolderTag, { LIST_FOLDER_TAG_CLASSES } from '@/pages/AppsDashboard/components/FolderTag';

import DataSourcePinButton from './components/DataSourcePinButton';
import DataSourceUnsyncedButton from './components/DataSourceUnsyncedButton';
import DataSourceRowActions, { REVEAL_ON_ROW_HOVER_CLASS } from './DataSourceRowActions';
import type { DataSourceListItem } from '@/_services/types/globalDatasource.types';

const DUMMY_LABEL = 'Undefined data source';

const ICON_SLOT_CLASS = 'tw-flex tw-size-5 tw-shrink-0 tw-items-center tw-justify-center';

interface DataSourceNameCellProps {
  row: Row<DataSourceListItem>;
  /** 1 = a data source inside an expanded folder; indented to line up with the folder's label. */
  depth: number;
}

export default function DataSourceNameCell({ row, depth }: DataSourceNameCellProps) {
  const item = row.original;
  const isSearching = useSearchStore((state) => state.debouncedSearchQuery.trim() !== '');
  // Inside an open folder (depth > 0) the folder is already the parent, so only top-level search hits are tagged.
  const folderName = isSearching && depth === 0 && item.kind === 'data_source' ? item.folder?.name : undefined;
  const isExpanded = row.getIsExpanded();
  const FolderIcon = isExpanded ? FolderOpen : Folder;
  const ChevronIcon = isExpanded ? ChevronDown : ChevronRight;

  // A dummy is a placeholder for a data source that exists in git but isn't pulled onto this branch yet.
  const isDummy = item.kind === 'data_source' && item.is_dummy;
  const dsName = isDummy ? DUMMY_LABEL : decodeEntities(item.name);
  const dummyMessage =
    item.kind === 'data_source' && item.co_relation_id
      ? `Data source #${item.co_relation_id} is missing, pull from git to resolve this`
      : 'Data source is missing, pull from git to resolve this';

  return (
    <div className={cn('tw-flex tw-w-full tw-min-w-0 tw-items-center', depth > 0 && 'tw-pl-6')}>
      <span className={ICON_SLOT_CLASS}>
        {row.getCanExpand() && (
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${dsName}`}
            data-cy={`${generateCypressDataCy(dsName)}-expand-toggle`}
            onClick={row.getToggleExpandedHandler()}
            className={cn(
              ICON_SLOT_CLASS,
              'tw-rounded tw-border-0 tw-bg-transparent tw-p-0 hover:tw-bg-interactive-hover',
              'focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-interactive-focus-outline'
            )}
          >
            <ChevronIcon size={12} className="tw-text-icon-strong" />
          </button>
        )}
      </span>
      <span className={ICON_SLOT_CLASS}>
        {item.kind === 'folder' ? (
          <FolderIcon size={12} className="tw-text-icon-strong" />
        ) : (
          <DataSourceIcon
            kind={item.data_source_kind}
            pluginId={item.plugin_id}
            isSample={item.type === DATA_SOURCE_TYPE.SAMPLE}
            size={12}
          />
        )}
      </span>
      <TruncatedText as="span" arrow content={dsName} className="tw-pl-2 tw-font-body-large tw-text-text-default">
        {dsName}
      </TruncatedText>
      {folderName && (
        <span className="tw-flex tw-min-w-0 tw-pl-2">
          <FolderTag folderName={folderName} classes={LIST_FOLDER_TAG_CLASSES} />
        </span>
      )}
      {/* Status buttons trail the name, pin first (as in the apps list). */}
      <div className="tw-flex tw-shrink-0 tw-items-center tw-gap-1 tw-pl-2">
        {isDummy && (
          <Tooltip arrow content={dummyMessage}>
            <span className="tw-flex tw-items-center" data-cy="dummy-ds-warning-icon">
              <TriangleAlert size={14} className="tw-text-[var(--icon-warning)]" />
            </span>
          </Tooltip>
        )}
        {/* Pinned items show the pin at rest; others reveal it with the rest of the row actions. */}
        <DataSourcePinButton item={item} className={cn(!item.pinned && `tw-hidden ${REVEAL_ON_ROW_HOVER_CLASS}`)} />
        {item.kind === 'data_source' && <DataSourceUnsyncedButton dataSource={item} />}
      </div>
      {/* Docked at the end of the name block, so it stays reachable while the other columns scroll. */}
      <DataSourceRowActions item={item} />
    </div>
  );
}

import React from 'react';
import moment from 'moment';

import TruncatedText from '@/components/ui/Rocket/Tooltip/TruncatedText';
import { authenticationService } from '@/_services/authentication.service';
import { fetchEdition } from '@/modules/common/helpers/utils';
import { canShowBuildModeTag } from '@/HomePage/appCardActions';
import { isEndUser } from '@/pages/AppsDashboard/helper';
import ItemNameCell from './ItemNameCell';
import UsedInCell from './UsedInCell';

// "1 hour ago" / "Yesterday" / "3 days ago" / "2 weeks ago", then an absolute date after a month.
function formatLastModified(isoDate) {
  const date = moment(isoDate);
  const calendarDaysAgo = moment().startOf('day').diff(date.clone().startOf('day'), 'days');
  if (calendarDaysAgo === 1) return 'Yesterday';
  if (calendarDaysAgo < 30) return moment.duration(date.diff(moment())).humanize(true, { h: 24, d: 7, w: 4 });
  return date.format('MMM D, YYYY');
}

// Never-viewed items have no timestamp to format.
const formatLastViewed = (isoDate) => (isoDate ? formatLastModified(isoDate) : '-');

const BUILD_MODE_LABELS = { visual: 'Visual builder', code: 'React builder' };

// Info columns keep a fixed width, so overflowing values truncate and show the full text in a tooltip.
const renderTruncatedText = (text) => (
  <TruncatedText as="span" className="tw-block" content={text}>
    {text}
  </TruncatedText>
);

// `meta.width` is a CSS grid track shared by header and rows so columns stay aligned.
// `meta.sortField` matches the sort value prefix (e.g. `modified` in `modified_desc`) to show the header sort icon.
// `meta.docked` keeps the column fixed on the left while the others scroll sideways.
const allColumns = [
  {
    id: 'name',
    header: 'Name',
    accessorKey: 'name',
    // Figma 3352-14623: below 328px the Name column stops shrinking and the list scrolls sideways instead.
    meta: { width: 'minmax(328px, 464px)', sortField: 'name', docked: true },
    // Both tables pass `meta.appType`; only folder child tables pass `meta.depth: 1`.
    cell: ({ row, table }) => (
      <ItemNameCell row={row} depth={table.options.meta?.depth ?? 0} appType={table.options.meta?.appType} />
    ),
  },
  {
    id: 'type',
    header: 'Type',
    // Folders have no build mode, so they stay blank.
    accessorFn: (item) => (item.kind === 'app' ? BUILD_MODE_LABELS[item.build_mode] : ''),
    meta: { width: '160px' },
    cell: ({ getValue }) => renderTruncatedText(getValue()),
  },
  {
    id: 'lastModified',
    header: 'Last modified',
    accessorKey: 'last_modified_at',
    meta: { width: '160px', sortField: 'modified' },
    cell: ({ getValue }) => renderTruncatedText(formatLastModified(getValue())),
  },
  {
    id: 'lastViewed',
    header: 'Last viewed',
    accessorKey: 'last_viewed_at',
    meta: { width: '160px', sortField: 'activity' },
    cell: ({ getValue }) => renderTruncatedText(formatLastViewed(getValue())),
  },
  {
    id: 'modifiedBy',
    header: 'Modified by',
    accessorFn: (item) => item.modified_by?.name,
    meta: { width: '160px' },
    cell: ({ getValue }) => renderTruncatedText(getValue()),
  },
  {
    id: 'owner',
    header: 'Owner',
    accessorFn: (item) => item.owner?.name,
    meta: { width: '160px' },
    cell: ({ getValue }) => renderTruncatedText(getValue()),
  },
  {
    id: 'releasedVersion',
    header: 'Released version',
    // Folders have no version, so they stay blank instead of showing the unreleased dash.
    accessorFn: (item) => (item.kind === 'app' ? (item.released_version ?? '-') : ''),
    meta: { width: '160px' },
    cell: ({ getValue }) => renderTruncatedText(getValue()),
  },
];

// Only front-end apps have a build mode; modules and workflows always read as visual. Same role check as the
// legacy AppCard badge, and React builder apps are EE only. The arrays are module constants so the table gets a stable reference.
// End users can't edit, so they only get the name and when they last opened each item; builders already have Last modified.
const endUserColumns = allColumns.filter((column) => ['name', 'lastViewed'].includes(column.id));
const builderColumns = allColumns.filter((column) => column.id !== 'lastViewed');
const builderColumnsWithoutType = builderColumns.filter((column) => column.id !== 'type');

// Modules only: how many apps and modules embed each one.
const usedInColumn = {
  id: 'usedIn',
  header: 'Used in',
  accessorKey: 'used_in_count',
  meta: { width: '80px' },
  cell: ({ row }) => <UsedInCell item={row.original} />,
};
const moduleBuilderColumns = [...builderColumnsWithoutType, usedInColumn];

export const getColumns = (appType) => {
  const role = authenticationService.currentSessionValue?.role;
  if (isEndUser(role)) return endUserColumns;
  if (appType === 'module') return moduleBuilderColumns;
  return appType === 'front-end' && fetchEdition() !== 'ce' && canShowBuildModeTag({ role })
    ? builderColumns
    : builderColumnsWithoutType;
};

// Kind-prefixed because folder and app ids come from different tables and may collide.
export const getRowId = (item) => `${item.kind}:${item.id}`;

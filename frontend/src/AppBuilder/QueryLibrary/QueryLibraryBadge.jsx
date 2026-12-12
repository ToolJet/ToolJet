import React from 'react';
import cx from 'classnames';
import { LIBRARY_KIND } from '@/AppBuilder/_utils/libraryQuery';

// After a library consumer's name, since its icon shows the query's own kind. Same pill as the app header's
// build-mode badge ("Visual builder"), whose styles live in the Code mode stylesheet.
// `className` sets the gap before it; a flex parent with its own gap passes ''.
const QueryLibraryBadge = ({ query, className = 'tw-ml-2' }) =>
  query?.kind === LIBRARY_KIND ? (
    <span
      className={cx(
        'tw-shrink-0 tw-self-center tw-whitespace-nowrap tw-rounded tw-px-2 tw-py-0.5 tw-bg-[var(--surfaces-surface-02)] tw-text-text-medium tw-font-title-small',
        className
      )}
      data-cy="query-library-badge"
    >
      Query library
    </span>
  ) : null;

export default QueryLibraryBadge;

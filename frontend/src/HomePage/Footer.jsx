import React, { useMemo } from 'react';
import Pagination from '@/_ui/Pagination';
import Skeleton from 'react-loading-skeleton';

const Footer = ({ darkMode, count, currentPage, pageChanged, dataLoading, itemsPerPage = 9, appType }) => {
  const totalPages = useMemo(() => {
    return Math.floor((count - 1) / itemsPerPage) + 1;
  }, [count, itemsPerPage]);

  const pageRange = `${(currentPage - 1) * itemsPerPage + 1} - ${Math.min(currentPage * itemsPerPage, count)}`;

  const gotoNextPage = (fromInput = false, value = null) => {
    if (fromInput && value) {
      return pageChanged(value);
    }

    pageChanged(Math.min(currentPage + 1, totalPages));
  };

  const gotoPreviousPage = () => {
    pageChanged(Math.max(currentPage - 1, 1));
  };

  return (
    <div className="home-page-footer card-footer d-flex align-items-center jet-table-footer justify-content-center">
      <div className="table-footer row gx-0">
        <div className="col-5"></div>
        <div className="col d-flex align-items-center justify-content-end">
          <div className="col">
            <Pagination
              darkMode={darkMode}
              gotoNextPage={gotoNextPage}
              gotoPreviousPage={gotoPreviousPage}
              currentPage={currentPage}
              totalPage={totalPages}
              isDisabled={dataLoading}
            />
          </div>
          <div className="col-4 mx-2">
            {dataLoading ? (
              <Skeleton count={1} height={2} />
            ) : (
              <span className="animation-fade">
                {pageRange} of {count} {appType === 'module' ? 'modules' : 'apps'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Footer;

import React, { useState, useEffect } from 'react';
import { useTooljetDatabaseContext } from '../TooljetDatabaseContext';
import EditRowDrawer from '../Drawers/EditRowDrawer';
import CreateColumnDrawer from '../Drawers/CreateColumnDrawer';
import CreateRowDrawer from '../Drawers/CreateRowDrawer';
import BulkUploadDrawer from '../Drawers/BulkUploadDrawer';
import SeedDataDrawer from '../Drawers/SeedDataDrawer';
import { isSqlModeDisabled } from '@/TooljetDatabase/constants';
import Filter from '../Filter';
import Sort from '../Sort';
import Plus from '@/_ui/Icon/solidIcons/Plus';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import { AddNewDataPopOver } from './ActionsPopover/AddNewDataPopOver';
import { pluralize } from '@/_helpers/utils';
import { toast } from 'react-hot-toast';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { isEmpty } from 'lodash';
import DeleteIcon from '../Icons/DeleteIcon.svg';
import config from 'config';
import { shallow } from 'zustand/shallow';
import { useTjdbStore, useTjdbActions } from '../_stores/tjdbStore';

const Header = ({
  isCreateColumnDrawerOpen,
  setIsCreateColumnDrawerOpen,
  isCreateRowDrawerOpen,
  setIsCreateRowDrawerOpen,
  setIsBulkUploadDrawerOpen,
  isBulkUploadDrawerOpen,
  isSeedDataDrawerOpen,
  setIsSeedDataDrawerOpen,
  selectedRowIds,
  handleDeleteRow,
  rows,
  isEditRowDrawerOpen,
  setIsEditRowDrawerOpen,
  setFilterEnable,
  filterEnable,
  isDirectRowExpand,
  referencedColumnDetails,
  setReferencedColumnDetails,
}) => {
  const darkMode = localStorage.getItem('darkMode') === 'true';
  const [isAddNewDataMenuOpen, setIsAddNewDataMenuOpen] = useState(false);
  const [bulkUploadFile, setBulkUploadFile] = useState(null);
  const [activeFilters, setActiveFilters] = useState(0);
  const [isBulkUploading, setIsBulkUploading] = useState(false);
  const [errors, setErrors] = useState({ client: [], server: [] });
  const [uploadResult, setUploadResult] = useState(null);
  const {
    totalRecords,
    handleBuildSortQuery,
    resetFilterQuery,
    resetSortQuery,
    handleBuildFilterQuery,
    selectedTable,
    organizationId,
    handleRefetchQuery,
    canEditTjdb,
  } = useTooljetDatabaseContext();
  const { queryFilters, sortFilters, pageSize } = useTjdbStore(
    (state) => ({ queryFilters: state.queryFilters, sortFilters: state.sortFilters, pageSize: state.pageSize }),
    shallow
  );
  const { setQueryFilters, setSortFilters } = useTjdbActions();

  useEffect(() => {
    setErrors({ client: [], server: [] });
    handleFileValidation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkUploadFile]);

  useEffect(() => {
    if (!isBulkUploadDrawerOpen) {
      setErrors({ client: [], server: [] });
      setBulkUploadFile(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBulkUploadDrawerOpen]);

  // After a bulk upload finishes. uploadResult starts null, so this must not run on mount: the table view
  // already loads the table when it opens, and a second read from here doubled every open.
  useEffect(() => {
    if (isEmpty(selectedTable) || !uploadResult) return;

    setBulkUploadFile(null);
    setIsBulkUploadDrawerOpen(false);
    setQueryFilters({});
    setSortFilters({});
    handleRefetchQuery({}, {}, 1, pageSize);
    setIsBulkUploading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadResult]);

  const handleBulkUpload = async (event) => {
    event?.preventDefault();
    setErrors({ client: [], server: [] });
    setIsBulkUploading(true);

    const formData = new FormData();
    formData.append('file', bulkUploadFile);
    try {
      const { error, data } = await tooljetDatabaseService.bulkUpload(
        organizationId,
        selectedTable.table_name,
        formData
      );

      if (error) {
        setErrors({ ...errors, ...{ server: error.message } });
        setIsBulkUploading(false);
        toast.error('Upload failed!', { position: 'top-center' });
        return;
      }

      const { processed_rows: processedRows } = data.result;
      const toastMessage = `${pluralize(processedRows, 'row')} processed`;

      toast.success(toastMessage, {
        position: 'top-center',
      });

      setUploadResult({ processedRows });
    } catch (error) {
      toast.error(error.errors, { position: 'top-center' });
      setIsBulkUploading(false);
    }
  };

  const handleBulkUploadFileChange = (file) => {
    setBulkUploadFile(file);
  };

  const handleFileValidation = () => {
    const fileValidationErrors = [];

    const maxFileSizeInMB = config.TOOLJET_DB_BULK_UPLOAD_MAX_CSV_FILE_SIZE_MB || 5;
    if (bulkUploadFile && bulkUploadFile.size / 1024 > maxFileSizeInMB * 1024) {
      fileValidationErrors.push(`File size cannot exceed ${maxFileSizeInMB}mb`);
    }

    setErrors({ server: [], client: fileValidationErrors });
  };

  const toggleAddNewDataMenu = (isShow) => {
    setIsAddNewDataMenuOpen(isShow);
  };

  const handleOnClickCreateNewRow = (isOpenCreateNewRowDrawer) => {
    setIsCreateRowDrawerOpen(isOpenCreateNewRowDrawer);
  };

  const handleOnClickBulkUpdateData = (isOpenBulkUploadDrawer) => {
    setIsBulkUploadDrawerOpen(isOpenBulkUploadDrawer);
  };

  const handleOnClickSeedData = (isOpenSeedDataDrawer) => {
    setIsSeedDataDrawerOpen(isOpenSeedDataDrawer);
  };

  return (
    <>
      <div className="database-table-header-wrapper">
        <div className="border-0">
          <div className="tj-db-operations-header">
            <div className="row align-items-center">
              <div className="col-8 align-items-center  gap-1" style={{ padding: '0 16px' }}>
                <>
                  {(isDirectRowExpand || Object.keys(selectedRowIds).length === 0) && (
                    <>
                      <AddNewDataPopOver
                        disabled={!canEditTjdb}
                        show={isAddNewDataMenuOpen}
                        darkMode={darkMode}
                        toggleAddNewDataMenu={toggleAddNewDataMenu}
                        handleOnClickCreateNewRow={handleOnClickCreateNewRow}
                        handleOnClickBulkUpdateData={handleOnClickBulkUpdateData}
                        handleOnClickSeedData={handleOnClickSeedData}
                        hideSeedDataOption={isSqlModeDisabled()}
                      >
                        <span className="col-auto">
                          <ButtonSolid
                            variant="tertiary"
                            disabled={!canEditTjdb}
                            onClick={() => toggleAddNewDataMenu(true)}
                            size="sm"
                            className="px-1 pe-3 ps-2 gap-1"
                          >
                            <Plus fill="#697177" style={{ height: '16px' }} />
                            Add new data
                          </ButtonSolid>
                        </span>
                      </AddNewDataPopOver>
                      <div style={{ width: '83px', marginRight: activeFilters > 0 ? '20px' : '0px' }}>
                        <Filter
                          filters={queryFilters}
                          setFilters={setQueryFilters}
                          handleBuildFilterQuery={handleBuildFilterQuery}
                          resetFilterQuery={resetFilterQuery}
                          setFilterEnable={setFilterEnable}
                          filterEnable={filterEnable}
                          setActiveFilters={setActiveFilters}
                        />
                      </div>
                      <div style={{ width: '70px' }}>
                        <Sort
                          filters={sortFilters}
                          setFilters={setSortFilters}
                          handleBuildSortQuery={handleBuildSortQuery}
                          resetSortQuery={resetSortQuery}
                        />
                      </div>
                    </>
                  )}

                  {Object.keys(selectedRowIds).length === 1 ? (
                    <EditRowDrawer
                      isEditRowDrawerOpen={isEditRowDrawerOpen}
                      setIsEditRowDrawerOpen={setIsEditRowDrawerOpen}
                      selectedRowIds={selectedRowIds}
                      rows={rows}
                      isDirectRowExpand={isDirectRowExpand}
                      referencedColumnDetails={referencedColumnDetails}
                      setReferencedColumnDetails={setReferencedColumnDetails}
                      disabled={!canEditTjdb}
                    />
                  ) : null}
                  {!isDirectRowExpand && Object.keys(selectedRowIds).length > 0 && (
                    <div>
                      <ButtonSolid
                        variant="dangerTertiary"
                        disabled={!canEditTjdb}
                        onClick={handleDeleteRow}
                        size="sm"
                        className="gap-0"
                        data-cy="delete-row-records-button"
                        style={{
                          padding: '4px 8px 4px 8px',
                        }}
                      >
                        <DeleteIcon />
                        &nbsp; {Object.keys(selectedRowIds).length === 1 ? 'Delete row' : 'Delete rows'}
                      </ButtonSolid>
                    </div>
                  )}
                </>
              </div>
              <div className="col-4">
                <div className="d-flex align-items-center justify-content-end">
                  {Object.keys(selectedRowIds).length === 0 && (
                    <div
                      className="p-1"
                      style={{
                        fontSize: '12px',
                        fontWeight: 500,
                      }}
                    >
                      <span data-cy="total-records">{totalRecords} records</span>
                    </div>
                  )}

                  {Object.keys(selectedRowIds).length > 0 && (
                    <div
                      className="p-1"
                      style={{
                        fontSize: '12px',
                        fontWeight: 500,
                      }}
                    >
                      <span data-cy="total-records-selected">
                        {Object.keys(selectedRowIds).length}{' '}
                        {Object.keys(selectedRowIds).length > 1 ? 'records' : 'record'} selected
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <CreateColumnDrawer
        isCreateColumnDrawerOpen={isCreateColumnDrawerOpen}
        setIsCreateColumnDrawerOpen={setIsCreateColumnDrawerOpen}
        rows={rows}
        referencedColumnDetails={referencedColumnDetails}
        setReferencedColumnDetails={setReferencedColumnDetails}
      />
      <CreateRowDrawer
        isCreateRowDrawerOpen={isCreateRowDrawerOpen}
        setIsCreateRowDrawerOpen={setIsCreateRowDrawerOpen}
        referencedColumnDetails={referencedColumnDetails}
        setReferencedColumnDetails={setReferencedColumnDetails}
      />
      <BulkUploadDrawer
        isBulkUploadDrawerOpen={isBulkUploadDrawerOpen}
        setIsBulkUploadDrawerOpen={setIsBulkUploadDrawerOpen}
        bulkUploadFile={bulkUploadFile}
        handleBulkUploadFileChange={handleBulkUploadFileChange}
        handleBulkUpload={handleBulkUpload}
        isBulkUploading={isBulkUploading}
        errors={errors}
      />
      <SeedDataDrawer isSeedDataDrawerOpen={isSeedDataDrawerOpen} setIsSeedDataDrawerOpen={setIsSeedDataDrawerOpen} />
    </>
  );
};

export default Header;

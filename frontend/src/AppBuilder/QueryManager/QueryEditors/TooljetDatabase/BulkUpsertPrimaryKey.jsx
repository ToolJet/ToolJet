import React, { useEffect } from 'react';
import { isEqual } from 'lodash';
import { useToolJetDbOperationsContext } from './ToolJetDbOperationsContext';
import CodeHinter from '@/AppBuilder/CodeEditor';

export const BulkUpsertPrimaryKey = () => {
  const {
    columns,
    bulkUpsertPrimaryKey,
    handleBulkUpsertRowsOptionChanged,
    handlePrimaryKeyOptionChangedForBulkUpsert,
  } = useToolJetDbOperationsContext();

  useEffect(() => {
    const primaryKeyColumns = columns.filter((column) => column?.keytype === 'PRIMARY KEY' || column?.isPrimaryKey);
    const primaryKeys = primaryKeyColumns.map((column) => column?.accessor);

    const columnIds = primaryKeyColumns.map((column) => column?.column_id);

    // Opening a query must not save it.
    const unchanged =
      isEqual(bulkUpsertPrimaryKey?.primary_key, primaryKeys) &&
      isEqual(bulkUpsertPrimaryKey?.primary_key_ids, columnIds);
    if (primaryKeys.length > 0 && !unchanged) {
      handlePrimaryKeyOptionChangedForBulkUpsert(primaryKeys, columnIds);
    }
  }, [columns]);

  const handleRowsChange = (value) => {
    handleBulkUpsertRowsOptionChanged(value);
  };

  return (
    <div className="tab-content-wrapper tj-db-field-wrapper mt-2 d-flex flex-column custom-gap-16">
      <div className="field-container d-flex tooljetdb-worflow-operations">
        <label className="form-label flex-shrink-0">Primary key</label>
        <div
          className="field flex-grow-1 minw-400-w-400 px-1"
          style={{ height: '28px', background: 'var(--controls-switch-tag)', borderRadius: '6px' }}
        >
          <input
            type="text"
            value={bulkUpsertPrimaryKey?.primary_key?.join(', ') || ''}
            style={{
              width: '100%',
              height: '100%',
              border: '0',
              color: 'var(--text-placeholder)',
              background: 'transparent',
            }}
            disabled
            placeholder={''}
          />
        </div>
      </div>
      <div className="field-container d-flex tooljetdb-worflow-operations">
        <label className="form-label flex-shrink-0" data-cy="">
          Rows to upsert
        </label>
        <div className="field flex-grow-1 minw-400-w-400">
          <CodeHinter
            type="basic"
            initialValue={
              bulkUpsertPrimaryKey?.rows
                ? typeof bulkUpsertPrimaryKey?.rows === 'string'
                  ? bulkUpsertPrimaryKey?.rows
                  : JSON.stringify(bulkUpsertPrimaryKey?.rows)
                : bulkUpsertPrimaryKey?.rows
            }
            className="codehinter-plugins"
            placeholder="{{ [ { 'column1': 'value', ... } ] }}"
            onChange={handleRowsChange}
          />
        </div>
      </div>
    </div>
  );
};

export default BulkUpsertPrimaryKey;
